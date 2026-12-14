import { restoreDialogFocus, trapDialogTab } from "./dialogs.js";

let findDialogSequence = 0;

const WORD_CHARACTER = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]";
const TEXT_BOUNDARY = "\u0000";
const BLOCK_ELEMENTS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

function findOffsets(
  text,
  term,
  { matchCase = false, wholeWord = false } = {},
) {
  if (!term) return [];
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = wholeWord
    ? `(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})`
    : literal;
  const expression = new RegExp(pattern, matchCase ? "gu" : "giu");
  return Array.from(text.matchAll(expression), ({ index, 0: match }) => ({
    start: index,
    end: index + match.length,
  }));
}

function textModel(editor) {
  const nodes = [];
  let text = "";
  const appendBoundary = () => {
    if (text && !text.endsWith(TEXT_BOUNDARY)) text += TEXT_BOUNDARY;
  };
  const visit = (node, root = false) => {
    if (node.nodeType === 3) {
      if (!node.data) return;
      const start = text.length;
      text += node.data;
      nodes.push({ node, start, end: text.length });
      return;
    }
    if (node.nodeType !== 1) return;
    if (!root && node.matches?.('script, style, [contenteditable="false"]')) {
      appendBoundary();
      return;
    }
    if (node.tagName === "BR") {
      appendBoundary();
      return;
    }
    const block = !root && BLOCK_ELEMENTS.has(node.tagName);
    if (block) appendBoundary();
    for (const child of node.childNodes) visit(child);
    if (block) appendBoundary();
  };
  visit(editor.editor, true);
  return { text, nodes };
}

function nodeIndexAt(nodes, offset, endPoint = false) {
  let low = 0;
  let high = nodes.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const end = nodes[middle].end;
    if (offset < end || (endPoint && offset === end)) high = middle;
    else low = middle + 1;
  }
  return low;
}

function rangeFor(editor, match, { nodes }) {
  const first = nodes[nodeIndexAt(nodes, match.start)];
  const last = nodes[nodeIndexAt(nodes, match.end, true)];
  if (!first || !last) return null;
  const range = editor.document.createRange();
  range.setStart(first.node, match.start - first.start);
  range.setEnd(last.node, match.end - last.start);
  return range;
}

function replaceMatch({ nodes }, match, replacement) {
  const firstIndex = nodeIndexAt(nodes, match.start);
  const lastIndex = nodeIndexAt(nodes, match.end, true);
  const first = nodes[firstIndex];
  const last = nodes[lastIndex];
  const startOffset = match.start - first.start;
  const endOffset = match.end - last.start;
  if (first === last) {
    first.node.data =
      first.node.data.slice(0, startOffset) +
      replacement +
      first.node.data.slice(endOffset);
  } else {
    first.node.data = first.node.data.slice(0, startOffset) + replacement;
    for (let index = firstIndex + 1; index < lastIndex; index += 1)
      nodes[index].node.data = "";
    last.node.data = last.node.data.slice(endOffset);
  }
  return { node: first.node, offset: startOffset };
}

function labelledCheckbox(documentRef, id, className, labelText) {
  const label = documentRef.createElement("label");
  label.className = "feather-find-option";
  const input = documentRef.createElement("input");
  input.id = id;
  input.type = "checkbox";
  input.className = className;
  label.append(input, documentRef.createTextNode(labelText));
  return { label, input };
}

function actionButton(documentRef, action, text) {
  const button = documentRef.createElement("button");
  button.type = "button";
  button.dataset.action = action;
  button.textContent = text;
  return button;
}

export class FindReplaceManager {
  constructor(editor) {
    this.editor = editor;
    this.active = null;
    this.term = "";
    this.replacement = "";
    this.options = { matchCase: false, wholeWord: false };
    this.matches = [];
    this.index = -1;
  }

  getModel() {
    return this.editor.isSource
      ? { text: this.editor.source.value }
      : textModel(this.editor);
  }

  result() {
    return {
      term: this.term,
      current: this.index >= 0 && this.matches.length ? this.index + 1 : 0,
      total: this.matches.length,
    };
  }

  find(term, options = {}) {
    this.term = String(term ?? "");
    this.options = {
      matchCase: !!options.matchCase,
      wholeWord: !!options.wholeWord,
    };
    return this.navigate(1, true);
  }

  findNext(term, options) {
    if (term !== undefined) return this.find(term, options || this.options);
    return this.navigate(1);
  }

  findPrevious(term, options) {
    if (term !== undefined) {
      this.term = String(term ?? "");
      this.options = {
        matchCase: !!(options || this.options).matchCase,
        wholeWord: !!(options || this.options).wholeWord,
      };
    }
    return this.navigate(-1, term !== undefined);
  }

  navigate(direction, reset = false) {
    const model = this.getModel();
    const previous = !reset && this.isCurrentModel(model) ? this.index : -1;
    this.refreshMatches(model);
    const count = this.matches.length;
    if (count) {
      this.index = previous < 0
        ? (direction > 0 ? 0 : count - 1)
        : (previous + direction + count) % count;
    }
    this.highlightCurrent(model);
    this.syncDialog();
    const result = this.result();
    this.editor.emit("find", result);
    return result;
  }

  isCurrentModel(model) {
    return this.searchedText === model.text &&
      this.searchedSource === this.editor.isSource;
  }

  refreshMatches(model = this.getModel()) {
    this.searchedText = model.text;
    this.searchedSource = this.editor.isSource;
    this.matches = model.nodes && this.term.includes(TEXT_BOUNDARY)
      ? []
      : findOffsets(model.text, this.term, this.options);
    this.index = this.matches.length ? 0 : -1;
    return model;
  }

  highlightCurrent(model) {
    if (this.index < 0 || !this.matches[this.index]) return false;
    const match = this.matches[this.index];
    if (this.editor.isSource) {
      this.editor.source.setSelectionRange(match.start, match.end);
      return true;
    }
    const range = rangeFor(this.editor, match, model);
    return this.selectRange(range);
  }

  selectRange(range) {
    const selection = this.editor.window.getSelection?.();
    if (!range || !selection) return false;
    const focused = this.editor.document.activeElement;
    selection.removeAllRanges();
    selection.addRange(range);
    if (
      this.active?.dialog.contains(focused) &&
      this.editor.document.activeElement !== focused
    ) focused.focus({ preventScroll: true });
    return true;
  }

  refreshDialog() {
    if (!this.active) return false;
    this.highlightCurrent(this.refreshMatches());
    this.syncDialog();
    return true;
  }

  replace(replacement = this.replacement) {
    return this.replaceCurrent(replacement);
  }

  replaceCurrent(replacement = this.replacement) {
    if (
      this.editor.isMutationBlocked() ||
      this.index < 0 ||
      !this.matches[this.index]
    )
      return false;
    const model = this.getModel();
    if (!this.isCurrentModel(model)) {
      this.highlightCurrent(this.refreshMatches(model));
      this.syncDialog();
      return false;
    }
    this.replacement = String(replacement ?? "");
    const match = this.matches[this.index];
    if (this.editor.isSource) {
      this.editor.source.setRangeText(
        this.replacement,
        match.start,
        match.end,
        "end",
      );
      this.editor.applySourceMutation("replace:current");
    } else {
      const { node, offset } = replaceMatch(model, match, this.replacement);
      const range = this.editor.document.createRange();
      range.setStart(node, offset);
      range.setEnd(node, offset + this.replacement.length);
      this.selectRange(range);
      this.editor.commitMutation("replace:current", { nativeInput: true });
    }
    const currentModel = this.refreshMatches();
    if (this.matches.length) {
      const next = this.matches.findIndex(
        (candidate) => candidate.start >= match.start + this.replacement.length,
      );
      this.index = next >= 0 ? next : 0;
    }
    this.highlightCurrent(currentModel);
    this.syncDialog();
    this.editor.emit("replace", { count: 1, ...this.result() });
    return true;
  }

  replaceAll(
    term = this.term,
    replacement = this.replacement,
    options = this.options,
  ) {
    if (this.editor.isMutationBlocked()) return 0;
    this.term = String(term ?? "");
    this.replacement = String(replacement ?? "");
    this.options = {
      matchCase: !!options.matchCase,
      wholeWord: !!options.wholeWord,
    };
    const model = this.refreshMatches();
    const matches = this.matches;
    if (!matches.length) {
      this.syncDialog();
      return 0;
    }

    if (this.editor.isSource) {
      const parts = [];
      let end = 0;
      for (const match of matches) {
        parts.push(model.text.slice(end, match.start), this.replacement);
        end = match.end;
      }
      parts.push(model.text.slice(end));
      this.editor.source.value = parts.join("");
      this.editor.applySourceMutation("replace:all");
    } else {
      for (let index = matches.length - 1; index >= 0; index -= 1)
        replaceMatch(model, matches[index], this.replacement);
      this.editor.commitMutation("replace:all", { nativeInput: true });
    }
    this.highlightCurrent(this.refreshMatches());
    this.syncDialog();
    this.editor.emit("replace", { count: matches.length, ...this.result() });
    return matches.length;
  }

  open() {
    if (this.active) {
      this.active.term.focus();
      this.active.term.select();
      return this.editor;
    }
    this.editor.dialogs?.close(false);
    const documentRef = this.editor.document;
    const focused = documentRef.activeElement;
    const previousFocus = this.editor.wrapper.contains(focused)
      ? focused
      : this.editor.activeSurface();
    const selected = this.editor.isSource
      ? this.editor.source.value.slice(
          this.editor.source.selectionStart,
          this.editor.source.selectionEnd,
        )
      : this.editor.window.getSelection?.().toString() || "";
    if (
      !this.term &&
      selected &&
      selected.length <= 200 &&
      !selected.includes("\n")
    )
      this.term = selected;

    const id = `feather_find_${++findDialogSequence}`;
    const backdrop = documentRef.createElement("div");
    backdrop.className = "feather-dialog-backdrop feather-find-backdrop";
    const dialog = documentRef.createElement("section");
    dialog.className = "feather-dialog feather-find-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", `${id}_title`);
    const title = documentRef.createElement("h2");
    title.id = `${id}_title`;
    title.textContent = this.editor.t("find.title");

    const form = documentRef.createElement("form");
    const findField = documentRef.createElement("div");
    findField.className = "feather-dialog-field";
    const findLabel = documentRef.createElement("label");
    findLabel.htmlFor = `${id}_term`;
    findLabel.textContent = this.editor.t("find.find");
    const termInput = documentRef.createElement("input");
    termInput.id = findLabel.htmlFor;
    termInput.className = "feather-find-term";
    termInput.type = "text";
    termInput.value = this.term;
    findField.append(findLabel, termInput);

    const replaceField = documentRef.createElement("div");
    replaceField.className = "feather-dialog-field";
    const replaceLabel = documentRef.createElement("label");
    replaceLabel.htmlFor = `${id}_replacement`;
    replaceLabel.textContent = this.editor.t("find.replaceWith");
    const replacementInput = documentRef.createElement("input");
    replacementInput.id = replaceLabel.htmlFor;
    replacementInput.className = "feather-replace-term";
    replacementInput.type = "text";
    replacementInput.value = this.replacement;
    replaceField.append(replaceLabel, replacementInput);

    const options = documentRef.createElement("div");
    options.className = "feather-find-options";
    const matchCase = labelledCheckbox(
      documentRef,
      `${id}_case`,
      "feather-find-match-case",
      this.editor.t("find.matchCase"),
    );
    matchCase.input.checked = this.options.matchCase;
    const wholeWord = labelledCheckbox(
      documentRef,
      `${id}_word`,
      "feather-find-whole-word",
      this.editor.t("find.wholeWord"),
    );
    wholeWord.input.checked = this.options.wholeWord;
    options.append(matchCase.label, wholeWord.label);

    const summary = documentRef.createElement("div");
    summary.className = "feather-find-summary";
    const count = documentRef.createElement("span");
    count.className = "feather-find-count";
    count.setAttribute("role", "status");
    count.setAttribute("aria-live", "polite");
    summary.appendChild(count);

    const actions = documentRef.createElement("div");
    actions.className = "feather-dialog-actions feather-find-actions";
    const previous = actionButton(
      documentRef,
      "previous",
      this.editor.t("find.previous"),
    );
    const next = actionButton(documentRef, "next", this.editor.t("find.next"));
    next.type = "submit";
    const replace = actionButton(
      documentRef,
      "replace",
      this.editor.t("find.replace"),
    );
    const replaceAll = actionButton(
      documentRef,
      "replace-all",
      this.editor.t("find.replaceAll"),
    );
    const close = actionButton(
      documentRef,
      "close",
      this.editor.t("common.close"),
    );
    actions.append(previous, next, replace, replaceAll, close);
    form.append(findField, replaceField, options, summary, actions);
    dialog.append(title, form);
    backdrop.appendChild(dialog);
    this.editor.wrapper.appendChild(backdrop);

    this.active = {
      backdrop,
      dialog,
      form,
      term: termInput,
      replacement: replacementInput,
      matchCase: matchCase.input,
      wholeWord: wholeWord.input,
      count,
      previousFocus,
      replace,
      replaceAll,
    };

    const update = () => {
      this.replacement = replacementInput.value;
      this.find(termInput.value, {
        matchCase: matchCase.input.checked,
        wholeWord: wholeWord.input.checked,
      });
    };
    termInput.addEventListener("input", update);
    replacementInput.addEventListener("input", () => {
      this.replacement = replacementInput.value;
    });
    matchCase.input.addEventListener("change", update);
    wholeWord.input.addEventListener("change", update);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      event.stopPropagation();
      this.findNext();
    });
    previous.addEventListener("click", () => this.findPrevious());
    replace.addEventListener("click", () =>
      this.replaceCurrent(replacementInput.value),
    );
    replaceAll.addEventListener("click", () =>
      this.replaceAll(termInput.value, replacementInput.value, {
        matchCase: matchCase.input.checked,
        wholeWord: wholeWord.input.checked,
      }),
    );
    close.addEventListener("click", () => this.close());
    backdrop.addEventListener("mousedown", (event) => {
      if (event.target === backdrop) {
        event.preventDefault();
        this.close();
      }
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        this.close();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        termInput.focus();
        termInput.select();
        return;
      }
      if (
        event.key === "Enter" &&
        event.shiftKey &&
        !event.isComposing &&
        (event.target === termInput || event.target === replacementInput)
      ) {
        event.preventDefault();
        this.findPrevious();
        return;
      }
      trapDialogTab(event, dialog);
    });

    this.refreshDialog();
    termInput.focus();
    termInput.select();
    this.editor.emit("finddialogopen", { dialog });
    return this.editor;
  }

  syncDialog() {
    if (!this.active) return;
    const result = this.result();
    const count = `${result.current} / ${result.total}`;
    if (this.active.count.textContent !== count) this.active.count.textContent = count;
    const blocked = this.editor.isMutationBlocked() || !result.total;
    const focused = this.editor.document.activeElement;
    if (blocked && (focused === this.active.replace || focused === this.active.replaceAll))
      this.active.term.focus();
    this.active.replace.disabled = blocked;
    this.active.replaceAll.disabled = blocked;
  }

  close() {
    if (!this.active) return this.editor;
    const { backdrop, previousFocus } = this.active;
    this.active = null;
    backdrop.remove();
    restoreDialogFocus(this.editor, previousFocus);
    this.editor.emit("finddialogclose", {});
    return this.editor;
  }

  destroy() {
    this.close();
    this.matches = [];
    this.searchedText = null;
    this.editor = null;
  }
}
