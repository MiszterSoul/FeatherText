import { textModel, TEXT_BOUNDARY } from "./text-model.js";
import { restoreDialogFocus, trapDialogTab } from "./dialogs.js";

let findDialogSequence = 0;

const WORD_CHARACTER = "[\\p{L}\\p{M}\\p{N}\\p{Pc}]";
function findOffsets(text, term, { matchCase, wholeWord }) {
  if (!term) return [];
  const literal = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = wholeWord
    ? `(?<!${WORD_CHARACTER})${literal}(?!${WORD_CHARACTER})`
    : literal;
  const expression = new RegExp(pattern, matchCase ? "gu" : "giu");
  const matches = [];
  let match;
  while ((match = expression.exec(text)))
    matches.push({ start: match.index, end: expression.lastIndex });
  return matches;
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

function replaceMatches({ text, nodes }, matches, replacement) {
  let index = 0;
  let offset = 0;
  const replaceUntil = (end) => {
    let output = "";
    while (index < matches.length && matches[index].start < end) {
      const match = matches[index++];
      output += text.slice(offset, match.start) + replacement;
      offset = match.end;
    }
    return output + text.slice(offset, end);
  };
  if (!nodes) return replaceUntil(text.length);

  // Write each affected node once. A match spanning wrappers inserts its
  // replacement in the first node and skips the consumed text in later nodes.
  const firstIndex = nodeIndexAt(nodes, matches[0].start);
  for (let i = firstIndex; i < nodes.length; i += 1) {
    const { node, start, end } = nodes[i];
    if (offset <= start) {
      if (index === matches.length) break;
      if (matches[index].start >= end) continue;
      offset = start;
    }
    node.data = replaceUntil(end);
  }
  return nodes[firstIndex];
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
    if (!this.term) return { text: "" };
    if (this.editor.isSource) return { text: this.editor.source.value };
    // takeRecords also catches edits made synchronously before the callback.
    if (this.model && !this.observer.takeRecords().length) return this.model;
    this.observer ??= new this.editor.window.MutationObserver(() =>
      this.clearModel(),
    );
    this.observer.observe(this.editor.editor, {
      subtree: true,
      childList: true,
      characterData: true,
      attributeFilter: ["contenteditable"],
    });
    this.model = textModel(this.editor.editor);
    return this.model;
  }

  clearModel() {
    this.observer?.disconnect();
    this.model = null;
  }

  result() {
    return {
      term: this.term,
      current: this.index >= 0 && this.matches.length ? this.index + 1 : 0,
      total: this.matches.length,
    };
  }

  setQuery(term, options) {
    this.term = String(term ?? "");
    this.options = {
      matchCase: !!options.matchCase,
      wholeWord: !!options.wholeWord,
    };
  }

  find(term, options = {}) {
    return this.navigate(1, term ?? "", options);
  }

  findNext(term, options) {
    return this.navigate(1, term, options);
  }

  findPrevious(term, options) {
    return this.navigate(-1, term, options);
  }

  navigate(direction, term, options) {
    if (term !== undefined) this.setQuery(term, options || this.options);
    const model = this.getModel();
    if (term !== undefined || !this.isCurrentModel(model)) {
      this.refreshMatches(model);
      if (direction < 0) this.index = this.matches.length - 1;
    } else if (this.matches.length) {
      const count = this.matches.length;
      this.index = (this.index + direction + count) % count;
    }
    const result = this.showCurrent(model);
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

  showCurrent(model) {
    const match = this.matches[this.index];
    if (match) {
      if (this.editor.isSource)
        this.editor.source.setSelectionRange(match.start, match.end);
      else this.selectRange(rangeFor(this.editor, match, model));
    }
    const result = this.result();
    this.syncDialog(result);
    return result;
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
    this.showCurrent(this.refreshMatches());
    return true;
  }

  replace(replacement = this.replacement) {
    return this.replaceCurrent(replacement);
  }

  replaceCurrent(replacement = this.replacement) {
    if (this.editor.isMutationBlocked() || !this.term) return false;
    const model = this.getModel();
    if (!this.isCurrentModel(model)) {
      this.showCurrent(this.refreshMatches(model));
      return false;
    }
    const match = this.matches[this.index];
    if (!match) return false;
    this.replacement = String(replacement ?? "");
    this.editor.flushHistory();
    if (this.editor.isSource) {
      this.editor.source.setRangeText(
        this.replacement,
        match.start,
        match.end,
        "end",
      );
      this.editor.applySourceMutation("replace:current");
    } else {
      const { node, start } = replaceMatches(model, [match], this.replacement);
      const offset = match.start - start;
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
    const result = this.showCurrent(currentModel);
    this.editor.emit("replace", { count: 1, ...result });
    return true;
  }

  replaceAll(
    term = this.term,
    replacement = this.replacement,
    options = this.options,
  ) {
    if (this.editor.isMutationBlocked()) return 0;
    this.setQuery(term, options);
    this.replacement = String(replacement ?? "");
    const model = this.refreshMatches();
    const matches = this.matches;
    if (!matches.length) {
      this.syncDialog();
      return 0;
    }

    this.editor.flushHistory();
    const replaced = replaceMatches(model, matches, this.replacement);
    if (this.editor.isSource) {
      this.editor.source.value = replaced;
      this.editor.applySourceMutation("replace:all");
    } else this.editor.commitMutation("replace:all", { nativeInput: true });
    const result = this.showCurrent(this.refreshMatches());
    this.editor.emit("replace", { count: matches.length, ...result });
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
    if (!this.term) {
      const selected = this.editor.getSelectedText();
      if (selected.length <= 200 && !selected.includes("\n"))
        this.term = selected;
    }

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
    const textField = (name, className, labelKey) => {
      const field = documentRef.createElement("div");
      field.className = "feather-dialog-field";
      const label = documentRef.createElement("label");
      label.htmlFor = `${id}_${name}`;
      label.textContent = this.editor.t(labelKey);
      const input = documentRef.createElement("input");
      input.id = label.htmlFor;
      input.className = className;
      input.type = "text";
      input.value = this[name];
      field.append(label, input);
      form.appendChild(field);
      return input;
    };
    const termInput = textField("term", "feather-find-term", "find.find");
    const replacementInput = textField(
      "replacement",
      "feather-replace-term",
      "find.replaceWith",
    );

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
    form.append(options, summary, actions);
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

    const searchOptions = () => ({
      matchCase: matchCase.input.checked,
      wholeWord: wholeWord.input.checked,
    });
    const update = () => {
      this.replacement = replacementInput.value;
      this.find(termInput.value, searchOptions());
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
      this.replaceAll(termInput.value, replacementInput.value, searchOptions()),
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
    dialog.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    termInput.select();
    this.editor.emit("finddialogopen", { dialog });
    return this.editor;
  }

  syncDialog(result) {
    if (!this.active) return;
    const { current, total } = result || this.result();
    const count = `${current} / ${total}`;
    if (this.active.count.textContent !== count) this.active.count.textContent = count;
    const blocked = this.editor.isMutationBlocked() || !total;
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
    this.clearModel();
    this.matches = [];
    this.searchedText = null;
    this.editor = null;
  }
}
