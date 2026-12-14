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
    this.schedulingSuspended = false;
    this.lastSavedValue = null;
    this.lastSavedMode = null;
    this.state = "disabled";
    this.messageKey = "autosave.off";
    this.message = this.editor.t(this.messageKey);
    this.promptDialog = null;
  }

  configure(value, legacyInterval) {
    this.stop();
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
    if (this.running && this.options === options && offerRestore && options.restore)
      this.offerRestore();
    return this;
  }

  schedule() {
    if (
      !this.options.enabled ||
      !this.running ||
      this.destroyed ||
      this.schedulingSuspended
    )
      return false;
    this.cancelTimer();
    this.setState("pending", "autosave.pending");
    if (!this.running || this.state !== "pending") return false;
    if (!this.options.debounce) return this.save();
    this.timer = setTimeout(() => {
      this.timer = null;
      this.editor.autosaveTimer = null;
      this.save();
    }, this.options.debounce);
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
    this.setState("saving", "autosave.saving");
    if (!this.running || this.state !== "saving") return false;
    const editor = this.editor;
    const key = this.options.key;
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
    const draft = this.read();
    if (!draft) return false;
    const mode = this.editor.isSource ? "source" : "editor";
    if (draft.html === this.editor.getHTML() && draft.mode === mode) {
      this.lastSavedValue = draft.html;
      this.lastSavedMode = draft.mode;
      return false;
    }
    const options = this.options;
    this.setState("available", "autosave.available");
    if (!this.running || this.options !== options || this.state !== "available")
      return false;
    const promise = this.editor.dialogs.open({
      title: this.editor.t("autosave.restoreTitle"),
      description: this.editor.t("autosave.restoreDescription"),
      confirmLabel: this.editor.t("autosave.restore"),
      cancelLabel: this.editor.t("autosave.notNow"),
      fields: [],
      onConfirm: () => this.restore(draft),
    });
    const promptDialog = promise.dialog;
    this.promptDialog = promptDialog;
    if (!this.running || this.options !== options || this.state !== "available")
      this.dismissRestorePrompt();
    void promise.then(() => {
      if (this.promptDialog === promptDialog) this.promptDialog = null;
    });
    return true;
  }

  restore(draft) {
    if (!draft || !this.running || this.destroyed) return false;
    const editor = this.editor;
    const key = this.options.key;
    this.cancelTimer();
    this.schedulingSuspended = true;
    this.lastSavedValue = draft.html;
    this.lastSavedMode = draft.mode;
    try {
      editor.flushHistory();
      editor.setSourceMode(draft.mode === "source", {
        focus: false,
        history: false,
      });
      editor.setContent(draft.html, { preserveSource: true });
    } finally {
      this.schedulingSuspended = false;
    }
    if (this.running) this.setState("restored", "autosave.restored");
    editor.emit("autosaverestore", {
      key,
      html: draft.html,
      mode: draft.mode,
    });
    return true;
  }

  clear() {
    this.cancelTimer();
    this.dismissRestorePrompt();
    if (this.destroyed) return false;
    const storage = this.resolveStorage();
    if (!storage) return false;
    try {
      storage.removeItem(this.options.key);
      this.lastSavedValue = null;
      this.lastSavedMode = null;
      this.setState("cleared", "autosave.cleared");
      this.editor.emit("autosaveclear", { key: this.options.key });
      return true;
    } catch (error) {
      this.fail("clear", error);
      return false;
    }
  }

  setState(state, messageKey) {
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
    this.stop();
    this.setState("error", "autosave.unavailable");
    this.editor.emit("autosaveerror", {
      operation,
      error,
      key: this.options.key,
    });
    this.editor.reportError?.(`autosave:${operation}`, error);
  }

  cancelTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.editor) this.editor.autosaveTimer = null;
  }

  dismissRestorePrompt() {
    const prompt = this.promptDialog;
    this.promptDialog = null;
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
