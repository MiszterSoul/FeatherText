import test from "node:test";
import assert from "node:assert/strict";

import * as core from "../src/feathertext.js";
import FeatherText, * as entry from "../src/feathertext.performance-entry.js";
import { installDom } from "./helpers.mjs";

test("the public entry exposes the core constructor and named exports", () => {
  for (const [name, value] of Object.entries(core)) {
    assert.equal(entry[name], value, name);
  }
});

test("fancy effects require a boolean opt-in for every configuration path", () => {
  const { cleanup } = installDom();
  try {
    const editor = new FeatherText("#editor", { fancy: "true" });
    const tooltip = editor.ensureTooltip();
    assert.equal(editor.config.fancy, false);
    editor.setFancy(true).setConfig({ fancy: 1 });
    assert.equal(editor.config.fancy, false);
    editor.setFancy(true).setFancy("false");
    assert.equal(editor.config.fancy, false);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), false);
    assert.equal(tooltip.classList.contains("feather-fancy"), false);
    editor.destroy();
  } finally {
    cleanup();
  }
});

test("fancy effects are disabled by default", () => {
  const { document, cleanup } = installDom();
  try {
    const editor = new FeatherText(document.getElementById("editor"));
    const tooltip = editor.ensureTooltip();

    assert.equal(editor.config.fancy, false);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), false);
    assert.equal(tooltip.classList.contains("feather-fancy"), false);
  } finally {
    cleanup();
  }
});

test("fancy effects can be enabled at construction or runtime", () => {
  const { cleanup } = installDom();
  try {
    const [editor] = FeatherText.init("#editor", { fancy: true });
    const tooltip = editor.ensureTooltip();

    assert.equal(editor instanceof FeatherText, true);
    assert.equal(editor.config.fancy, true);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), true);
    assert.equal(tooltip.classList.contains("feather-fancy"), true);

    assert.equal(editor.setFancy(false), editor);
    assert.equal(editor.config.fancy, false);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), false);
    assert.equal(tooltip.classList.contains("feather-fancy"), false);
  } finally {
    cleanup();
  }
});

test("setConfig preserves or explicitly changes fancy mode after rebuilding", () => {
  const { cleanup } = installDom();
  try {
    const [editor] = FeatherText.init("#editor", { fancy: true });

    assert.equal(editor.setConfig({ theme: "light" }), editor);
    assert.equal(editor.config.fancy, true);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), true);

    editor.setConfig({ fancy: false });
    assert.equal(editor.config.fancy, false);
    assert.equal(editor.wrapper.classList.contains("feather-fancy"), false);
  } finally {
    cleanup();
  }
});

test("encoded source tags decode without altering encoded text inside real markup", () => {
  const { cleanup } = installDom();
  try {
    const [editor] = FeatherText.init("#editor");

    assert.equal(editor.renderSourceToHTML("&lt;p&gt;Hello&lt;/p&gt;"), "<p>Hello</p>");
    assert.equal(editor.renderSourceToHTML("&#60;p&#62;Hello&#60;/p&#62;"), "<p>Hello</p>");
    assert.equal(editor.renderSourceToHTML("<p>&lt;code&gt;</p>"), "<p>&lt;code&gt;</p>");
    assert.equal(editor.renderSourceToHTML("Fish &amp; Chips"), "Fish &amp; Chips");
  } finally {
    cleanup();
  }
});

test("the public entry preserves encoded text from untrusted input across mode and history changes", () => {
  const { cleanup } = installDom();
  try {
    const editor = new FeatherText("#editor");
    const encoded = "&lt;em&gt;example&lt;/em&gt;";
    editor.setUntrustedHTML(encoded);
    assert.equal(editor.getHTML(), encoded);
    editor.toggleSource().toggleSource();
    assert.equal(editor.getHTML(), encoded);
    editor.setHTML("updated").undo();
    assert.equal(editor.getHTML(), encoded);
    assert.equal(editor.getText(), "<em>example</em>");
    editor.destroy();
  } finally {
    cleanup();
  }
});
