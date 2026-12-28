import assert from "node:assert/strict";
import test from "node:test";
import FeatherText from "../src/feathertext.js";
import { installDom, selectText } from "./helpers.mjs";

function setup(t, html, config = {}) {
  const fixture = installDom();
  const { window } = fixture;
  const editor = new FeatherText("#editor", config).setHTML(html).focus();
  t.after(() => {
    editor.destroy();
    fixture.cleanup();
  });
  function tab(options = {}) {
    const event = new window.KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Tab",
      ...options,
    });
    editor.editor.dispatchEvent(event);
    return event.defaultPrevented;
  }
  return { editor, window, tab, table: editor.editor.querySelector("table") };
}

test("the two-argument API keeps its markup and source captions are plain text", (t) => {
  const { editor } = setup(t, "");
  assert.equal(editor.insertTable(1, 1), editor);
  assert.equal(
    editor.getHTML(),
    "<table><tbody><tr><td><br></td></tr></tbody></table><p><br></p>",
  );
  editor.undo().toggleSource();
  const caption = 'Q1 & Q2 </caption><img src="x">';
  assert.equal(editor.insertTable(2, 2, { caption, headerColumn: true }), editor);
  assert.match(editor.source.value, /<caption>Q1 &amp; Q2 &lt;\/caption&gt;/);
  assert.equal(editor.element.value, editor.source.value);
  const table = editor.editor.querySelector("table");
  assert.equal(table.caption.textContent, caption);
  assert.equal(table.querySelector("img, thead"), null);
  assert.equal(table.querySelectorAll('th[scope="row"]').length, 2);
  editor.undo();
  assert.equal(editor.source.value, "");
});

test("the localized dialog creates scoped headers that survive row and column insertion", async (t) => {
  const { editor, window } = setup(t, "", { language: "hu" });
  const result = editor.insertTable();
  const { fields, confirm } = editor.dialogs.active;
  for (const name of ["caption", "headerRow", "headerColumn"]) {
    const field = fields.get(name);
    assert.equal(field.labels[0].textContent, editor.t(`table.${name}`));
    if (name === "caption") field.value = "Prices";
    else {
      assert.equal(field.type, "checkbox");
      assert.equal(field.checked, false);
      field.click();
    }
  }
  confirm.click();
  assert.equal(await result, true);
  const table = editor.editor.querySelector("table");
  assert.equal(table.caption.textContent, "Prices");
  assert.equal(table.rows.length, 3);
  assert.equal(table.tHead.rows.length, 1);
  assert.equal(table.tBodies[0].rows.length, 2);
  selectText(window, table.rows[0].cells[0], 0, 0);
  assert.equal(editor.addTableRow(), editor);
  assert.equal(table.tHead.rows.length, 1);
  assert.equal(table.tBodies[0].rows.length, 3);
  selectText(window, table.rows[1].cells[0], 0, 0);
  assert.equal(editor.addTableColumn(), editor);
  assert.equal(table.tHead.querySelectorAll('th[scope="col"]').length, 4);
  for (const row of table.tBodies[0].rows) {
    assert.equal(row.cells[0].scope, "row");
    assert.equal(row.querySelectorAll("td").length, 3);
  }
});

test("Tab after a header-only table creates its first data row", (t) => {
  const { editor, window, tab } = setup(t, "");
  editor.insertTable(1, 2, { headerRow: true, caption: "  " });
  const table = editor.editor.querySelector("table");
  assert.equal(table.caption, null);
  selectText(window, table.rows[0].cells[1], 0, 0);
  assert.equal(tab(), true);
  assert.equal(table.tHead.rows.length, 1);
  assert.equal(table.tBodies[0].rows[0].innerHTML, "<td><br></td><td><br></td>");
  assert.equal(window.getSelection().anchorNode, table.rows[1].cells[0]);
});

test("Tab moves across table sections and Shift+Tab can leave the first cell", (t) => {
  const { editor, window, table, tab } = setup(t,
    "<table><thead><tr><th><strong>Title</strong></th></tr></thead>" +
    "<tbody><tr></tr><tr><th>Label</th><td>Value</td></tr></tbody></table>",
  );
  const history = editor.history;
  selectText(window, table.querySelector("strong").firstChild);
  assert.equal(tab({ shiftKey: true }), false);
  for (const cell of table.rows[2].cells) {
    assert.equal(tab(), true);
    assert.equal(window.getSelection().anchorNode, cell);
    assert.equal(window.getSelection().isCollapsed, true);
  }
  assert.equal(tab({ shiftKey: true }), true);
  assert.equal(tab({ shiftKey: true }), true);
  assert.equal(window.getSelection().anchorNode, table.rows[0].cells[0]);
  assert.deepEqual(editor.history, history);
});

test("Tab adds one undoable row after typing and releases focus at the limit", (t) => {
  const { editor, window, table, tab } = setup(t,
    '<table><tr id="item"><th>Name</th><td>Cost</td></tr></table>',
    { tableMaxRows: 2 },
  );
  const text = table.querySelector("td").firstChild;
  text.appendData("s");
  selectText(window, text, 5, 5);
  editor.editor.dispatchEvent(new window.Event("input"));
  const typed = editor.getHTML();
  let inputs = 0;
  editor.element.addEventListener("input", () => inputs++);

  assert.equal(tab(), true);
  const next = table.rows[1];
  assert.equal(next.innerHTML, "<th><br></th><td><br></td>");
  assert.equal(next.id, "");
  assert.equal(window.getSelection().anchorNode, next.cells[0]);
  assert.equal(editor.element.value, editor.getHTML());
  assert.equal(tab(), true);
  assert.equal(tab(), false);
  assert.equal(inputs, 1);
  assert.equal(table.rows.length, 2);

  editor.undo();
  assert.equal(editor.getHTML(), typed);
  assert.equal(window.getSelection().anchorOffset, 5);
  editor.redo();
  const restored = editor.editor.querySelector("table").rows[1];
  assert.equal(window.getSelection().anchorNode, restored.cells[0]);
});

test("nested tables have independent navigation and growth", (t) => {
  const { window, table, tab } = setup(t,
    "<table><tr><td>Outer<table><tr><td>Inner</td></tr></table></td>" +
    "<td>End</td></tr></table>",
  );
  const inner = table.querySelector("table");
  selectText(window, table.rows[0].cells[0].firstChild, 0, 0);
  assert.equal(tab(), true);
  assert.equal(window.getSelection().anchorNode, table.rows[0].cells[1]);
  selectText(window, inner.querySelector("td"), 0, 0);
  assert.equal(tab({ shiftKey: true }), false);
  assert.equal(tab(), true);
  assert.equal(window.getSelection().anchorNode, inner.rows[1].cells[0]);
  assert.equal(table.rows.length, 1);
});

test("modified, composing, canceled and blocked key presses leave cells alone", (t) => {
  const { editor, window, table, tab } = setup(t, "<table><tr><td>A</td></tr></table>");
  selectText(window, table.querySelector("td"), 0, 0);
  for (const key of ["ctrlKey", "altKey", "metaKey", "isComposing"])
    assert.equal(tab({ [key]: true }), false);
  assert.equal(tab({ cancelable: false }), false);
  const canceled = new window.KeyboardEvent("keydown", { key: "Tab", cancelable: true });
  canceled.preventDefault();
  assert.equal(editor.handleTableTab(canceled), false);
  editor.setReadOnly(true);
  assert.equal(tab(), false);
  editor.setReadOnly(false).setDisabled(true);
  assert.equal(tab(), false);
  assert.equal(table.rows.length, 1);
});

test("table commands ignore selections outside the editor", (t) => {
  const { editor, window, tab } = setup(t, "<p>Body</p>");
  window.document.body.insertAdjacentHTML("beforeend", "<table><tr><td>X</td></tr></table>");
  const outside = window.document.querySelector("td");
  selectText(window, outside, 0, 0);
  assert.equal(tab(), false);
  assert.equal(editor.addTableRow(), false);
  assert.equal(editor.deleteTable(), false);
  assert.equal(outside.isConnected, true);
});

test("growth checks both dimensions of an imported table, including colspan", (t) => {
  const { editor, window, table, tab } = setup(t,
    '<table><tr><th colspan="3">Title</th></tr><tr><td>A</td></tr></table>',
    { tableMaxRows: 3, tableMaxColumns: 2 },
  );
  selectText(window, table.querySelector("td"), 0, 0);
  assert.equal(tab(), false);
  assert.equal(editor.addTableRow(), false);
  assert.equal(editor.addTableColumn(), false);
  editor.setConfig({ tableMaxRows: 1, tableMaxColumns: 4 });
  assert.equal(editor.addTableColumn(), false);
  editor.setConfig({ tableMaxRows: 2 });
  assert.equal(editor.addTableColumn(), editor);
  assert.equal(editor.addTableColumn(), false);
});

test("row spans count against the column limit only within their section", (t) => {
  const { editor, window, table } = setup(t,
    '<table><thead><tr><th rowspan="0">Title</th></tr></thead>' +
    '<tbody><tr><th rowspan="2">A</th></tr><tr><td>B</td></tr></tbody></table>',
    { tableMaxColumns: 2 },
  );
  selectText(window, table.querySelector("td"), 0, 0);
  assert.equal(editor.addTableRow(), editor);
  assert.equal(editor.addTableColumn(), false);
});
