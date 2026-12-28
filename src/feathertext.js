/*
 * FeatherText - lightweight rich text editor
 * License: MIT
 */

import {
  copyConfig,
  createConfig,
  defaultConfig,
  PROJECT_URL,
  SUPPORT_URL,
  themes,
} from "./config.js";
import { clearRangeColor, styleRange } from "./inline-style.js";
import { highlightSourceText } from "./source-highlight.js";
import { textModel } from "./text-model.js";
import { editorIcons } from "./icons.js";
import { translate } from "./i18n.js";
import { buttons, CommandManager } from "./commands.js";
import { CommandCompatibilityAdapter } from "./command-adapter.js";
import { SelectionManager } from "./selection.js";
import { TransactionHistory } from "./history.js";
import { DialogManager } from "./dialogs.js";
import { buildSourceToolbar, buildToolbar, labelButton, setPressed, SOURCE_SETTINGS } from "./toolbar.js";
import { buildStatus } from "./status.js";
import { ThemeController } from "./theme.js";
import { FindReplaceManager } from "./find-replace.js";
import { AutosaveManager, isAutosaveEnabled } from "./autosave.js";
import {
  containsHTMLTag,
  decodeHTMLEntities,
  escapeHTML,
  htmlToText,
  isSafeUrl,
  normalizeSafeUrl,
  normalizeUserLink,
  replaceElementHTML,
  sanitizeUntrustedHTML,
  toSafeVideoEmbedUrl,
} from "./security.js";

const VOID_TAGS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);
const SOURCE_BRACKET_PAIRS = Object.freeze({ "(": ")", "[": "]", "{": "}" });
const STATEFUL_TOOLBAR_KEYS = new Set([
  "toolbar",
  "headings",
  "fonts",
  "fontSizes",
  "language",
]);
const READ_ONLY_COMMANDS = new Set(["copy", "find", "fullscreen", "source"]);
const DISCRETE_INPUTS = new Set(["insertFromPaste", "insertFromDrop", "deleteByCut"]);
const FORMAT_SHORTCUTS = new Map([
  ["b", "bold"], ["i", "italic"], ["u", "underline"],
  [",", "subscript"], [".", "superscript"],
]);
function toolbarControls(bar) {
  return [...bar.querySelectorAll("button:enabled, select:enabled")]
    .filter((control) => !control.hidden && control.style.display !== "none");
}
const pluginRegistry = new Map();

function valuesDiffer(left, right) {
  if (left === right) return false;
  if (!left || !right || typeof left !== "object" || typeof right !== "object")
    return true;
  // Compare callbacks and storage adapters by identity. Options may be cyclic.
  const keys = Object.keys(left);
  return keys.length !== Object.keys(right).length ||
    keys.some((key) => left[key] !== right[key]);
}

function clampInteger(value, minimum, maximum, fallback) {
  const number = Number.parseInt(value, 10);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, number));
}

function closestElement(node, selector, boundary) {
  let element = node?.nodeType === 1 ? node : node?.parentElement;
  while (element && element !== boundary) {
    if (element.matches?.(selector)) return element;
    element = element.parentElement;
  }
  return null;
}

export default class FeatherText {
  constructor(element, config = {}) {
    const documentRef = globalThis.document;
    this.element =
      typeof element === "string"
        ? documentRef?.querySelector(element)
        : element;
    if (!this.element) throw new Error("FeatherText: Element not found");
    if (!this.element.parentNode)
      throw new Error("FeatherText: Element must be attached to the document");

    this.document = this.element.ownerDocument;
    this.window = this.document.defaultView || globalThis.window;
    this.config = createConfig(config);
    if (!Object.hasOwn(config || {}, "disabled"))
      this.config.disabled = !!this.element.disabled;
    if (!Object.hasOwn(config || {}, "readOnly"))
      this.config.readOnly = !!this.element.readOnly;

    this.id = `feather_${Math.random().toString(36).slice(2, 10)}`;
    this.isFullscreen = false;
    this.isSource = false;
    this.sourceLanguage = "html";
    this.autosaveTimer = null;
    this._managedListeners = [];
    this._eventListeners = new Map();
    this._plugins = [];
    this._isFocusedWithin = false;
    this._countDebounceTimer = null;
    this._sourceRefreshHandle = null;
    this._sourceLineCount = 0;
    this._resetTimer = null;
    this._destroyed = false;
    this._lastNotifiedValue = null;
    this._originalDisplay = this.element.style.display;
    const initialValue = this.readOriginalValue();

    this.tooltipEl = null;
    this.tooltipAnchor = null;
    this.tooltipFrame = null;

    this._scheduleFrame =
      typeof this.window?.requestAnimationFrame === "function"
        ? this.window.requestAnimationFrame.bind(this.window)
        : (callback) => setTimeout(callback, 16);
    this._cancelFrame =
      typeof this.window?.cancelAnimationFrame === "function"
        ? this.window.cancelAnimationFrame.bind(this.window)
        : clearTimeout;

    this.buildEditor();
    this.themeController = new ThemeController(this.wrapper);
    this.themeController.set(this.config.theme);
    this.selectionManager = new SelectionManager(this.editor, this.source);
    this.commandAdapter = new CommandCompatibilityAdapter(
      this.document,
      (context, error) => this.reportError(context, error),
    );
    this.commandManager = new CommandManager(this, this.commandAdapter);
    this.dialogs = new DialogManager(this);
    this.findReplaceManager = new FindReplaceManager(this);
    this.autosaveManager = new AutosaveManager(this);
    this.autosaveManager.configure(
      this.config.autosave,
      this.config.autosaveInterval,
    );
    this.transactionHistory = new TransactionHistory({
      limit: this.config.historyLimit,
      delay: this.config.historyDebounceMs,
      snapshot: (label, html) => this.createHistorySnapshot(label, html),
      restore: (entry, action) => this.restoreHistorySnapshot(entry, action),
      onChange: (detail) => this.emit("transaction", detail),
    });

    this.setupEvents();
    this.setContent(initialValue, { history: false, notify: false });
    if (this.config.startInSource)
      this.setSourceMode(true, { focus: false, history: false });
    this.transactionHistory.reset("initial");
    this.applyInteractiveState();
    this.autosaveManager.start();
    this.installConfiguredPlugins();

    this.invokeCallback("onReady", this);
    this.emit("ready", {});
  }

  t(key, params = {}, fallback = key) {
    return translate(this.config?.language, key, params, fallback);
  }

  localizedConfigText(configKey, translationKey) {
    const configured = this.config?.[configKey];
    const englishDefault = defaultConfig[configKey];
    if (configured == null || configured === englishDefault)
      return this.t(translationKey, {}, englishDefault || "");
    return String(configured);
  }

  get history() {
    return this.transactionHistory
      ? this.transactionHistory.entries.map((entry) => entry.value)
      : [];
  }

  get historyIndex() {
    return this.transactionHistory?.index ?? -1;
  }

  readOriginalValue() {
    if ("value" in this.element) return String(this.element.value ?? "");
    return this.element.textContent || "";
  }

  writeOriginalValue(value) {
    if ("value" in this.element) this.element.value = value;
    else replaceElementHTML(this.element, value, { document: this.document });
  }

  resolveDimension(value, fallback) {
    if (value === null || value === undefined || value === "") return fallback;
    if (typeof value === "number") return `${value}px`;
    if (typeof value === "string")
      return /^\d+$/.test(value) ? `${value}px` : value;
    return fallback;
  }

  buildEditor() {
    this.wrapper = this.document.createElement("div");
    this.wrapper.className = "feather";
    this.wrapper.id = this.id;
    this.wrapper.lang = this.config.language;
    this.applyPresentationOptions();
    this.applyDimensions();

    this.toolbar = buildToolbar(this);
    this.wrapper.appendChild(this.toolbar);

    this.editor = this.document.createElement("div");
    this.editor.className = "feather-editor";
    this.editor.setAttribute(
      "placeholder",
      this.localizedConfigText("placeholder", "editor.placeholder"),
    );
    this.editor.setAttribute("role", "textbox");
    this.editor.setAttribute("aria-multiline", "true");
    this.editor.setAttribute(
      "aria-label",
      this.localizedConfigText("ariaLabel", "editor.ariaLabel"),
    );
    this.wrapper.appendChild(this.editor);

    this.sourceWrap = this.document.createElement("div");
    this.sourceWrap.className = "feather-source-wrap feather-hidden";
    this.sourceHeader = buildSourceToolbar(this);
    this.sourceWrap.appendChild(this.sourceHeader);

    this.sourcePane = this.document.createElement("div");
    this.sourcePane.className = "feather-source-pane";
    this.sourceGutter = this.document.createElement("div");
    this.sourceGutter.className = "feather-gutter";
    this.sourceGutter.setAttribute("aria-hidden", "true");
    this.codeOverlay = this.document.createElement("pre");
    this.codeOverlay.className = "feather-code";
    this.codeOverlay.setAttribute("aria-hidden", "true");
    this.source = this.document.createElement("textarea");
    this.source.className = "feather-source";
    this.source.rows = clampInteger(this.config.sourceRows, 1, 1000, 10);
    this.source.setAttribute(
      "aria-label",
      this.localizedConfigText("sourceAriaLabel", "editor.sourceAriaLabel"),
    );
    const description = this.element.getAttribute("aria-describedby");
    if (description) {
      this.editor.setAttribute("aria-describedby", description);
      this.source.setAttribute("aria-describedby", description);
    }
    this.source.spellcheck = false;
    this.source.setAttribute("autocapitalize", "off");
    this.sourcePane.append(this.sourceGutter, this.codeOverlay, this.source);
    this.sourceWrap.appendChild(this.sourcePane);
    this.wrapper.appendChild(this.sourceWrap);

    this.rebuildStatus();
    this.element.style.display = "none";
    this.element.parentNode.insertBefore(this.wrapper, this.element);
    this.applySourcePreferences();
  }

  applyDimensions() {
    if (!this.wrapper) return;
    this.wrapper.style.setProperty(
      "--feather-min-height",
      this.resolveDimension(this.config.minHeight, "220px"),
    );
    this.wrapper.style.setProperty(
      "--feather-max-height",
      this.resolveDimension(this.config.maxHeight, "600px"),
    );
    this.wrapper.classList.toggle(
      "feather-fixed-height",
      this.config.height !== "auto",
    );
    this.wrapper.classList.toggle(
      "feather-scrollable",
      !!this.config.maxHeight,
    );
    if (this.config.height !== "auto")
      this.wrapper.style.setProperty(
        "--feather-height",
        this.resolveDimension(this.config.height, "auto"),
      );
    else this.wrapper.style.removeProperty("--feather-height");
  }

  rebuildToolbar() {
    this.hideTooltip();
    const replacement = buildToolbar(this);
    this.toolbar.replaceWith(replacement);
    this.toolbar = replacement;
    this.applyInteractiveState();
  }

  rebuildStatus() {
    if (this.statusBar) this.statusBar.remove();
    this.statusBar = null;
    this.wordCountEl = null;
    this.charCountEl = null;
    this.saveStateEl = null;
    this.statusBar = buildStatus(this);
    this.wrapper.appendChild(this.statusBar);
    if (this.autosaveManager) this.updateCounts();
    this.autosaveManager?.refreshStatus();
  }

  exec(name, definition = buttons[name]) {
    const result = this.commandManager.run(name, definition);
    this.updateToolbarState();
    if (
      !this.dialogs?.active &&
      !this.findReplaceManager?.active &&
      !["undo", "redo", "source", "fullscreen", "copy", "paste"].includes(name)
    )
      this.activeSurface().focus();
    return result;
  }

  execCommand(command, value = null) {
    return this.commandManager.execute(command, value, {
      label: `command:${command}`,
    });
  }

  setupEvents() {
    const listen = (target, type, handler, capture = false) => {
      target.addEventListener(type, handler, capture);
      this._managedListeners.push(() => target.removeEventListener(type, handler, capture));
    };
    listen(this.wrapper, "focusin", (event) => {
      this._isFocusedWithin = true;
      this.handleTooltipFocus(event.target, true, event.relatedTarget);
    });
    listen(this.wrapper, "focusout", (event) => {
      this._isFocusedWithin = this.wrapper.contains(event.relatedTarget);
      this.handleTooltipFocus(event.target, false, event.relatedTarget);
    });
    listen(this.wrapper, "keydown", (event) => {
      this.handleToolbarKeydown(event);
      if (event.key === "Escape" && !event.defaultPrevented && !event.isComposing && this.isFullscreen) {
        event.preventDefault();
        this.toggleFullscreen();
        this.focus();
      }
    });
    listen(this.wrapper, "mouseover", (event) =>
      this.handleTooltipPointer(event, true),
    );
    listen(this.wrapper, "mouseout", (event) =>
      this.handleTooltipPointer(event, false),
    );
    const hide = () => this.hideTooltip();
    listen(this.wrapper, "scroll", hide, true);
    listen(this.window, "scroll", hide);
    listen(this.window, "resize", hide);
    listen(this.wrapper, "mouseleave", hide);

    for (const [surface, mode] of [[this.editor, "editor"], [this.source, "source"]]) {
      surface.setAttribute("aria-keyshortcuts", "Alt+F10");
      listen(surface, "beforeinput", (event) =>
        this.handleBeforeInput(event),
      );
      listen(surface, "input", (event) =>
        this.handleSurfaceInput(mode === "editor" ? "typing" : "source-typing", event.inputType),
      );
      listen(surface, "focus", () => {
        this._isFocusedWithin = true;
        this.invokeCallback("onFocus", this);
        this.emit("focus", { mode });
      });
      listen(surface, "blur", () => {
        this.transactionHistory.flush();
        this.flushCountsUpdate();
        this.dispatchOriginalChange();
        this.invokeCallback("onBlur", this);
        this.emit("blur", { mode });
      });
    }
    listen(this.editor, "paste", (event) =>
      this.handlePaste(event),
    );
    listen(this.editor, "dragover", (event) =>
      this.handleImageDragOver(event),
    );
    listen(this.editor, "drop", (event) =>
      this.handleImageDrop(event),
    );
    listen(this.editor, "keydown", (event) =>
      this.handleEditorKeydown(event),
    );

    listen(this.document, "selectionchange", () => {
      if (this.isSource || !this._isFocusedWithin || !this.toggleControls.length) return;
      const selection = this.window?.getSelection?.();
      if (this.selectionManager.contains(selection?.anchorNode))
        this.updateToolbarState();
    });

    listen(this.source, "scroll", () =>
      this.syncSourceScroll(),
    );
    listen(this.source, "keydown", (event) =>
      this.handleSourceKeydown(event),
    );

    listen(this.sourceHeader, "click", (event) => {
      const control = event.target.closest?.("button[data-setting]");
      if (!control) return;
      event.preventDefault();
      this.toggleSourceSetting(control.dataset.setting);
    });
    listen(this.sourceLanguageSelect, "change", () => {
      this.sourceLanguage = this.sourceLanguageSelect.value;
      this.highlightSource();
    });

    const form =
      "form" in this.element
        ? this.element.form
        : this.element.closest?.("form");
    if (form) {
      this.form = form;
      const pendingResets = [];
      listen(form, "reset", (event) => {
        if (event.target !== form) return;
        pendingResets.push(event);
        if (this._resetTimer) return;
        this._resetTimer = setTimeout(() => {
          this._resetTimer = null;
          const didReset = pendingResets.some((reset) => !reset.defaultPrevented);
          pendingResets.length = 0;
          if (!didReset) return;
          const resetValue = this.readOriginalValue();
          this.setContent(resetValue, { history: false, notify: false });
          const html = this.getHTML();
          this.transactionHistory.reset("form-reset");
          this.autosaveManager?.schedule();
          this.emit("reset", { html });
        }, 0);
      });
    }
  }

  handleBeforeInput(event) {
    if (this.isMutationBlocked()) {
      event.preventDefault();
      return;
    }
    if (DISCRETE_INPUTS.has(event.inputType)) this.flushHistory();
    if (event.inputType === "historyUndo" || event.inputType === "historyRedo") {
      if (!event.cancelable) return;
      event.preventDefault();
      if (event.inputType === "historyUndo") this.undo();
      else this.redo();
      return;
    }
    if (
      this.isSource ||
      this.config.maxLength === null ||
      this.config.maxLength === undefined ||
      this.config.maxLength === ""
    )
      return;
    const maximum = Number(this.config.maxLength);
    if (
      !Number.isFinite(maximum) ||
      maximum < 0 ||
      !event.data ||
      event.inputType?.startsWith("delete")
    )
      return;
    const selectedLength = this.getSelectedText().length;
    if (this.getText().length - selectedLength + event.data.length > maximum)
      event.preventDefault();
  }

  handleSurfaceInput(label, inputType) {
    // Native commands can synchronously fire input before their final DOM edits.
    if (this.isMutationBlocked() || this.commandManager.executing) return;
    const typing = !DISCRETE_INPUTS.has(inputType);
    this.commitMutation(typing ? label : inputType, { nativeInput: true, typing });
  }

  handleSharedShortcut(event) {
    if (event.defaultPrevented || event.isComposing || this.config.disabled)
      return true;
    const mod = event.ctrlKey || event.metaKey;
    if (event.altKey) {
      if (!mod && !event.shiftKey && event.key === "F10") {
        const first = (this.isSource && toolbarControls(this.sourceHeader)[0])
          || toolbarControls(this.toolbar)[0];
        if (first) {
          event.preventDefault();
          if (!this.isSource) this.saveSelection();
          first.focus();
        }
      }
      return true;
    }
    if (!mod) return false;
    const key = event.key.toLowerCase();
    if (key === "z" || (!event.shiftKey && (key === "f" || key === "y"))) {
      event.preventDefault();
      if (key === "f") this.openFindReplace();
      else if (key === "y" || event.shiftKey) this.redo();
      else this.undo();
      return true;
    }
    return false;
  }

  handleEditorKeydown(event) {
    if (!this.handleSharedShortcut(event) && !this.isMutationBlocked()) {
      if (event.key === "Tab") this.handleTableTab(event);
      else if (event.ctrlKey || event.metaKey) {
        const key = event.key.toLowerCase();
        // Shifted number keys can produce different symbols on each layout.
        const command = event.shiftKey
          ? { Digit7: "insertOrderedList", Digit8: "insertUnorderedList" }[event.code]
          : FORMAT_SHORTCUTS.get(key);
        if (command) {
          event.preventDefault();
          this.commandManager.execute(command, null, { label: `shortcut:${command}` });
          this.updateToolbarState();
        } else if (!event.shiftKey && key === "k") {
          event.preventDefault();
          this.insertLink();
        }
      }
    }
    this.invokeCallback("onKeydown", event, this);
  }

  linkPastedURL(text) {
    if (!this.config.linkOnPaste || this.isSource || this.config.pasteMode === "text")
      return false;
    const url = text.trim();
    return /^https?:\/\/(?!\/)[^\s\\]+$/i.test(url) &&
      !!this.getSelectedText().trim() && !!this.insertLink(url);
  }

  handlePaste(event) {
    if (this.isMutationBlocked()) {
      event.preventDefault();
      return true;
    }
    const clipboard = event.clipboardData || this.window?.clipboardData;
    const payload = {
      text: clipboard?.getData?.("text/plain") || "",
      html: clipboard?.getData?.("text/html") || "",
      files: clipboard?.files ? [...clipboard.files] : [],
    };

    if (payload.files.length && typeof this.config.imageUpload === "function") {
      const image = payload.files.find((file) =>
        String(file.type || "").startsWith("image/"),
      );
      if (image) {
        event.preventDefault();
        this.saveSelection();
        void this.uploadImage(image).catch((error) =>
          this.reportError("imageUpload:paste", error),
        );
        this.invokePasteCallback(event, payload);
        return true;
      }
    }

    let content = null;
    if (typeof this.config.pasteFilter === "function") {
      try {
        content = this.config.pasteFilter(payload, event, this);
      } catch (error) {
        this.reportError("pasteFilter", error);
      }
    }
    if (content === false) {
      event.preventDefault();
      this.invokePasteCallback(event, payload);
      return true;
    }
    if (typeof content === "string") content = { type: "text", content };
    if (!content) {
      if (!payload.files.length && this.linkPastedURL(payload.text)) {
        event.preventDefault();
        this.invokePasteCallback(event, payload);
        return true;
      }
      const mode =
        this.config.pasteMode === "auto"
          ? this.config.sanitizePaste
            ? "text"
            : "html"
          : this.config.pasteMode;
      content =
        mode === "html"
          ? {
              type: payload.html ? "html" : "text",
              content: payload.html || payload.text,
            }
          : { type: "text", content: payload.text };
    }
    if (!content?.content) {
      this.invokePasteCallback(event, payload);
      return false;
    }

    event.preventDefault();
    if (content.type === "html") {
      const safe = sanitizeUntrustedHTML(content.content, {
        document: this.document,
      });
      this.commandManager.execute("insertHTML", safe, { label: "paste:html" });
    } else {
      this.commandManager.execute("insertText", String(content.content), {
        label: "paste:text",
      });
    }
    this.invokePasteCallback(event, payload);
    return true;
  }

  handleImageDragOver(event) {
    if (this.isMutationBlocked() || typeof this.config.imageUpload !== "function")
      return;
    const transfer = event.dataTransfer;
    const items = [...(transfer?.items || [])].filter(
      (item) => item.kind === "file",
    );
    const files = [...(transfer?.files || [])];
    if (
      (items.length &&
        !items.some((item) => String(item.type).startsWith("image/"))) ||
      (files.length &&
        !files.some((file) => String(file.type).startsWith("image/")))
    )
      return;
    if (
      items.length ||
      files.length ||
      [...(transfer?.types || [])].includes("Files")
    ) {
      event.preventDefault();
      transfer.dropEffect = "copy";
    }
  }

  handleImageDrop(event) {
    if (this.isMutationBlocked() || typeof this.config.imageUpload !== "function")
      return;
    const image = [...(event.dataTransfer?.files || [])].find((file) =>
      String(file.type || "").startsWith("image/"),
    );
    if (!image) return;

    event.preventDefault();
    const selection = this.window.getSelection?.();
    const previous =
      selection?.rangeCount &&
      this.selectionManager.contains(
        selection.getRangeAt(0).commonAncestorContainer,
      )
        ? selection.getRangeAt(0).cloneRange()
        : null;
    this.editor.focus();
    const position = this.document.caretPositionFromPoint?.(
      event.clientX,
      event.clientY,
    );
    let range = null;
    if (position && this.selectionManager.contains(position.offsetNode)) {
      range = this.document.createRange();
      range.setStart(position.offsetNode, position.offset);
    } else {
      range = this.document.caretRangeFromPoint?.(event.clientX, event.clientY);
    }
    const target =
      range && this.selectionManager.contains(range.startContainer)
        ? range
        : previous?.startContainer?.isConnected
          ? previous
          : this.document.createRange();
    if (target !== range && target !== previous) {
      target.selectNodeContents(this.editor);
      target.collapse(false);
    } else target.collapse(true);
    selection?.removeAllRanges();
    selection?.addRange(target);
    void this.uploadImage(image).catch((error) =>
      this.reportError("imageUpload:drop", error),
    );
  }

  invokePasteCallback(event, payload) {
    this.invokeCallback("onPaste", event, payload, this);
    this.emit("paste", { event, payload });
  }

  syncOriginal(value = this.getHTML(), { nativeInput = false } = {}) {
    this._syncedValue = value;
    this.writeOriginalValue(value);
    if (nativeInput) {
      const EventConstructor = this.window?.Event || globalThis.Event;
      if (EventConstructor)
        this.element.dispatchEvent(
          new EventConstructor("input", { bubbles: true }),
        );
    }
  }

  dispatchOriginalChange() {
    const EventConstructor = this.window?.Event || globalThis.Event;
    if (EventConstructor)
      this.element.dispatchEvent(
        new EventConstructor("change", { bubbles: true }),
      );
  }

  notifyChange(label, html, force = false) {
    if (this._destroyed || html !== this._syncedValue) return;
    if (!force && html === this._lastNotifiedValue) return;
    this._lastNotifiedValue = html;
    this.invokeCallback("onChange", html, this);
    this.emit("change", { html, label });
    this.autosaveManager?.schedule();
  }

  commitMutation(
    label = "change",
    { nativeInput = false, notify = true, typing = false } = {},
  ) {
    const html = this.getHTML();
    this.syncOriginal(html, { nativeInput });
    // An input listener may have replaced the content or destroyed the editor.
    if (this._destroyed || this._syncedValue !== html) return this;
    if (this.isSource) this.scheduleSourceRefresh();
    this.scheduleCountsUpdate();
    if (typing) this.transactionHistory.schedule(label, html);
    else this.transactionHistory.commit(label, html);
    if (notify) this.notifyChange(label, html);
    return this;
  }

  createHistorySnapshot(label, value = this.getHTML()) {
    return {
      value,
      mode: this.isSource ? "source" : "editor",
      selection: this.selectionManager.capture(this.isSource),
      label,
      timestamp: Date.now(),
    };
  }

  restoreHistorySnapshot(entry, action) {
    this.editor.innerHTML = entry.value;
    this.source.value = entry.value;
    this.syncOriginal(entry.value);
    this.flushCountsUpdate();
    this.scheduleSourceRefresh();
    const surface = this.activeSurface();
    if (this.wrapper.contains(this.document.activeElement)) surface.focus();
    this.selectionManager.restore(entry.selection, this.isSource);
    this.notifyChange(action, entry.value, true);
  }

  pushHistory(label = "change") {
    this.transactionHistory.commit(label);
    return this;
  }

  updateHistory(label = "change") {
    return this.pushHistory(label);
  }

  undo() {
    if (!this.isMutationBlocked()) this.transactionHistory.undo();
    return this;
  }

  redo() {
    if (!this.isMutationBlocked()) this.transactionHistory.redo();
    return this;
  }

  flushHistory() {
    this.transactionHistory.flush();
    return this;
  }

  captureInsertionPoint() {
    const sourceMode = this.isSource;
    const selection = this.window.getSelection?.();
    const sourceSelection = sourceMode ? this.selectionManager.capture(true) : null;
    const savedRange = !sourceMode && this.selectionManager.range(selection)?.cloneRange();
    return () => {
      if (this._destroyed || this.isMutationBlocked() || this.isSource !== sourceMode)
        return false;
      if (sourceMode) return this.selectionManager.restore(sourceSelection, true);
      if (selection) {
        let range = savedRange;
        if (!range || !this.selectionManager.contains(range.commonAncestorContainer)) {
          range = this.document.createRange();
          range.selectNodeContents(this.editor);
          range.collapse(false);
        }
        selection.removeAllRanges();
        selection.addRange(range);
      }
      return true;
    };
  }

  insertLink(url, text) {
    if (this.isMutationBlocked()) return false;
    if (typeof url === "string") return this.applyLink(url, text);

    const restorePoint = this.captureInsertionPoint();
    const anchor = this.isSource ? null : this.selectedAnchor();
    const selectedText = this.getSelectedText();
    const current = anchor?.getAttribute("href") || "";
    const prefill =
      current ||
      (/^[\w.-]+\.[a-z]{2,}(?:\/\S*)?$/i.test(selectedText.trim())
        ? `https://${selectedText.trim()}`
        : "https://");
    return this.dialogs.open({
      title: anchor ? this.t("link.editTitle") : this.t("link.insertTitle"),
      confirmLabel: anchor ? this.t("common.update") : this.t("common.insert"),
      mutating: true,
      initialField: "url",
      fields: [
        {
          name: "url",
          label: this.t("link.url"),
          type: "url",
          value: prefill,
          required: !anchor,
          autocomplete: "url",
        },
        ...(!selectedText && !anchor
          ? [{ name: "text", label: this.t("link.text"), value: "" }]
          : []),
      ],
      onConfirm: ({ url: enteredUrl, text: enteredText }) => {
        if (!restorePoint()) return false;
        if (anchor && !String(enteredUrl).trim()) {
          if (!this.editor.contains(anchor)) return false;
          anchor.replaceWith(...anchor.childNodes);
          this.commitMutation("link:remove", { nativeInput: true });
          return true;
        }
        if (!this.applyLink(enteredUrl, enteredText, anchor))
          throw new Error(
            this.t("link.safeError"),
          );
        return true;
      },
    });
  }

  selectedAnchor() {
    const range = this.selectionManager.range();
    if (!range) return null;
    const node = range.commonAncestorContainer;
    if (
      range.startContainer === range.endContainer &&
      range.endOffset === range.startOffset + 1
    ) {
      const child = node.childNodes[range.startOffset];
      if (child?.nodeName === "A") return child;
    }
    return closestElement(node, "a", this.editor);
  }

  _replaceSourceRange(value, start = this.source.selectionStart, end = this.source.selectionEnd, mode = "end") {
    // Programmatic textarea replacements do not fire beforeinput.
    this.flushHistory();
    this.source.setRangeText(value, start, end, mode);
  }

  applySourceMutation(label) {
    replaceElementHTML(
      this.editor,
      this.source.value,
      { document: this.document },
    );
    if (this.isSource) this.sourceMutated(label);
    else {
      this.source.value = this.editor.innerHTML;
      this.commitMutation(label, { nativeInput: true });
    }
  }

  insertMarkup(markup, label) {
    if (this.isSource) {
      this._replaceSourceRange(markup);
      this.applySourceMutation(label);
      return true;
    }
    const restore = this.captureInsertionPoint();
    this.focus();
    if (!restore()) return false;
    return this.commandManager.execute("insertHTML", markup, { label });
  }

  applyLink(value, text, existingAnchor = null) {
    const safe = normalizeUserLink(value);
    if (!safe) return false;
    if (this.isSource) {
      const label = String(this.getSelectedText() || text || safe);
      this.insertMarkup(
        `<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)}</a>`,
        "link:insert-source",
      );
      return this;
    }
    if (existingAnchor || this.getSelectedText()) {
      existingAnchor ||= this.selectedAnchor();
      if (existingAnchor && !this.editor.contains(existingAnchor)) return false;
      this.pushHistory("link:before");
      let anchors = [existingAnchor];
      if (!existingAnchor) {
        // A temporary href prevents browsers from merging adjacent equal links.
        // Commit once, after securing every link created across block boundaries.
        const marker = `#${this.id}-${Math.random().toString(36).slice(2)}`;
        this.commandManager.execute("createLink", marker, { record: false });
        anchors = this.editor.querySelectorAll(`a[href="${marker}"]`);
        if (!anchors.length) return false;
      }
      for (const anchor of anchors) {
        anchor.setAttribute("href", safe);
        anchor.target = "_blank";
        anchor.rel = "noopener noreferrer";
      }
      this.commitMutation(existingAnchor ? "link:update" : "link:secure", {
        nativeInput: true,
      });
    } else {
      const label = String(text || safe);
      const markup = `<a href="${escapeHTML(safe)}" target="_blank" rel="noopener noreferrer">${escapeHTML(label)}</a>`;
      this.insertMarkup(markup, "link:insert");
    }
    return this;
  }

  insertImage(url, alt = "") {
    if (this.isMutationBlocked()) return false;
    if (typeof url === "string") return this.applyImage(url, alt);
    const restorePoint = this.captureInsertionPoint();
    const fields = [
      {
        name: "url",
        label: this.t("image.url"),
        type: "url",
        value: "https://",
        required: typeof this.config.imageUpload !== "function",
        autocomplete: "url",
      },
      { name: "alt", label: this.t("image.alt"), value: "" },
    ];
    if (typeof this.config.imageUpload === "function")
      fields.push({
        name: "file",
        label: this.t("image.upload"),
        type: "file",
        accept: "image/*",
        description: this.t("image.uploadDescription"),
      });
    return this.dialogs.open({
      title: this.t("image.insertTitle"),
      mutating: true,
      fields,
      initialField: "url",
      errorField: ({ file }) => file ? "file" : "url",
      onConfirm: (values, { signal }) => {
        if (values.file) {
          return this.uploadImage(values.file, values.alt, { signal, restorePoint })
            .then(Boolean);
        }
        if (!restorePoint()) return false;
        if (!this.applyImage(values.url, values.alt))
          throw new Error(this.t("image.safeError"));
        return true;
      },
    });
  }

  applyImage(value, alt = "") {
    const safe = normalizeSafeUrl(value, { kind: "image" });
    if (!safe) return false;
    const markup = `<img src="${escapeHTML(safe)}" alt="${escapeHTML(alt)}">`;
    return this.insertMarkup(markup, "image:insert") ? this : false;
  }

  async uploadImage(file, alt = "", { signal, restorePoint } = {}) {
    if (this._destroyed || this.isMutationBlocked() || signal?.aborted) return false;
    if (typeof this.config.imageUpload !== "function")
      throw new Error(this.t("image.uploadMissing"));
    const restore = restorePoint || this.captureInsertionPoint();
    const pending = (this._pendingImageUploads ??= new Set());
    const upload = {};
    pending.add(upload);
    this.wrapper.classList.add("feather-loading");
    const stopLoading = () => {
      pending.delete(upload);
      if (!pending.size) this.wrapper.classList.remove("feather-loading");
    };
    signal?.addEventListener("abort", stopLoading, { once: true });
    try {
      const result = await this.config.imageUpload(file, this);
      if (signal?.aborted || !restore()) return false;
      const url = typeof result === "string" ? result : result?.url;
      const resolvedAlt =
        typeof result === "object" && result?.alt != null ? result.alt : alt;
      if (!this.applyImage(url, resolvedAlt))
        throw new Error(
          this.t("image.uploadUnsafe"),
        );
      this.emit("imageupload", { file, url, alt: resolvedAlt });
      return this;
    } finally {
      signal?.removeEventListener("abort", stopLoading);
      stopLoading();
    }
  }

  insertVideo(url) {
    if (this.isMutationBlocked()) return false;
    if (typeof url === "string") return this.applyVideo(url);
    const restorePoint = this.captureInsertionPoint();
    return this.dialogs.open({
      title: this.t("video.insertTitle"),
      mutating: true,
      initialField: "url",
      fields: [
        {
          name: "url",
          label: this.t("video.url"),
          type: "url",
          value: "",
          required: true,
          autocomplete: "url",
        },
      ],
      onConfirm: ({ url: enteredUrl }) => {
        if (!restorePoint()) return false;
        if (!this.applyVideo(enteredUrl))
          throw new Error(this.t("video.safeError"));
        return true;
      },
    });
  }

  applyVideo(value) {
    const embedUrl = toSafeVideoEmbedUrl(value);
    if (!embedUrl) return false;
    const title = escapeHTML(this.t("video.embedTitle"));
    const iframe = `<iframe src="${escapeHTML(embedUrl)}" width="560" height="315" title="${title}" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>`;
    return this.insertMarkup(iframe, "video:insert") ? this : false;
  }

  insertTable(rows, columns, options = {}) {
    if (this.isMutationBlocked()) return false;
    if (rows != null || columns != null)
      return this.applyTable(rows, columns, options);
    const restorePoint = this.captureInsertionPoint();
    const dimension = (name, max) => ({
      name,
      label: this.t(`table.${name}`),
      type: "number",
      value: Math.min(3, max),
      min: 1,
      max,
      step: 1,
      required: true,
    });
    return this.dialogs.open({
      title: this.t("table.insertTitle"),
      mutating: true,
      initialField: "rows",
      fields: [
        dimension("rows", this.config.tableMaxRows),
        dimension("columns", this.config.tableMaxColumns),
        { name: "caption", label: this.t("table.caption") },
        {
          name: "headerRow",
          label: this.t("table.headerRow"),
          type: "checkbox",
        },
        {
          name: "headerColumn",
          label: this.t("table.headerColumn"),
          type: "checkbox",
        },
      ],
      onConfirm: (values) => {
        if (!restorePoint()) return false;
        if (!this.applyTable(values.rows, values.columns, values))
          throw new Error(
            this.t("table.dimensionError", {
              rows: this.config.tableMaxRows,
              columns: this.config.tableMaxColumns,
            }),
          );
        return true;
      },
    });
  }

  applyTable(rows, columns, { caption, headerRow, headerColumn } = {}) {
    const rowCount = Number(rows);
    const columnCount = Number(columns);
    if (
      !Number.isInteger(rowCount) ||
      !Number.isInteger(columnCount) ||
      rowCount < 1 ||
      columnCount < 1 ||
      rowCount > this.config.tableMaxRows ||
      columnCount > this.config.tableMaxColumns
    )
      return false;
    const title = escapeHTML(caption).trim();
    let table = "<table>";
    if (title) table += `<caption>${title}</caption>`;
    if (headerRow) {
      const headings = '<th scope="col"><br></th>'.repeat(columnCount);
      table += `<thead><tr>${headings}</tr></thead>`;
    }
    const label = headerColumn ? '<th scope="row"><br></th>' : "";
    const data = "<td><br></td>".repeat(columnCount - (headerColumn ? 1 : 0));
    const body = `<tr>${label}${data}</tr>`.repeat(rowCount - (headerRow ? 1 : 0));
    table += `<tbody>${body}</tbody></table><p><br></p>`;
    return this.insertMarkup(table, "table:insert") ? this : false;
  }

  selectedTableCell() {
    if (this.isSource || this.isMutationBlocked()) return null;
    const selection = this.window.getSelection?.();
    if (!this.selectionManager.contains(selection?.anchorNode)) return null;
    const cell = closestElement(selection.anchorNode, "td, th, table", this.editor);
    return cell?.cellIndex >= 0 && cell.contains(selection.focusNode) ? cell : null;
  }

  handleTableTab(event) {
    if (
      event.key !== "Tab" ||
      event.cancelable === false ||
      event.defaultPrevented ||
      event.isComposing ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey
    )
      return false;
    const cell = this.selectedTableCell();
    const table = cell?.closest("table");
    if (!table) return false;

    // Native row and cell collections exclude any nested tables.
    const row = cell.parentElement;
    const step = event.shiftKey ? -1 : 1;
    let next = row.cells[cell.cellIndex + step];
    for (let i = row.rowIndex + step; !next && table.rows[i]; i += step) {
      const { cells } = table.rows[i];
      next = cells[event.shiftKey ? cells.length - 1 : 0];
    }
    if (next) {
      if (!this.placeCaretIn(next)) return false;
    } else if (event.shiftKey || !this.addTableRow("after", true)) return false;
    event.preventDefault();
    return true;
  }

  placeCaretIn(element) {
    if (!element?.isConnected) return false;
    const selection = this.window.getSelection?.();
    if (!selection) return false;
    const range = this.document.createRange();
    range.selectNodeContents(element);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
    element.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    return true;
  }

  emptyTableCell(reference) {
    const cell = this.document.createElement(reference?.localName || "td");
    if (reference?.scope) cell.scope = reference.scope;
    cell.appendChild(this.document.createElement("br"));
    return cell;
  }

  canGrowTable(table, row, position) {
    if (!table || table.rows.length + (row ? 1 : 0) > this.config.tableMaxRows)
      return false;
    // Count occupied columns in each row, including cells spanning from above.
    const rows = [...table.rows];
    const inserted = row ? row.rowIndex + (position === "before" ? 0 : 1) : -1;
    if (row) rows.splice(inserted, 0, row);
    const widths = Array(rows.length).fill(row ? 0 : 1);
    for (const [index, current] of rows.entries()) {
      for (const cell of current.cells) {
        const span = index === inserted ? 1 : cell.rowSpan || rows.length;
        for (let i = index; i < index + span; i += 1) {
          if (rows[i]?.parentElement !== current.parentElement) break;
          widths[i] += cell.colSpan;
          if (widths[i] > this.config.tableMaxColumns) return false;
        }
      }
    }
    return true;
  }

  addTableRow(position = "after", moveCaret = false) {
    const row = this.selectedTableCell()?.closest("tr");
    const table = row?.closest("table");
    if (!this.canGrowTable(table, row, position)) return false;
    this.pushHistory("typing");
    // Inserting after the last column header starts a new body row.
    const startBody =
      position !== "before" && row.parentElement === table.tHead &&
      row.sectionRowIndex === table.tHead.rows.length - 1;
    const body = startBody ? table.tBodies[0] || table.createTBody() : null;
    const template = body ? [...body.rows].find((item) => item.cells.length) : row;
    const clone = template?.cloneNode(false) || this.document.createElement("tr");
    clone.removeAttribute("id");
    for (const cell of (template || row).cells) {
      const next = this.emptyTableCell(template ? cell : null);
      if (cell.colSpan > 1) next.colSpan = cell.colSpan;
      clone.appendChild(next);
    }
    if (body) body.prepend(clone);
    else if (position === "before") row.before(clone);
    else row.after(clone);
    if (moveCaret) this.placeCaretIn(clone.cells[0]);
    return this.commitMutation("table:add-row", { nativeInput: true });
  }

  deleteTableRow() {
    const row = this.selectedTableCell()?.closest("tr");
    const table = row?.closest("table");
    if (!row || !table) return false;
    this.pushHistory("typing");
    const survivingRow = table.rows[row.rowIndex + 1] || table.rows[row.rowIndex - 1];
    if (table.rows.length <= 1) table.remove();
    else {
      row.remove();
      this.placeCaretIn(survivingRow?.cells?.[0]);
    }
    return this.commitMutation("table:delete-row", { nativeInput: true });
  }

  addTableColumn(position = "after") {
    const selected = this.selectedTableCell();
    const table = selected?.closest("table");
    if (!this.canGrowTable(table)) return false;
    this.pushHistory("typing");
    const selectedIndex = selected.cellIndex;
    for (const row of table.rows) {
      const reference =
        row.cells[Math.min(selectedIndex, row.cells.length - 1)];
      const cell = this.emptyTableCell(reference?.scope === "row" ? null : reference);
      if (!reference) row.appendChild(cell);
      else if (position === "before") reference.before(cell);
      else reference.after(cell);
    }
    return this.commitMutation("table:add-column", { nativeInput: true });
  }

  deleteTableColumn() {
    const selected = this.selectedTableCell();
    const table = selected?.closest("table");
    if (!selected || !table) return false;
    this.pushHistory("typing");
    const index = selected.cellIndex;
    const survivingCell =
      selected.nextElementSibling || selected.previousElementSibling;
    for (const row of table.rows) row.cells[index]?.remove();
    if (![...table.rows].some((row) => row.cells.length)) table.remove();
    else this.placeCaretIn(survivingCell);
    return this.commitMutation("table:delete-column", { nativeInput: true });
  }

  deleteTable() {
    const table = this.selectedTableCell()?.closest("table");
    if (!table) return false;
    this.pushHistory("typing");
    table.remove();
    return this.commitMutation("table:delete", { nativeInput: true });
  }

  insertCode() {
    if (this.isMutationBlocked()) return false;
    if (this.isSource) {
      const selected = this.getSelectedText();
      this.insertMarkup(
        `<code>${escapeHTML(selected || "code")}</code>`,
        "code:insert-source",
      );
      return this;
    }
    const selection = this.window.getSelection?.();
    if (!selection?.rangeCount) return false;
    const range = selection.getRangeAt(0);
    if (!this.selectionManager.contains(range.commonAncestorContainer))
      return false;
    const code = this.document.createElement("code");
    code.textContent = selection.toString() || "code";
    range.deleteContents();
    range.insertNode(code);
    const nextRange = this.document.createRange();
    nextRange.selectNodeContents(code);
    selection.removeAllRanges();
    selection.addRange(nextRange);
    this.commitMutation("code:insert", { nativeInput: true });
    return this;
  }

  toggleFullscreen() {
    this.isFullscreen = !this.isFullscreen;
    this.wrapper.classList.toggle("feather-fullscreen", this.isFullscreen);
    this.updateToolbarState();
    this.emit("fullscreen", { active: this.isFullscreen });
    return this;
  }

  toggleSource() {
    return this.setSourceMode(!this.isSource);
  }

  setSourceMode(enabled, options = {}) {
    const next = !!enabled;
    if (next === this.isSource) return this;
    if (this.dialogs?.active?.mutating) this.dialogs.close(false);
    this.transactionHistory?.flush();
    if (next) {
      this.source.value = this.editor.innerHTML;
      this.editor.classList.add("feather-hidden");
      this.sourceWrap.classList.remove("feather-hidden");
      this.isSource = true;
      this.applySourcePreferences();
      this.renderGutter();
      this.highlightSource();
    } else {
      const source = this.source.value;
      const changed = source !== this.editor.innerHTML;
      const applied = changed ? replaceElementHTML(this.editor, source) : source;
      if (applied !== source) this.source.value = applied;
      this.sourceWrap.classList.add("feather-hidden");
      this.editor.classList.remove("feather-hidden");
      this.isSource = false;
      this.syncOriginal(applied);
      if (changed || this._countDebounceTimer) this.flushCountsUpdate();
      if (options.history !== false)
        this.transactionHistory?.commit("source:apply", applied);
    }
    this.applyInteractiveState();
    this.autosaveManager?.schedule();
    if (
      !this.findReplaceManager?.refreshDialog() &&
      options.focus !== false &&
      !this.config.disabled
    )
      this.activeSurface().focus();
    this.emit("sourcechange", { active: this.isSource });
    return this;
  }

  renderSourceToHTML(sourceText) {
    if (typeof sourceText !== "string") return "";
    if (!sourceText.includes("&") || containsHTMLTag(sourceText)) return sourceText;
    const decoded = decodeHTMLEntities(sourceText);
    return containsHTMLTag(decoded) ? decoded : sourceText;
  }

  handleSourceKeydown(event) {
    if (this.handleSharedShortcut(event)) return;
    if (event.key === "Escape" && !this.isFullscreen && !this.config.disabled) {
      event.preventDefault();
      if (this.sourceLanguageSelect.disabled) toolbarControls(this.toolbar)[0]?.focus();
      else this.sourceLanguageSelect.focus();
      return;
    }
    if (this.isMutationBlocked()) return;
    if (event.ctrlKey && event.key.toLowerCase() === "m") {
      event.preventDefault();
      this.selectBracketPair();
      return;
    }
    if (event.metaKey || event.ctrlKey) return;
    if (event.key === "Tab" && this.config.sourceSmartTabs) {
      event.preventDefault();
      this.handleSourceTab(event.shiftKey);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.handleSourceEnter();
      return;
    }
    if (!this.config.sourceAutoClose) return;
    if (event.key === ">") {
      if (this.handleSourceTagClose()) event.preventDefault();
    } else if (event.key.length === 1) this.handleSourcePair(event);
  }

  sourceMutated(label) {
    this.commitMutation(label, { nativeInput: true });
  }

  handleSourcePair(event) {
    const pairs = { '"': '"', "'": "'", "`": "`", ...SOURCE_BRACKET_PAIRS };
    const close = pairs[event.key];
    if (!close || this.source.selectionStart !== this.source.selectionEnd)
      return false;
    const next = this.source.value[this.source.selectionStart] || "";
    if (next && /[\w>]/.test(next) && ['"', "'", "`"].includes(event.key))
      return false;
    event.preventDefault();
    const start = this.source.selectionStart;
    this._replaceSourceRange(event.key + close);
    this.source.setSelectionRange(start + 1, start + 1);
    this.sourceMutated("source:pair");
    return true;
  }

  handleSourceTab(outdent) {
    const textarea = this.source;
    const indentUnit = this.getSourceIndentUnit();
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const lineEnd = value.indexOf("\n", end);
    const sliceEnd = lineEnd === -1 ? value.length : lineEnd;
    const block = value.slice(lineStart, sliceEnd);
    if (!outdent && start === end) {
      this._replaceSourceRange(indentUnit);
      this.sourceMutated("source:indent");
      return;
    }
    const changed = block
      .split("\n")
      .map((line) => {
        if (!outdent) return indentUnit + line;
        if (line.startsWith(indentUnit)) return line.slice(indentUnit.length);
        if (line.startsWith("\t")) return line.slice(1);
        return line.replace(/^ {1,4}/, "");
      })
      .join("\n");
    this._replaceSourceRange(changed, lineStart, sliceEnd, "select");
    const delta = changed.length - block.length;
    if (start === end) {
      const next = outdent
        ? Math.max(lineStart, start - indentUnit.length)
        : start + indentUnit.length;
      textarea.setSelectionRange(next, next);
    } else
      textarea.setSelectionRange(
        start + (outdent ? 0 : indentUnit.length),
        end + delta,
      );
    this.sourceMutated(outdent ? "source:outdent" : "source:indent");
  }

  handleSourceEnter() {
    const textarea = this.source;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const currentLine = value.slice(lineStart, start);
    const baseIndent = currentLine.match(/^[\t ]*/)?.[0] || "";
    const indentUnit = this.config.sourceSmartTabs
      ? this.getSourceIndentUnit()
      : "";
    const before = value.slice(0, start);
    const after = value.slice(end);
    const open = before.match(/<([a-zA-Z][\w:-]*)(?:(?!<).)*?>$/);
    const close = after.match(/^<\/([a-zA-Z][\w:-]*)>/);
    const matchingTags = !!(
      open &&
      close &&
      open[1] === close[1] &&
      !VOID_TAGS.has(open[1].toLowerCase())
    );
    const extra = /[\[{(]\s*$/.test(before) || matchingTags;
    const nextIndent = baseIndent + (extra ? indentUnit : "");
    const trailing = matchingTags ? `\n${baseIndent}` : "";
    this._replaceSourceRange(`\n${nextIndent}${trailing}`);
    const caret = start + 1 + nextIndent.length;
    textarea.setSelectionRange(caret, caret);
    this.sourceMutated("source:newline");
  }

  handleSourceTagClose() {
    const textarea = this.source;
    if (textarea.selectionStart !== textarea.selectionEnd) return false;
    const before = textarea.value.slice(0, textarea.selectionStart);
    const match = before.match(/<([a-zA-Z][\w:-]*)([^<>]*)$/);
    if (!match) return false;
    const tagName = match[1];
    if (
      VOID_TAGS.has(tagName.toLowerCase()) ||
      /\/$/.test((match[2] || "").trim())
    )
      return false;
    const start = textarea.selectionStart;
    const closing = `></${tagName}>`;
    this._replaceSourceRange(closing);
    textarea.setSelectionRange(start + 1, start + 1);
    this.sourceMutated("source:close-tag");
    return true;
  }

  getSourceIndentUnit() {
    if (
      typeof this.config.sourceIndentUnit === "string" &&
      this.config.sourceIndentUnit.length
    )
      return this.config.sourceIndentUnit;
    const match = this.source?.value.match(/^(\t+| {2,8})\S/m);
    return match ? match[1] : "  ";
  }

  applySourcePreferences() {
    if (!this.source) return;
    const indentUnit = this.getSourceIndentUnit();
    this.source.setAttribute(
      "wrap",
      this.config.sourceWrapLines ? "soft" : "off",
    );
    this.source.dataset.wrapMode = this.config.sourceWrapLines ? "soft" : "off";
    this.sourceWrap.classList.toggle(
      "feather-source-wrapped",
      !!this.config.sourceWrapLines,
    );
    this.sourceWrap.style.setProperty(
      "--feather-source-indent",
      indentUnit.replace(/ /g, "\u00a0"),
    );
    this.wrapper.style.setProperty(
      "--feather-source-tab-size",
      String(this.config.sourceTabSize || 4),
    );
    for (const control of this.sourceToggles)
      setPressed(control, this.config[control.dataset.setting]);
  }

  toggleSourceSetting(setting) {
    if (!Object.hasOwn(SOURCE_SETTINGS, setting)) return this;
    this.config[setting] = !this.config[setting];
    this.applySourcePreferences();
    this.scheduleSourceRefresh();
    this.emit("configchange", { changed: [setting], config: this.getConfig() });
    return this;
  }

  scheduleSourceRefresh() {
    if (!this.isSource || this._sourceRefreshHandle) return;
    this._sourceRefreshHandle = this._scheduleFrame(() => {
      this._sourceRefreshHandle = null;
      if (!this.isSource) return;
      this.renderGutter();
      this.highlightSource();
    });
  }

  syncSourceScroll() {
    const { scrollTop, scrollLeft } = this.source;
    this._hasSourceScroll = scrollTop !== 0 || scrollLeft !== 0;
    this.sourceGutter.scrollTop = this.codeOverlay.scrollTop = scrollTop;
    this.codeOverlay.scrollLeft = scrollLeft;
  }

  renderGutter() {
    if (this.config.sourceWrapLines) return;
    const value = this.source.value;
    let lines = 1;
    for (let index = value.indexOf("\n"); index !== -1; index = value.indexOf("\n", index + 1))
      lines += 1;
    if (this._sourceLineCount === lines) return;
    this._sourceLineCount = lines;
    this.sourceGutter.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n");
    this.sourceWrap.style.setProperty("--feather-digits", String(lines).length);
  }

  highlightSource() {
    if (!this.codeOverlay) return;
    const text = this.source.value;
    const threshold = Number(this.config.sourceHighlightThreshold);
    const plain = threshold > 0 && text.length > threshold;
    const language = plain ? null : this.sourceLanguage;
    if (language === this._highlightLanguage && text === this._highlightText) return;
    this._highlightLanguage = language;
    this._highlightText = text;
    if (plain) this.codeOverlay.textContent = text;
    else highlightSourceText(this.codeOverlay, text, language);
    this.sourceWrap.dataset.highlight = plain ? "plain" : "syntax";
    if (this._hasSourceScroll) this.syncSourceScroll();
  }

  selectBracketPair() {
    const textarea = this.source;
    const text = textarea.value;
    let position = textarea.selectionStart;
    const brackets = "()[]{}<>";
    if (
      position > 0 &&
      !brackets.includes(text[position]) &&
      brackets.includes(text[position - 1])
    )
      position -= 1;
    const character = text[position];
    const pairs = { "<": ">", ...SOURCE_BRACKET_PAIRS };
    const reverse = { ")": "(", "]": "[", "}": "{", ">": "<" };
    if (pairs[character]) {
      let depth = 0;
      for (let index = position; index < text.length; index += 1) {
        if (text[index] === character) depth += 1;
        else if (text[index] === pairs[character] && --depth === 0) {
          textarea.setSelectionRange(position + 1, index);
          return true;
        }
      }
    } else if (reverse[character]) {
      let depth = 0;
      for (let index = position; index >= 0; index -= 1) {
        if (text[index] === character) depth += 1;
        else if (text[index] === reverse[character] && --depth === 0) {
          textarea.setSelectionRange(index + 1, position);
          return true;
        }
      }
    }
    return false;
  }

  updateCounts() {
    if (!this.statusBar) return;
    const text = this.getText();
    const words = /\S+/g;
    let count = 0;
    while (words.test(text)) count++;
    if (this.wordCountEl.textContent !== String(count))
      this.wordCountEl.textContent = count;
    if (this.charCountEl.textContent !== String(text.length))
      this.charCountEl.textContent = text.length;
  }

  scheduleCountsUpdate() {
    if (!this.statusBar) return;
    if (!this.config.countDebounceMs) {
      this.updateCounts();
      return;
    }
    if (this._countDebounceTimer) clearTimeout(this._countDebounceTimer);
    this._countDebounceTimer = setTimeout(() => {
      this._countDebounceTimer = null;
      this.updateCounts();
    }, this.config.countDebounceMs);
  }

  flushCountsUpdate() {
    if (this._countDebounceTimer) clearTimeout(this._countDebounceTimer);
    this._countDebounceTimer = null;
    this.updateCounts();
  }

  saveSelection() {
    return this.selectionManager?.save() || false;
  }

  restoreSelection() {
    return this.selectionManager?.restoreSaved() || false;
  }

  isNodeWithinEditor(node) {
    return this.selectionManager?.contains(node) || false;
  }

  updateToolbarState(query = true) {
    for (const control of this.toggleControls) {
      const name = control.dataset.command;
      let active;
      if (name === "source") active = this.isSource;
      else if (name === "fullscreen") active = this.isFullscreen;
      else active = query && !this.isSource && this.commandManager.queryState(buttons[name].cmd);
      setPressed(control, active);
    }
  }

  editSelection(edit) {
    if (this.isMutationBlocked() || this.isSource) return false;
    const selection = this.window.getSelection?.();
    const range = this.selectionManager.range(selection)?.cloneRange();
    if (!range) return false;
    this.transactionHistory.flush();
    if (!edit(range)) return false;
    this.editor.focus();
    selection.removeAllRanges();
    selection.addRange(range);
    return true;
  }

  applyInlineStyle(property, value) {
    return this.editSelection((range) => styleRange(range, property, value));
  }

  clearColor(kind) {
    const property = kind === "fore" ? "color" : "backgroundColor";
    return this.editSelection((range) => clearRangeColor(range, this.editor, property));
  }

  clearFormatting() {
    if (this.isMutationBlocked()) return false;
    this.commandManager.execute("removeFormat", null, {
      label: "format:clear",
    });
    return this;
  }

  async copyAction() {
    const selected = this.getSelectedText();
    if (!this.isSource && selected && this.commandManager.execute("copy", null, { mutating: false }))
      return this;
    try {
      const text = selected || (this.isSource ? this.source.value : this.getText());
      await this.window.navigator?.clipboard?.writeText?.(text);
    } catch (error) {
      this.reportError("clipboard:copy", error);
    }
    return this;
  }

  async pasteAction() {
    if (this.isMutationBlocked()) return false;
    const restore = this.captureInsertionPoint();
    try {
      const text = await this.window.navigator?.clipboard?.readText?.();
      if (!text) return this;
      if (!restore()) return false;
      if (this.linkPastedURL(text)) return this;
      if (this.isSource) {
        this._replaceSourceRange(text);
        this.sourceMutated("paste:source");
      } else if (this.config.sanitizePaste)
        this.commandManager.execute("insertText", text, {
          label: "paste:clipboard",
        });
      else {
        const markup = escapeHTML(text).replace(/\r?\n/g, "<br>");
        this.commandManager.execute("insertHTML", markup, {
          label: "paste:clipboard",
        });
      }
      return this;
    } catch (error) {
      this.reportError("clipboard:paste", error);
      return false;
    }
  }

  handleToolbarKeydown(event) {
    const target = event.target;
    if (!target || event.defaultPrevented || event.isComposing) return;
    const container = target.closest?.(
      ".feather-toolbar, .feather-source-toolbar",
    );
    if (!container) return;
    if (event.key === "Escape") {
      event.preventDefault();
      this.focus();
      if (!this.isSource) this.restoreSelection();
      return;
    }
    if (target.tagName === "SELECT" || !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
      return;
    const focusable = toolbarControls(container);
    const index = focusable.indexOf(target);
    if (index < 0 || !focusable.length) return;
    event.preventDefault();
    if (event.key === "Home") focusable[0].focus();
    else if (event.key === "End") focusable.at(-1).focus();
    else {
      const rtl = this.window.getComputedStyle(container).direction === "rtl";
      const direction = (event.key === "ArrowRight") !== rtl ? 1 : -1;
      focusable[
        (index + direction + focusable.length) % focusable.length
      ].focus();
    }
  }

  getTooltipTarget(target) {
    const host = target?.closest?.("[data-feather-tooltip]");
    if (
      !host ||
      host === this.editor ||
      host === this.source ||
      host.closest(".feather-editor, .feather-source")
    )
      return null;
    return host;
  }

  ensureTooltip() {
    if (this.tooltipEl) return this.tooltipEl;
    const tooltip = this.document.createElement("div");
    tooltip.className = "feather-tooltip";
    tooltip.setAttribute("role", "tooltip");
    tooltip.hidden = true;
    (this.document.body || this.wrapper).appendChild(tooltip);
    this.tooltipEl = tooltip;
    this.syncTooltipTheme();
    return tooltip;
  }

  syncTooltipTheme() {
    if (!this.tooltipEl) return;
    this.themeController?.copyTo(this.tooltipEl);
    this.tooltipEl.classList.toggle("feather-fancy", !!this.config.fancy);
  }

  handleTooltipPointer(event, entering) {
    const target = this.getTooltipTarget(event.target);
    if (entering) {
      if (target) this.showTooltip(target);
    } else if (
      target &&
      target === this.tooltipAnchor &&
      !(event.relatedTarget && target.contains(event.relatedTarget))
    )
      this.hideTooltip();
  }

  handleTooltipFocus(target, entering, relatedTarget) {
    const host = this.getTooltipTarget(target);
    if (!host) return;
    if (entering) this.showTooltip(host);
    else if (
      !(relatedTarget && host.contains(relatedTarget)) &&
      host === this.tooltipAnchor
    )
      this.hideTooltip();
  }

  showTooltip(target) {
    const text = target?.dataset?.featherTooltip;
    if (!text) return;
    const tooltip = this.ensureTooltip();
    if (this.tooltipAnchor === target && !tooltip.hidden) return;
    this.syncTooltipTheme();
    this.tooltipAnchor = target;
    tooltip.textContent = text;
    tooltip.hidden = false;
    tooltip.classList.add("is-visible");
    this.positionTooltip();
  }

  positionTooltip() {
    if (!this.tooltipEl || !this.tooltipAnchor || this.tooltipEl.hidden) return;
    if (this.tooltipFrame) this._cancelFrame(this.tooltipFrame);
    this.tooltipFrame = this._scheduleFrame(() => {
      this.tooltipFrame = null;
      if (!this.tooltipEl || !this.tooltipAnchor) return;
      const anchor = this.tooltipAnchor.getBoundingClientRect();
      const tooltip = this.tooltipEl.getBoundingClientRect();
      const offset = Number(this.config.tooltipOffset) || 14;
      const width = this.window.innerWidth || 1024;
      const height = this.window.innerHeight || 768;
      const left = Math.min(
        Math.max(8, anchor.left + anchor.width / 2 - tooltip.width / 2),
        Math.max(8, width - tooltip.width - 8),
      );
      const fitsAbove = anchor.top >= tooltip.height + offset + 8;
      const fitsBelow = height - anchor.bottom >= tooltip.height + offset + 8;
      const side = fitsAbove || !fitsBelow ? "top" : "bottom";
      let top =
        side === "top"
          ? anchor.top - tooltip.height - offset
          : anchor.bottom + offset;
      top = Math.min(
        Math.max(8, top),
        Math.max(8, height - tooltip.height - 8),
      );
      this.tooltipEl.style.left = `${left}px`;
      this.tooltipEl.style.top = `${top}px`;
      const arrow = Math.min(tooltip.width - 12, Math.max(12, anchor.left + anchor.width / 2 - left));
      this.tooltipEl.style.setProperty("--feather-arrow", `${arrow}px`);
      this.tooltipEl.dataset.side = side;
    });
  }

  hideTooltip() {
    if (!this.tooltipEl) return;
    this.tooltipAnchor = null;
    this.tooltipEl.hidden = true;
    this.tooltipEl.classList.remove("is-visible");
  }

  disposeTooltip() {
    this.tooltipEl?.remove();
    this.tooltipEl = null;
    this.tooltipAnchor = null;
  }

  activeSurface() {
    return this.isSource ? this.source : this.editor;
  }

  isMutationBlocked() {
    return !!(this._destroyed || this.config.disabled || this.config.readOnly);
  }

  applyInteractiveState() {
    if (!this.editor) return;
    const blocked = this.isMutationBlocked();
    this.editor.tabIndex = this.config.disabled ? -1 : 0;
    this.editor.contentEditable = blocked ? "false" : "true";
    this.editor.setAttribute("contenteditable", String(!blocked));
    this.editor.setAttribute("aria-readonly", String(blocked));
    this.source.readOnly = !!this.config.readOnly;
    this.source.disabled = !!this.config.disabled;
    this.wrapper.classList.toggle("feather-readonly", !!this.config.readOnly);
    this.wrapper.classList.toggle("feather-disabled", !!this.config.disabled);
    this.wrapper.setAttribute("aria-disabled", String(!!this.config.disabled));
    for (const control of this.toolbar.querySelectorAll(
      "button, select, input",
    )) {
      const command = control.dataset.command;
      const allowedReadOnly = READ_ONLY_COMMANDS.has(command);
      const visualOnly = !command || !!buttons[command]?.cmd || command === "clearformat";
      control.disabled =
        !!this.config.disabled ||
        (!!this.config.readOnly && !allowedReadOnly) ||
        (this.isSource && visualOnly);
    }
    for (const control of this.sourceHeader.querySelectorAll("button, select"))
      control.disabled = !!this.config.disabled || !!this.config.readOnly;
    this.updateToolbarState(this._isFocusedWithin);
    if ("disabled" in this.element)
      this.element.disabled = !!this.config.disabled;
    if ("readOnly" in this.element)
      this.element.readOnly = !!this.config.readOnly;
    if (blocked && this.dialogs?.active?.mutating) this.dialogs.close(false);
    this.findReplaceManager?.syncDialog();
  }

  getHTML() {
    return this.isSource ? this.source.value : this.editor.innerHTML;
  }

  setContent(
    value,
    { history = true, notify = true, preserveSource = false, sanitize = false } = {},
  ) {
    if (history) this.transactionHistory.flush();
    this.selectionManager.clearSaved();
    const html = value == null ? "" : String(value);
    const applied = replaceElementHTML(
      this.editor,
      sanitize || preserveSource ? html : this.renderSourceToHTML(html),
      { sanitize },
    );
    this.source.value = preserveSource && this.isSource ? html : applied;
    const current = this.isSource ? this.source.value : applied;
    this.syncOriginal(current);
    if (!notify) this._lastNotifiedValue = current;
    this.flushCountsUpdate();
    this.scheduleSourceRefresh();
    if (history) this.transactionHistory.commit("api:setHTML", current);
    if (notify) this.notifyChange("api:setHTML", current);
    return this;
  }

  setHTML(html) {
    return this.setContent(html);
  }

  setUntrustedHTML(html) {
    return this.setContent(html, { sanitize: true });
  }

  pasteIntoSource(sourceText) {
    if (this.isMutationBlocked()) return false;
    const value = String(sourceText ?? "");
    if (!value) return this;
    if (!this.isSource) {
      // The hidden source buffer may predate the most recent visual edit.
      this.transactionHistory.flush();
      this.source.value = this.editor.innerHTML + value;
      this.applySourceMutation("api:paste-source");
      return this;
    }
    const { selectionStart, selectionEnd } = this.source;
    const append = selectionStart === 0 && selectionEnd === 0;
    if (append) this._replaceSourceRange(value, this.source.value.length, this.source.value.length);
    else this._replaceSourceRange(value);
    this.applySourceMutation("api:paste-source");
    return this;
  }

  getSelectedText() {
    if (this.isSource)
      return this.source.value.slice(this.source.selectionStart, this.source.selectionEnd);
    return this.selectionManager.range()?.toString() || "";
  }

  selectAll() {
    if (this._destroyed || this.config.disabled) return this;
    this.focus();
    if (this.isSource) this.source.select();
    else this.window.getSelection()?.selectAllChildren(this.editor);
    return this;
  }

  getText() {
    if (this.isSource) return htmlToText(this.source.value, { document: this.document });
    if (!this.editor.firstChild) return "";
    return this.editor.innerText ?? textModel(this.editor, false).text;
  }

  clear() {
    return this.setHTML("");
  }

  focus() {
    if (!this.config.disabled) this.activeSurface().focus();
    return this;
  }

  disable() {
    return this.setDisabled(true);
  }

  enable() {
    return this.setDisabled(false);
  }

  setDisabled(disabled) {
    return this.setConfig({ disabled: !!disabled });
  }

  setReadOnly(readOnly) {
    return this.setConfig({ readOnly: !!readOnly });
  }

  setTheme(theme) {
    return this.setConfig({ theme });
  }

  setLanguage(language) {
    return this.setConfig({ language });
  }

  applyTheme(theme) {
    this.themeController?.set(theme);
    this.syncTooltipTheme();
    return this;
  }

  resolveThemeName(theme) {
    return this.themeController?.resolve(theme).name || "dark";
  }

  setToolbar(toolbar) {
    return this.setConfig({ toolbar });
  }

  setPlaceholder(placeholder) {
    return this.setConfig({ placeholder });
  }

  setHeight(height) {
    return this.setConfig({ height });
  }

  setFancy(enabled) {
    return this.setConfig({ fancy: enabled });
  }

  applyPresentationOptions() {
    if (!this.wrapper) return this;
    this.wrapper.classList.toggle("feather-fancy", !!this.config.fancy);
    this.wrapper.classList.toggle(
      "feather-theme-transitions",
      !!this.config.themeTransitions,
    );
    this.syncTooltipTheme();
    return this;
  }

  applyLanguage() {
    if (!this.wrapper) return this;
    this.wrapper.lang = this.config.language;
    this.toolbar?.setAttribute("aria-label", this.t("toolbar.label"));
    this.sourceHeader?.setAttribute("aria-label", this.t("source.label"));
    this.sourceLanguageSelect?.setAttribute(
      "aria-label",
      this.t("source.syntaxMode"),
    );
    const syntaxWrapper = this.sourceLanguageSelect?.closest?.(".feather-select");
    if (syntaxWrapper)
      syntaxWrapper.dataset.featherTooltip = this.t("source.chooseSyntax");
    for (const control of this.sourceToggles)
      labelButton(control, this.t(SOURCE_SETTINGS[control.dataset.setting][1]));
    this.editor?.setAttribute(
      "placeholder",
      this.localizedConfigText("placeholder", "editor.placeholder"),
    );
    this.editor?.setAttribute(
      "aria-label",
      this.localizedConfigText("ariaLabel", "editor.ariaLabel"),
    );
    this.source?.setAttribute(
      "aria-label",
      this.localizedConfigText("sourceAriaLabel", "editor.sourceAriaLabel"),
    );
    this.autosaveManager?.refreshStatus();
    return this;
  }

  setAttribution() {
    return this.setConfig({ attribution: true, supportLink: true });
  }

  openFindReplace() {
    return this.findReplaceManager.open();
  }

  closeFindReplace() {
    return this.findReplaceManager.close();
  }

  find(term, options) {
    return this.findReplaceManager.find(term, options);
  }

  findNext(term, options) {
    return this.findReplaceManager.findNext(term, options);
  }

  findPrevious(term, options) {
    return this.findReplaceManager.findPrevious(term, options);
  }

  replace(replacement) {
    return this.findReplaceManager.replaceCurrent(replacement);
  }

  replaceCurrent(replacement) {
    return this.findReplaceManager.replaceCurrent(replacement);
  }

  replaceAll(term, replacement, options) {
    return this.findReplaceManager.replaceAll(term, replacement, options);
  }

  getConfig() {
    return copyConfig(this.config);
  }

  setConfig(changes = {}) {
    if (!changes || typeof changes !== "object") return this;
    const previous = this.config;
    const next = createConfig(changes, previous);
    const changed = Object.keys(changes).filter((key) =>
      valuesDiffer(previous[key], next[key]),
    );
    if (!changed.length) return this;

    const rebuild = changed.some((key) => STATEFUL_TOOLBAR_KEYS.has(key));
    const interactive = changed.includes("disabled") || changed.includes("readOnly");
    const hadFocus = (rebuild || interactive) && this.wrapper.contains(this.document.activeElement);
    const selection = hadFocus && this.selectionManager.capture(this.isSource);
    this.transactionHistory.flush();
    this.config = next;

    if (changed.includes("theme")) this.applyTheme(this.config.theme);
    if (changed.includes("fancy") || changed.includes("themeTransitions"))
      this.applyPresentationOptions();
    if (changed.some((key) => ["language", "placeholder", "ariaLabel", "sourceAriaLabel"].includes(key)))
      this.applyLanguage();
    if (rebuild) this.rebuildToolbar();
    else if (interactive) this.applyInteractiveState();
    if (changed.includes("language") || changed.includes("autosave")) this.rebuildStatus();
    if (
      changed.some((key) =>
        ["height", "minHeight", "maxHeight"].includes(key),
      )
    )
      this.applyDimensions();
    if (changed.includes("sourceRows"))
      this.source.rows = clampInteger(this.config.sourceRows, 1, 1000, 10);
    if (
      changed.some((key) =>
        [
          "sourceWrapLines",
          "sourceSmartTabs",
          "sourceAutoClose",
          "sourceIndentUnit",
          "sourceTabSize",
        ].includes(key),
      )
    )
      this.applySourcePreferences();
    if (changed.includes("sourceWrapLines") && this.isSource) this.renderGutter();
    if (changed.includes("sourceHighlightThreshold") && this.isSource) this.highlightSource();
    if (changed.includes("historyLimit"))
      this.transactionHistory.setLimit(this.config.historyLimit);
    if (changed.includes("historyDebounceMs"))
      this.transactionHistory.setDelay(this.config.historyDebounceMs);
    if (changed.includes("autosave") || changed.includes("autosaveInterval")) {
      this.autosaveManager
        .configure(this.config.autosave, this.config.autosaveInterval)
        .start();
      this.autosaveManager.refreshStatus();
    }
    if (changed.includes("plugins")) {
      this.destroyPlugins();
      this.installConfiguredPlugins();
    }
    if (changed.includes("countDebounceMs")) this.flushCountsUpdate();

    if (
      hadFocus &&
      !this.config.disabled &&
      !this.dialogs?.active &&
      !this.findReplaceManager?.active
    ) {
      this.activeSurface().focus();
      this.selectionManager.restore(selection, this.isSource);
    }
    this.emit("configchange", { changed, config: this.getConfig() });
    return this;
  }

  startAutosave(options = this.config.autosave) {
    if (!isAutosaveEnabled(options)) options = true;
    const needsStatus = !isAutosaveEnabled(this.config.autosave);
    this.config.autosave = options;
    if (needsStatus) this.rebuildStatus();
    this.autosaveManager
      .configure(options, this.config.autosaveInterval)
      .start();
    this.autosaveManager.refreshStatus();
    return this;
  }

  stopAutosave() {
    this.autosaveManager.stop();
    this.autosaveManager.setState("disabled", "autosave.off");
    return this;
  }

  clearSavedDraft() {
    this.autosaveManager.clear();
    return this;
  }

  addButton(name, definition = {}) {
    buttons[name] = {
      ...definition,
      icon: definition.icon || editorIcons.code,
      tip: definition.tip || definition.tooltip || name,
    };
    if (!this.config.toolbar.includes(name)) this.config.toolbar.push(name);
    this.rebuildToolbar();
    return this;
  }

  removeButton(name) {
    const control = this.toolbar.querySelector(`[data-command="${name}"]`);
    control?.remove();
    this.toggleControls = this.toggleControls.filter((item) => item !== control);
    return this;
  }

  showButton(name) {
    const control = this.toolbar.querySelector(`[data-command="${name}"]`);
    if (control) control.style.display = "";
    return this;
  }

  hideButton(name) {
    const control = this.toolbar.querySelector(`[data-command="${name}"]`);
    if (control) control.style.display = "none";
    return this;
  }

  on(type, handler) {
    if (typeof handler !== "function") return this;
    if (!this._eventListeners.has(type))
      this._eventListeners.set(type, new Set());
    this._eventListeners.get(type).add(handler);
    return this;
  }

  off(type, handler) {
    if (!handler) this._eventListeners.delete(type);
    else this._eventListeners.get(type)?.delete(handler);
    return this;
  }

  emit(type, detail = {}) {
    const payload = { editor: this, ...detail };
    for (const handler of this._eventListeners.get(type) || []) {
      try {
        handler(payload);
      } catch (error) {
        if (type === "error") {
          if (this.config.logErrors && globalThis.console?.warn)
            console.warn("[FeatherText] event:error", error);
        } else this.reportError(`event:${type}`, error);
      }
    }
    const CustomEventConstructor =
      this.window?.CustomEvent || globalThis.CustomEvent;
    if (this.wrapper?.isConnected && CustomEventConstructor) {
      this.wrapper.dispatchEvent(
        new CustomEventConstructor(`feathertext:${type}`, {
          detail: payload,
          bubbles: true,
        }),
      );
    }
    return this;
  }

  use(plugin, options) {
    let resolved = plugin;
    if (typeof plugin === "string") resolved = pluginRegistry.get(plugin);
    if (!resolved)
      throw new Error(`FeatherText: Unknown plugin ${String(plugin)}`);
    const name =
      resolved.name ||
      (typeof plugin === "string"
        ? plugin
        : `plugin-${this._plugins.length + 1}`);
    let cleanup = null;
    if (typeof resolved === "function") cleanup = resolved(this, options);
    else if (typeof resolved.init === "function")
      cleanup = resolved.init(this, options);
    this._plugins.push({ name, plugin: resolved, cleanup });
    this.emit("plugin", { action: "init", name });
    return this;
  }

  installConfiguredPlugins() {
    for (const item of this.config.plugins || []) {
      try {
        if (Array.isArray(item)) this.use(item[0], item[1]);
        else this.use(item);
      } catch (error) {
        this.reportError("plugin:init", error);
      }
    }
  }

  destroyPlugins() {
    for (const entry of [...this._plugins].reverse()) {
      try {
        if (typeof entry.cleanup === "function") entry.cleanup(this);
        else if (entry.cleanup?.destroy) entry.cleanup.destroy(this);
        else if (typeof entry.plugin?.destroy === "function")
          entry.plugin.destroy(this);
      } catch (error) {
        this.reportError(`plugin:destroy:${entry.name}`, error);
      }
    }
    this._plugins = [];
  }

  invokeCallback(name, ...args) {
    if (typeof this.config[name] !== "function") return;
    try {
      return this.config[name](...args);
    } catch (error) {
      this.reportError(name, error);
      return undefined;
    }
  }

  reportError(context, error) {
    if (this.config.logErrors && error && globalThis.console?.warn)
      console.warn(`[FeatherText] ${context}`, error);
    this.emit("error", { context, error });
  }

  cancelDeferredWork() {
    if (this._countDebounceTimer) clearTimeout(this._countDebounceTimer);
    if (this._sourceRefreshHandle) this._cancelFrame(this._sourceRefreshHandle);
    if (this.tooltipFrame) this._cancelFrame(this.tooltipFrame);
    if (this._resetTimer) clearTimeout(this._resetTimer);
    this._countDebounceTimer = null;
    this._sourceRefreshHandle = null;
    this.tooltipFrame = null;
    this._resetTimer = null;
  }

  destroy() {
    if (this._destroyed) return this;
    this._destroyed = true;
    this.transactionHistory.flush();
    this.syncOriginal(this.getHTML());
    this.emit("destroy", {});
    this.autosaveManager.destroy();
    this.findReplaceManager.destroy();
    this.cancelDeferredWork();
    this.dialogs.destroy();
    this.disposeTooltip();
    for (const remove of this._managedListeners) remove();
    this._managedListeners.length = 0;
    this.destroyPlugins();
    this.transactionHistory.destroy();
    this.themeController.destroy();
    this.wrapper.remove();
    this.element.style.display = this._originalDisplay;
    this._isFocusedWithin = false;
    this._eventListeners.clear();
    return this;
  }

  static init(selector, config) {
    const nodes = globalThis.document?.querySelectorAll(selector) || [];
    return Array.from(nodes, (node) => new this(node, config));
  }

  static registerPlugin(name, plugin) {
    if (!name || !plugin)
      throw new Error(
        "FeatherText: A plugin name and implementation are required",
      );
    pluginRegistry.set(name, plugin);
    return FeatherText;
  }

  static unregisterPlugin(name) {
    pluginRegistry.delete(name);
    return FeatherText;
  }

}

export { iconMarkup } from "./icons.js";
export {
  buttons,
  defaultConfig,
  isSafeUrl,
  normalizeSafeUrl,
  PROJECT_URL,
  sanitizeUntrustedHTML,
  SUPPORT_URL,
  themes,
  toSafeVideoEmbedUrl,
};
export const version =
  typeof __FEATHER_VERSION__ !== "undefined"
    ? __FEATHER_VERSION__
    : "0.0.0-dev";

FeatherText.themes = themes;
FeatherText.buttons = buttons;
FeatherText.version = version;
FeatherText.sanitizeUntrustedHTML = sanitizeUntrustedHTML;
FeatherText.normalizeSafeUrl = normalizeSafeUrl;
FeatherText.isSafeUrl = isSafeUrl;
