import assert from "node:assert/strict";
import test from "node:test";

import FeatherText from "../src/feathertext.performance-entry.js";
import { installDom, selectText } from "./helpers.mjs";

function setup(t, config = {}) {
  const fixture = installDom('<textarea id="editor">one two</textarea><p id="outside">outside</p>');
  const editor = new FeatherText("#editor", { toolbar: ["bold", "find", "source"], ...config });
  t.after(() => {
    editor.destroy();
    fixture.cleanup();
  });
  return { ...fixture, editor };
}

test("typing serializes a visual edit once and leaves unchanged counter nodes alone", (t) => {
  const { editor, window } = setup(t, { historyDebounceMs: 0, countDebounceMs: 0 });
  const word = editor.wordCountEl.firstChild;
  const char = editor.charCountEl.firstChild;
  let reads = 0;
  const original = editor.getHTML.bind(editor);
  editor.getHTML = () => {
    reads++;
    return original();
  };
  editor.editor.textContent = "new day";
  editor.editor.dispatchEvent(new window.Event("input"));
  assert.equal(reads, 1);
  assert.equal(editor.wordCountEl.firstChild, word);
  assert.equal(editor.charCountEl.firstChild, char);
  assert.equal(editor.history.at(-1), "new day");
  assert.equal(editor.element.value, "new day");
});

test("a synchronous browser command emits one input and preserves pending typing on undo", (t) => {
  const { editor, document, window } = setup(t);
  const values = [];
  editor.element.addEventListener("input", () => values.push(editor.element.value));
  editor.editor.textContent = "typed";
  const send = () => editor.editor.dispatchEvent(new window.Event("input", { bubbles: true }));
  send();
  selectText(window, editor.editor.firstChild);
  const native = document.execCommand;
  document.execCommand = (...args) => {
    const result = native(...args);
    send();
    return result;
  };
  editor.exec("bold");
  assert.deepEqual(values, ["typed", "<b>typed</b>"]);
  editor.undo();
  assert.equal(editor.getHTML(), "typed");
  editor.undo();
  assert.equal(editor.getHTML(), "one two");
});

test("a host input listener can replace content without a stale history or change event", (t) => {
  const { editor, window } = setup(t, { historyDebounceMs: 0 });
  const changes = [];
  editor.on("change", ({ html }) => changes.push(html));
  editor.element.addEventListener("input", () => editor.setHTML("normalized"), { once: true });
  editor.editor.textContent = "uncommitted";
  editor.editor.dispatchEvent(new window.Event("input"));
  assert.deepEqual(changes, ["normalized"]);
  assert.deepEqual(editor.history, ["one two", "normalized"]);
});

test("selection helpers are scoped and the source text reflects current markup", (t) => {
  const { editor, document, window } = setup(t, { countDebounceMs: 0 });
  selectText(window, document.querySelector("#outside"));
  assert.equal(editor.getSelectedText(), "");
  assert.equal(editor.selectAll(), editor);
  assert.equal(editor.getSelectedText(), "one two");
  editor.toggleSource();
  const html = "<p>A &amp; B</p><p>one<br>two</p>";
  editor.source.value = html;
  editor.source.dispatchEvent(new window.Event("input"));
  assert.equal(editor.getText(), "A & B\none\ntwo");
  assert.equal(editor.wordCountEl.textContent, "5");
  editor.selectAll();
  assert.equal(editor.getSelectedText(), html);
  editor.setDisabled(true);
  editor.source.setSelectionRange(0, 0);
  editor.selectAll();
  assert.equal(editor.getSelectedText(), "");
});

test("toolbar paste targets the saved selection and respects later interaction changes", async (t) => {
  const { editor, window } = setup(t, { linkOnPaste: true });
  let finish;
  window.navigator.clipboard.readText = () => new Promise((resolve) => { finish = resolve; });
  selectText(window, editor.editor.firstChild, 0, 3);
  const paste = editor.pasteAction();
  selectText(window, editor.editor.firstChild, 4, 7);
  finish("https://example.com");
  assert.equal(await paste, editor);
  assert.equal(editor.editor.querySelector("a").textContent, "one");
  const original = editor.getHTML();
  for (const change of [() => editor.toggleSource(), () => editor.setReadOnly(true), () => editor.destroy()]) {
    const pending = editor.pasteAction();
    change();
    finish("discard me");
    assert.equal(await pending, false);
    assert.equal(editor.getHTML(), original);
    if (!editor._destroyed) editor.setReadOnly(false);
  }
});

test("read-only copy excludes a selection outside the editor", async (t) => {
  const { editor, window, document } = setup(t, { readOnly: true });
  let copied;
  window.navigator.clipboard.writeText = async (text) => { copied = text; };
  selectText(window, document.querySelector("#outside"));
  await editor.copyAction();
  assert.equal(copied, "one two");
});

test("toolbar focus skips hidden controls and respects IME and reserved keys", (t) => {
  const { editor, document, window, commands } = setup(t);
  editor.hideButton("bold").focus();
  const key = (key, options) => {
    const event = new window.KeyboardEvent("keydown", {
      key, bubbles: true, cancelable: true, ...options,
    });
    document.activeElement.dispatchEvent(event);
    return event.defaultPrevented;
  };
  assert.equal(key("b", { isComposing: true, ctrlKey: true }), false);
  assert.equal(key("b", { ctrlKey: true, altKey: true }), false);
  assert.equal(key("F10", { altKey: true }), true);
  assert.equal(document.activeElement.dataset.command, "find");
  assert.equal(key("Escape"), true);
  assert.equal(document.activeElement, editor.editor);
  assert.deepEqual(commands, []);
});

test("config changes distinguish plugin callbacks and support circular storage adapters", (t) => {
  const { editor } = setup(t);
  const events = [];
  const first = () => { events.push("first"); };
  const second = () => { events.push("second"); };
  editor.setConfig({ plugins: [first] }).setConfig({ plugins: [second] });
  assert.deepEqual(events, ["first", "second"]);
  const storage = { getItem() {}, setItem() {}, removeItem() {} };
  storage.context = storage;
  editor.setConfig({ autosave: { storage, debounce: 50 } });
  assert.doesNotThrow(() => editor.setConfig({ autosave: { storage, debounce: 75 } }));
  assert.equal(editor.config.autosave.debounce, 75);
});

test("replacements undo independently of uncommitted typing on both surfaces", (t) => {
  const { editor, window } = setup(t, { historyDebounceMs: 30000 });
  for (const source of [false, true]) {
    editor.setSourceMode(source);
    for (const all of [false, true]) {
      editor.setHTML("initial");
      if (source) editor.source.value = "typed typed";
      else editor.editor.textContent = "typed typed";
      editor.activeSurface().dispatchEvent(new window.Event("input"));
      if (all) editor.replaceAll("typed", "changed");
      else {
        editor.find("typed");
        editor.replaceCurrent("changed");
      }
      assert.equal(editor.getHTML(), all ? "changed changed" : "changed typed");
      assert.equal(editor.undo().getHTML(), "typed typed");
      assert.equal(editor.undo().getHTML(), "initial");
    }
  }
});

test("source insertion, indentation and native paste preserve the preceding typing step", (t) => {
  const { editor, window } = setup(t, { historyDebounceMs: 30000, startInSource: true });
  const { source } = editor;
  for (const edit of [
    () => editor.pasteIntoSource(" more"),
    () => editor.insertTable(1, 1),
    () => editor.handleSourceTab(false),
    () => editor.handleSourceEnter(),
    () => {
      const options = { inputType: "insertFromPaste", bubbles: true };
      source.dispatchEvent(new window.InputEvent("beforeinput", options));
      source.setRangeText(" more");
      source.dispatchEvent(new window.InputEvent("input", options));
    },
  ]) {
    source.value = "typed";
    source.dispatchEvent(new window.Event("input"));
    edit();
    assert.notEqual(editor.getHTML(), "typed");
    assert.equal(editor.undo().getHTML(), "typed");
    assert.equal(editor.undo().getHTML(), "one two");
  }
});
