import assert from "node:assert/strict";
import test from "node:test";
import FeatherText, { buttons } from "../src/feathertext.js";
import { installDom, selectText } from "./helpers.mjs";

function setup(t, toolbar) {
  const fixture = installDom();
  const editor = new FeatherText("#editor", { toolbar });
  t.after(() => {
    editor.destroy();
    fixture.cleanup();
  });
  const button = (name) => editor.toolbar.querySelector(`[data-command="${name}"]`);
  return { ...fixture, editor, button };
}

test("script and find buttons have localized labels, tooltips and decorative icons", (t) => {
  const { editor, button } = setup(t, ["superscript", "subscript", "find"]);
  const labels = [
    ["superscript", "Superscript (Ctrl+.)", "Felső index (Ctrl+.)"],
    ["subscript", "Subscript (Ctrl+,)", "Alsó index (Ctrl+,)"],
    ["find", "Find and replace (Ctrl+F)", "Keresés és csere (Ctrl+F)"],
  ];
  for (const [name, english] of labels) {
    assert.equal(buttons[name].tip, english);
    assert.equal(button(name).getAttribute("aria-label"), english);
    assert.ok(button(name).querySelector('svg[aria-hidden="true"][focusable="false"]'));
  }
  editor.setLanguage("hu");
  for (const [name, , hungarian] of labels) {
    assert.equal(button(name).getAttribute("aria-label"), hungarian);
    assert.equal(button(name).dataset.featherTooltip, hungarian);
  }
});

test("script buttons and shortcuts use native commands and reflect selection state", (t) => {
  const { editor, button, commands, commandStates, window } = setup(t, ["subscript", "superscript"]);
  for (const [name, key, modifier] of [
    ["superscript", ".", "ctrlKey"],
    ["subscript", ",", "metaKey"],
  ]) {
    const control = button(name);
    assert.equal(control.getAttribute("aria-pressed"), "false");
    commandStates.set(name, true);
    control.click();
    assert.equal(control.getAttribute("aria-pressed"), "true");
    const event = new window.KeyboardEvent("keydown", {
      key, [modifier]: true, bubbles: true, cancelable: true,
    });
    editor.editor.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
  }
  assert.deepEqual(commands.map(({ command }) => command), [
    "superscript", "superscript", "subscript", "subscript",
  ]);
});

test("find opens with the selection in focus and remains available for read-only source", (t) => {
  const { editor, button, window, document } = setup(t, ["find", "superscript", "subscript"]);
  editor.setHTML("<p>one two</p>").focus();
  selectText(window, editor.editor.querySelector("p").firstChild, 4, 7);
  button("find").click();
  assert.equal(document.activeElement, editor.findReplaceManager.active.term);
  assert.equal(document.activeElement.value, "two");
  editor.closeFindReplace();

  editor.toggleSource();
  for (const name of ["superscript", "subscript"]) {
    assert.equal(button(name).disabled, true);
    assert.equal(button(name).getAttribute("aria-pressed"), "false");
  }
  editor.setReadOnly(true);
  button("find").click();
  const { term, replace, replaceAll } = editor.findReplaceManager.active;
  assert.equal(document.activeElement, term);
  assert.equal(replace.disabled, true);
  assert.equal(replaceAll.disabled, true);
  editor.closeFindReplace();
  editor.disable();
  assert.equal(button("find").disabled, true);
});
