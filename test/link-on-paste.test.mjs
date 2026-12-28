import test from "node:test";
import assert from "node:assert/strict";

import FeatherText from "../src/feathertext.js";
import { createPasteEvent, installDom, selectText } from "./helpers.mjs";

const url = "https://example.com/docs";

function setup(t, config = {}) {
  const fixture = installDom('<textarea id="editor">Label</textarea>');
  const editor = new FeatherText("#editor", config).focus();
  t.after(() => {
    editor.destroy();
    fixture.cleanup();
  });
  selectText(fixture.window, editor.editor.firstChild);
  return { ...fixture, editor };
}

test("URL paste keeps selected formatting and records one secure, undoable edit", (t) => {
  const pastes = [];
  const { editor, window, document } = setup(t, {
    linkOnPaste: true,
    historyDebounceMs: 0,
    onPaste: (...args) => pastes.push(args),
  });
  const original = '<a href="https://example.com/docs">Other</a><b>Label</b>';
  editor.setHTML(original);
  selectText(window, editor.editor, 1, 2);
  const before = editor.history.length;
  const changes = [];
  editor.on("change", ({ html }) => changes.push(html));
  // Browsers dispatch input synchronously from createLink.
  const execute = document.execCommand;
  document.execCommand = (...args) => {
    const result = execute(...args);
    editor.editor.dispatchEvent(new window.Event("input"));
    return result;
  };
  const event = createPasteEvent("  " + url + "  ", "<p>Other clipboard data</p>");
  assert.equal(editor.handlePaste(event), true);
  assert.equal(event.defaultPrevented, true);
  const [other, link] = editor.editor.querySelectorAll("a");
  assert.equal(other.outerHTML, '<a href="https://example.com/docs">Other</a>');
  assert.equal(link.getAttribute("href"), url);
  assert.equal(link.target, "_blank");
  assert.equal(link.rel, "noopener noreferrer");
  assert.equal(link.innerHTML, "<b>Label</b>");
  assert.equal(window.getSelection().toString(), "Label");
  assert.equal(pastes.length, 1);
  assert.equal(pastes[0][0], event);
  assert.equal(pastes[0][1].text, "  " + url + "  ");
  assert.equal(pastes[0][2], editor);
  const linked = editor.getHTML();
  assert.deepEqual(changes, [linked]);
  assert.equal(editor.element.value, linked);
  assert.equal(editor.history.length, before + 1);
  assert.equal(editor.undo().getHTML(), original);
  assert.equal(window.getSelection().toString(), "Label");
  assert.equal(editor.redo().getHTML(), linked);
});

test("an existing selected link is updated in place without interpreting markup", (t) => {
  const { editor, window } = setup(t, { linkOnPaste: true });
  editor.setHTML('<a href="/old"><i>Label</i></a>');
  const anchor = editor.editor.firstChild;
  selectText(window, anchor.firstChild.firstChild);
  const destination = 'HTTP://example.com/?a="b"&c=1';
  editor.handlePaste(createPasteEvent(destination));
  assert.equal(anchor.getAttribute("href"), destination);
  assert.equal(anchor.rel, "noopener noreferrer");
  assert.equal(anchor.innerHTML, "<i>Label</i>");
  assert.match(editor.getHTML(), /a=&quot;b&quot;&amp;c=1/);
  selectText(window, editor.editor);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(anchor.getAttribute("href"), url);
  assert.equal(editor.editor.querySelectorAll("a").length, 1);
});

test("undoing a link keeps typing that was still waiting for a history snapshot", (t) => {
  const { editor, window } = setup(t, { linkOnPaste: true });
  editor.editor.textContent = "Just typed";
  editor.editor.dispatchEvent(new window.Event("input"));
  selectText(window, editor.editor.firstChild);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.undo().getHTML(), "Just typed");
  assert.equal(editor.undo().getHTML(), "Label");
});

test("ordinary paste remains the default and explicit text mode takes precedence", (t) => {
  const { editor, window } = setup(t);
  assert.equal(editor.config.linkOnPaste, false);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), url);
  editor.setConfig({ linkOnPaste: true, pasteMode: "text" }).setHTML("Label");
  selectText(window, editor.editor.firstChild);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), url);
});

test("a paste filter can veto, override, or defer to URL linking", (t) => {
  let override = false;
  const { editor, window } = setup(t, {
    linkOnPaste: true,
    pasteFilter: () => override,
  });
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), "Label");
  override = "https://override.example";
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), override);
  override = { type: "html", content: '<b onclick="bad()">Replacement</b>' };
  selectText(window, editor.editor);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), "<b>Replacement</b>");
  override = null;
  selectText(window, editor.editor);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.editor.querySelector("a").textContent, "Replacement");
});

test("only one absolute HTTP(S) URL qualifies for automatic linking", (t) => {
  const { editor, window } = setup(t, { linkOnPaste: true });
  for (const text of [
    "javascript:alert(1)", "mailto:name@example.com", "//example.com", "/docs",
    "example.com", "https:///docs", "https://host:invalid", "https://bad\u0000host",
    url + " more", url + "\n" + url,
  ]) {
    selectText(window, editor.editor);
    editor.handlePaste(createPasteEvent(text));
    assert.equal(editor.editor.textContent, text);
    assert.equal(editor.editor.querySelector("a"), null);
  }
});

test("collapsed or outside selections and failed commands use the original paste path", (t) => {
  const { editor, document, window, commands } = setup(t, { linkOnPaste: true });
  selectText(window, editor.editor.firstChild, 0, 0);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(commands.at(-1).command, "insertText");
  const outside = document.body.appendChild(document.createTextNode("Outside"));
  selectText(window, outside);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(commands.at(-1).command, "insertText");
  assert.equal(outside.data, "Outside");
  editor.setHTML("Label");
  selectText(window, editor.editor.firstChild);
  const execute = document.execCommand;
  document.execCommand = (command, ...args) =>
    command !== "createLink" && execute(command, ...args);
  editor.handlePaste(createPasteEvent(url));
  assert.equal(editor.getHTML(), url);
});

test("disabled and read-only editors block automatic linking", (t) => {
  const { editor, commands } = setup(t, { linkOnPaste: true });
  for (const disabled of [true, false]) {
    editor.setConfig({ disabled, readOnly: !disabled });
    const event = createPasteEvent(url);
    editor.handlePaste(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(editor.getHTML(), "Label");
    assert.equal(commands.length, 0);
  }
});
