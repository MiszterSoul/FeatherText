import assert from "node:assert/strict";
import test from "node:test";
import FeatherText from "../src/feathertext.js";
import { installDom, selectText } from "./helpers.mjs";

function setup(t, config = {}) {
  const fixture = installDom('<textarea id="editor" aria-describedby="hint"></textarea><p id="hint">Help</p>');
  const editor = new FeatherText("#editor", config);
  t.after(() => {
    editor.destroy();
    fixture.cleanup();
  });
  return { ...fixture, editor };
}

test("color controls preserve order, clear only the selection and support undo", (t) => {
  const { editor, window } = setup(t, { toolbar: ["backcolor", "forecolor"] });
  const [back, fore] = editor.toolbar.querySelectorAll(".feather-color");
  assert.equal(fore.querySelector("button").getAttribute("aria-label"), "Text color");
  editor.setHTML("<p>abcde</p>");
  selectText(window, editor.editor.querySelector("p").firstChild);
  for (const [control, value] of [[fore, "#004499"], [back, "#ffcc55"]]) {
    const input = control.querySelector("input");
    input.value = value;
    input.dispatchEvent(new window.Event("change"));
    assert.equal(window.getSelection().toString(), "abcde");
  }
  const colored = editor.getHTML();
  selectText(window, editor.editor.querySelector("span").firstChild, 1, 4);
  fore.querySelector(".feather-clear-color").click();
  const spans = [...editor.editor.querySelectorAll("span")];
  assert.deepEqual(spans.map((span) => span.textContent), ["a", "bcd", "e"]);
  assert.deepEqual(spans.map((span) => !!span.style.color), [true, false, true]);
  assert.ok(spans.every((span) => span.style.backgroundColor));
  assert.equal(window.getSelection().toString(), "bcd");
  assert.equal(editor.element.value, editor.getHTML());
  editor.undo();
  assert.equal(editor.getHTML(), colored);
});

test("formatting across blocks preserves paragraphs, links and unrelated marks", (t) => {
  const { editor, window } = setup(t);
  const original = '<p>one <strong>two</strong></p><p><a href="/news">three</a></p>';
  editor.setHTML(original);
  selectText(window, editor.editor);
  assert.ok(editor.applyInlineStyle("color", "#008844"));
  assert.equal(editor.editor.querySelectorAll("p span").length, 3);
  assert.equal(editor.editor.querySelector("span p"), null);
  assert.equal(window.getSelection().toString(), "one twothree");
  assert.ok(editor.clearColor("fore"));
  assert.equal(editor.getHTML(), original);
  assert.equal(editor.clearColor("fore"), false);
});

test("clear color cannot modify an external selection or a blocked surface", (t) => {
  const { editor, window, document } = setup(t);
  const outside = document.querySelector("#hint");
  outside.style.color = "red";
  selectText(window, outside);
  assert.equal(editor.clearColor("fore"), false);
  assert.equal(outside.style.color, "red");
  editor.setHTML('<span style="color: red">text</span>').setReadOnly(true);
  selectText(window, editor.editor.firstChild);
  assert.equal(editor.clearColor("fore"), false);
  assert.equal(editor.editor.firstChild.style.color, "red");
});

test("inserting source while in visual mode preserves recent typing and undo", (t) => {
  const { editor, window } = setup(t);
  editor.editor.innerHTML = "<p>Recent typing</p>";
  editor.editor.dispatchEvent(new window.Event("input"));
  editor.pasteIntoSource("<p>Appended</p>");
  assert.equal(editor.getHTML(), "<p>Recent typing</p><p>Appended</p>");
  assert.equal(editor.element.value, editor.getHTML());
  editor.undo();
  assert.equal(editor.getHTML(), "<p>Recent typing</p>");
});

test("syntax highlighting always preserves the source buffer as visible text", (t) => {
  const { editor } = setup(t);
  assert.equal(editor._sourceRefreshHandle, null);
  assert.equal(editor.editor.getAttribute("aria-describedby"), "hint");
  assert.equal(editor.source.getAttribute("aria-describedby"), "hint");
  editor.toggleSource();
  for (const [language, text] of [
    ["html", '<a href="/page?x=3&amp;y=4" class="link">Hi</a>\n<!-- <i> -->'],
    ["html", '<p data-value="a > b"><em>hi</em></p>\n<!-- unfinished'],
    ["html", '<img alt="in progress'],
    ["html", '<a' + '-'.repeat(24000)],
    ["html", '<!--'.repeat(12000)],
    ["xml", '<item value="x > y">42</item>'],
    ["css", '/* 12px */ .name { color: red; content: "<a>"; }'],
    ["javascript", 'const message = "class = 2"; // hello\nlet a = 1;'],
    ["json", '{"a": 12, "value": "a < b", "test": true}'],
  ]) {
    editor.sourceLanguage = language;
    editor.source.value = text;
    editor.highlightSource();
    assert.equal(editor.codeOverlay.textContent, text);
    assert.equal(editor.codeOverlay.querySelector(":not(span)"), null);
  }
  editor.source.value = "a\nb\n";
  editor.renderGutter();
  assert.equal(editor.sourceGutter.textContent, "1\n2\n3");
  const textNode = editor.sourceGutter.firstChild;
  editor.source.value = "a\nbc\n";
  editor.renderGutter();
  assert.equal(editor.sourceGutter.firstChild, textNode);
});

test("source highlighting reuses unchanged tokens and discards a changed tail", (t) => {
  const { editor } = setup(t, { sourceHighlightThreshold: 80 });
  editor.setHTML("<p>one</p><p>two</p>").toggleSource();
  const overlay = editor.codeOverlay;
  const first = overlay.querySelector(".tok-tag");
  const last = overlay.lastChild;
  const highlight = (text) => {
    editor.source.value = text;
    editor.highlightSource();
    assert.equal(overlay.textContent, text);
  };
  highlight("<p>edited</p><p>two</p>");
  assert.equal(overlay.querySelector(".tok-tag"), first);
  assert.equal(overlay.lastChild, last);
  highlight("<p>edited</p><!-- note -->");
  assert.equal(overlay.querySelector(".tok-tag"), first);
  assert.equal(overlay.querySelector(".tok-com").textContent, "<!-- note -->");
  highlight("<p>edited</p>");
  assert.equal(overlay.querySelector(".tok-com"), null);
  highlight("<p>" + "x".repeat(90) + "</p>");
  assert.equal(overlay.childElementCount, 0);
  highlight("<em>back</em>");
  assert.equal(overlay.querySelector(".tok-tag").textContent, "em");
  highlight("");
  assert.equal(overlay.childNodes.length, 0);
});

test("reused highlight tokens display markup as text and repair unexpected elements", (t) => {
  const { editor, document } = setup(t, { startInSource: true });
  const { source, codeOverlay } = editor;
  const highlight = (value) => {
    source.value = value;
    editor.highlightSource();
    assert.equal(codeOverlay.textContent, value);
    assert.equal(codeOverlay.querySelector(":not(span)"), null);
  };
  highlight('<!-- before -->');
  const comment = codeOverlay.firstChild;
  highlight('<!-- <strong>after</strong> -->');
  assert.equal(codeOverlay.firstChild, comment);
  assert.equal(comment.childElementCount, 0);
  const wrong = document.createElement("div");
  wrong.className = "tok-com";
  comment.replaceWith(wrong);
  highlight('<!-- <em>literal</em> -->');
  assert.equal(codeOverlay.firstChild.localName, "span");
});
