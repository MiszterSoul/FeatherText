import { editorIcons } from "./icons.js";
import { translations } from "./i18n.js";

export const buttons = {};

function button(name, action = { cmd: name }) {
  buttons[name] = {
    icon: editorIcons[name],
    tip: translations.en[`toolbar.${name}`],
    ...action,
  };
}

button("bold");
button("italic");
button("underline");
button("strikethrough");
button("superscript");
button("subscript");
button("link", { handler: "insertLink" });
button("unlink");
button("image", { handler: "insertImage" });
button("video", { handler: "insertVideo" });
button("table", { handler: "insertTable" });
button("ul", { cmd: "insertUnorderedList" });
button("ol", { cmd: "insertOrderedList" });
button("indent");
button("outdent");
button("alignleft", { cmd: "justifyLeft" });
button("aligncenter", { cmd: "justifyCenter" });
button("alignright", { cmd: "justifyRight" });
button("alignjustify", { cmd: "justifyFull" });
button("blockquote", { cmd: "formatBlock", value: "blockquote" });
button("code", { handler: "insertCode" });
button("hr", { cmd: "insertHorizontalRule" });
button("undo", { handler: "undo" });
button("redo", { handler: "redo" });
button("find", { handler: "openFindReplace" });
button("fullscreen", { handler: "toggleFullscreen" });
button("source", { handler: "toggleSource" });
button("copy", { handler: "copyAction" });
button("paste", { handler: "pasteAction" });
button("clearformat", { handler: "clearFormatting" });

export class CommandManager {
  constructor(editor, adapter) {
    this.editor = editor;
    this.adapter = adapter;
  }

  execute(command, value = null, options = {}) {
    if (options.mutating !== false) {
      if (this.editor.isMutationBlocked() || this.editor.isSource) return false;
      // Browser commands act on the document selection, even across instances.
      if (!this.editor.selectionManager.range()) this.editor.focus();
    }
    const record = options.mutating !== false && options.record !== false;
    if (record) this.editor.flushHistory();
    const previous = this.executing;
    let result;
    try {
      this.executing = true;
      result = this.adapter.execute(command, value);
    } finally {
      this.executing = previous;
    }
    if (record && result) {
      this.editor.commitMutation(options.label || `command:${command}`, {
        nativeInput: options.nativeInput !== false,
      });
    }
    return result;
  }

  queryState(command) {
    return this.adapter.queryState(command);
  }

  run(name, definition = buttons[name]) {
    if (!definition) return false;
    if (definition.handler) return this.editor[definition.handler]();
    if (typeof definition.exec === "function") {
      if (this.editor.isMutationBlocked()) return false;
      this.editor.flushHistory();
      const result = definition.exec(this.editor);
      this.editor.commitMutation(`command:${name}`, { nativeInput: true });
      return result;
    }
    if (definition.cmd)
      return this.execute(definition.cmd, definition.value ?? null, {
        label: `command:${name}`,
      });
    return false;
  }
}
