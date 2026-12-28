(() => {
  "use strict";

  const status = document.getElementById("api-status");
  const output = document.getElementById("api-output");
  const theme = document.getElementById("api-theme");
  const controls = theme.closest("fieldset");
  let editor = null;

  const minimalToolbar = [
    "format",
    "bold",
    "italic",
    "|",
    "ul",
    "ol",
    "|",
    "undo",
    "redo",
    "source",
  ];

  const fullToolbar = [
    "format",
    "fontname",
    "fontsize",
    "|",
    "bold",
    "italic",
    "underline",
    "strikethrough",
    "superscript",
    "subscript",
    "|",
    "link",
    "unlink",
    "image",
    "video",
    "table",
    "|",
    "ul",
    "ol",
    "indent",
    "outdent",
    "|",
    "alignleft",
    "aligncenter",
    "alignright",
    "alignjustify",
    "|",
    "blockquote",
    "code",
    "clearformat",
    "hr",
    "|",
    "forecolor",
    "backcolor",
    "|",
    "undo",
    "redo",
    "find",
    "|",
    "fullscreen",
    "source",
    "copy",
    "paste",
  ];

  function show(message, { error = false } = {}) {
    status.textContent = message;
    status.classList.toggle("is-error", error);
    status.classList.toggle("is-ready", !error);
  }

  function updateOutput(html) {
    if (output) output.textContent = html;
  }

  function createEditor(html) {
    [editor] = window.FeatherText.init("#api-editor", {
      theme: theme?.value || "dark-b",
      ariaLabel: "Runtime API rich-text editor",
      sourceAriaLabel: "Runtime API HTML source editor",
      sanitizePaste: true,
      toolbar: minimalToolbar,
      onChange(nextHTML) {
        updateOutput(nextHTML);
      },
    });
    if (html !== undefined) editor.setHTML(html);
    updateOutput(editor.getHTML());
  }

  if (!window.FeatherText) {
    show(
      "Generated bundle unavailable. Run npm run build, then serve the repository.",
      { error: true },
    );
    return;
  }

  createEditor();
  controls.disabled = false;
  show(`Editor ready · ${window.FeatherText.version || "development build"}`);

  theme?.addEventListener("change", () => {
    editor.setTheme(theme.value);
    show(`Theme set to ${theme.value}.`);
  });

  document.getElementById("api-minimal")?.addEventListener("click", () => {
    editor.setToolbar(minimalToolbar);
    show("Minimal toolbar applied.");
  });

  document.getElementById("api-full")?.addEventListener("click", () => {
    editor.setToolbar(fullToolbar);
    show("Full toolbar applied.");
  });

  document.getElementById("api-content")?.addEventListener("click", () => {
    editor.setHTML(
      "<h2>Replaced through setHTML()</h2><p>The original textarea value is updated too.</p>",
    );
    updateOutput(editor.getHTML());
    show("HTML replaced and synchronized to the textarea.");
  });

  document.getElementById("api-source")?.addEventListener("click", () => {
    const inserted = editor.pasteIntoSource(
      "<blockquote><strong>Inserted through pasteIntoSource()</strong></blockquote>",
    );
    if (inserted === false) {
      show("Enable editing to insert source content.", { error: true });
      return;
    }
    updateOutput(editor.getHTML());
    show("Source content inserted and synchronized.");
  });

  document.getElementById("api-disable")?.addEventListener("click", () => {
    editor.disable();
    show("Editor disabled.");
  });

  document.getElementById("api-enable")?.addEventListener("click", () => {
    editor.enable();
    editor.focus();
    show("Editor enabled and focused.");
  });

  document.getElementById("api-recreate")?.addEventListener("click", () => {
    const html = editor.getHTML();
    editor.destroy();
    createEditor(html);
    show("Editor recreated with the textarea content preserved explicitly.");
  });
})();
