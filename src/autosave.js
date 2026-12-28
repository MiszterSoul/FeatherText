const defaultAutosaveKeys = new WeakMap();
let autosaveKeySequence = 0;

function defaultAutosaveKey(editor) {
  if (!defaultAutosaveKeys.has(editor)) {
    autosaveKeySequence += 1;
    defaultAutosaveKeys.set(
      editor,
      `feathertext:draft:${editor.id}:${autosaveKeySequence}`,
    );
  }
  return defaultAutosaveKeys.get(editor);
}

export function isAutosaveEnabled(value) {
  if (typeof value === "number") return value >= 0;
  if (value && typeof value === "object") return value.enabled !== false;
  return value === true;
}

export function normalizeAutosaveOptions(editor, value, legacyInterval) {
  const structured = value && typeof value === "object" ? value : {};
  const enabled = isAutosaveEnabled(value);
  const numericLegacy = typeof value === "number" ? value : legacyInterval;
  const debounceValue =
    structured.debounce ?? structured.interval ?? numericLegacy ?? 30000;
  return {
    enabled,
    key: String(structured.key || defaultAutosaveKey(editor)),
    debounce: Math.max(0, Number(debounceValue) || 0),
    storage: structured.storage || null,
    restore: structured.restore === true,
  };
}

function parseDraft(value) {
  if (typeof value !== "string" || !value) return null;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed.html === "string") {
      return {
        html: parsed.html,
        mode: parsed.mode === "source" ? "source" : "editor",
        updatedAt: Number(parsed.updatedAt) || 0,
      };
    }
  } catch {
    return { html: value, mode: "editor", updatedAt: 0 };
  }
  return null;
}

export class AutosaveManager {
  constructor(editor) {
    this.editor = editor;
    this.options = normalizeAutosaveOptions(editor, false, 30000);
    this.storage = null;
    this.timer = null;
    this.destroyed = false;
    this.running = false;
    this.restoringOptions = null;
    this.lastSavedValue = null;
    this.lastSavedMode = null;
    this.state = "disabled";
    this.messageKey = "autosave.off";
    this.message = this.editor.t(this.messageKey);
    this.promptDialog = null;
  }

  configure(value, legacyInterval) {
    this.stop();
    if (this.destroyed) return this;
    this.options = normalizeAutosaveOptions(this.editor, value, legacyInterval);
    this.editor.autosaveKey = this.options.key;
    this.storage = null;
    this.lastSavedValue = null;
    this.lastSavedMode = null;
    return this;
  }

  resolveStorage() {
    if (this.storage) return this.storage;
    try {
      const storage = this.options.storage || this.editor.window?.localStorage;
      if (
        !storage ||
        typeof storage.getItem !== "function" ||
        typeof storage.setItem !== "function" ||
        typeof storage.removeItem !== "function"
      ) {
        throw new Error(this.editor.t("autosave.storageUnavailable"));
      }
      this.storage = storage;
      return storage;
    } catch (error) {
      this.fail("access", error);
      return null;
    }
  }

  start({ offerRestore = true } = {}) {
    if (this.destroyed) return this;
    this.running = false;
    if (!this.options.enabled) {
      this.setState("disabled", "autosave.off");
      return this;
    }
    if (!this.resolveStorage()) return this;
    const options = this.options;
    this.running = true;
    this.setState("idle", "autosave.on");
    if (offerRestore && options.restore && this.isCurrent(options, "idle"))
      this.offerRestore();
    return this;
  }

  // Synchronous listeners can reconfigure autosave, even with the same key.
  isCurrent(options, state) {
    return this.running && this.options === options && this.state === state;
  }

  schedule() {
    const options = this.options;
    if (!this.running || this.restoringOptions === options) return false;
    if (this.state === "available") {
      this.dismissRestorePrompt();
      if (!this.isCurrent(options, "available")) return false;
    }
    if (this.state !== "pending") {
      this.setState("pending", "autosave.pending");
      if (!this.isCurrent(options, "pending")) return false;
    }
    // A pending-state listener may itself have edited the document.
    this.cancelTimer();
    if (!options.debounce) return this.save();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.editor.autosaveTimer = null;
      this.save();
    }, options.debounce);
    this.editor.autosaveTimer = this.timer;
    return true;
  }

  save() {
    if (!this.options.enabled || !this.running || this.destroyed) return false;
    const storage = this.resolveStorage();
    if (!storage) return false;
    const html = this.editor.getHTML();
    const mode = this.editor.isSource ? "source" : "editor";
    if (html === this.lastSavedValue && mode === this.lastSavedMode) {
      this.setState("saved", "autosave.saved");
      return true;
    }
    const options = this.options;
    this.setState("saving", "autosave.saving");
    if (!this.isCurrent(options, "saving")) return false;
    const editor = this.editor;
    const key = options.key;
    try {
      storage.setItem(
        key,
        JSON.stringify({
          version: 1,
          html,
          mode,
          updatedAt: Date.now(),
        }),
      );
    } catch (error) {
      this.fail("save", error);
      return false;
    }
    if (!this.isCurrent(options, "saving")) return false;
    this.lastSavedValue = html;
    this.lastSavedMode = mode;
    this.setState("saved", "autosave.saved");
    editor.emit("autosave", { key, html, mode });
    return true;
  }

  read() {
    const storage = this.resolveStorage();
    if (!storage) return null;
    try {
      return parseDraft(storage.getItem(this.options.key));
    } catch (error) {
      this.fail("restore", error);
      return null;
    }
  }

  offerRestore() {
    const options = this.options;
    const draft = this.read();
    if (!draft || !this.isCurrent(options, "idle")) return false;
    const mode = this.editor.isSource ? "source" : "editor";
    if (draft.mode === mode && draft.html === this.editor.getHTML()) {
      this.lastSavedValue = draft.html;
      this.lastSavedMode = draft.mode;
      return false;
    }
    this.setState("available", "autosave.available");
    if (!this.isCurrent(options, "available")) return false;
    const promise = this.editor.dialogs.open({
      title: this.editor.t("autosave.restoreTitle"),
      description: this.editor.t("autosave.restoreDescription"),
      confirmLabel: this.editor.t("autosave.restore"),
      cancelLabel: this.editor.t("autosave.notNow"),
      fields: [],
      onConfirm: () => this.restore(draft, options),
    });
    const promptDialog = promise.dialog;
    if (!this.isCurrent(options, "available")) {
      this.dismissRestorePrompt(promptDialog);
      return false;
    }
    this.promptDialog = promptDialog;
    void promise.then(() => {
      if (this.promptDialog === promptDialog) this.promptDialog = null;
    });
    return true;
  }

  restore(draft, options) {
    if (!this.isCurrent(options, "available")) return false;
    const editor = this.editor;
    this.cancelTimer();
    this.restoringOptions = options;
    try {
      editor.flushHistory();
      if (!this.isCurrent(options, "available")) return false;
      editor.setSourceMode(draft.mode === "source", {
        focus: false,
        history: false,
      });
      if (!this.isCurrent(options, "available")) return false;
      editor.setContent(draft.html, { preserveSource: true });
    } finally {
      this.restoringOptions = null;
    }
    if (!this.isCurrent(options, "available")) return false;
    this.lastSavedValue = draft.html;
    this.lastSavedMode = draft.mode;
    this.setState("restored", "autosave.restored");
    editor.emit("autosaverestore", {
      key: options.key,
      html: draft.html,
      mode: draft.mode,
    });
    return true;
  }

  clear() {
    this.cancelTimer();
    if (this.destroyed) return false;
    const { editor, options, promptDialog } = this;
    const storage = this.resolveStorage();
    if (!storage) return false;
    try {
      storage.removeItem(options.key);
    } catch (error) {
      this.fail("clear", error);
      return false;
    }
    if (this.options === options && !this.destroyed) {
      this.lastSavedValue = null;
      this.lastSavedMode = null;
      this.setState("cleared", "autosave.cleared");
      this.dismissRestorePrompt(promptDialog);
    }
    editor.emit("autosaveclear", { key: options.key });
    return true;
  }

  setState(state, messageKey) {
    if (this.destroyed) return;
    this.state = state;
    this.messageKey = messageKey;
    this.message = this.editor.t(messageKey);
    this.editor.autosaveState = state;
    this.updateStatusElement();
    this.editor.emit("autosavestate", {
      state,
      message: this.message,
      key: this.options.key,
    });
  }

  refreshStatus() {
    if (!this.editor) return;
    this.message = this.editor.t(this.messageKey);
    this.updateStatusElement();
  }

  updateStatusElement() {
    const indicator = this.editor.saveStateEl;
    if (!indicator) return;
    if (indicator.dataset.state !== this.state)
      indicator.dataset.state = this.state;
    if (indicator.textContent !== this.message)
      indicator.textContent = this.message;
  }

  fail(operation, error) {
    const { editor, options } = this;
    this.stop();
    if (this.options === options) this.setState("error", "autosave.unavailable");
    editor?.emit("autosaveerror", {
      operation,
      error,
      key: options.key,
    });
    editor?.reportError?.(`autosave:${operation}`, error);
  }

  cancelTimer() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.editor) this.editor.autosaveTimer = null;
  }

  dismissRestorePrompt(prompt = this.promptDialog) {
    if (this.promptDialog === prompt) this.promptDialog = null;
    if (prompt && this.editor?.dialogs.active?.dialog === prompt)
      this.editor.dialogs.close(false);
  }

  stop() {
    this.running = false;
    this.cancelTimer();
    this.dismissRestorePrompt();
    return this;
  }

  destroy() {
    this.destroyed = true;
    this.stop();
    this.editor = null;
    this.storage = null;
  }
}
