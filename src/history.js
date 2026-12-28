function cloneSelection(selection) {
  if (!selection) return null;
  return {
    ...selection,
    anchorPath: selection.anchorPath ? [...selection.anchorPath] : undefined,
    focusPath: selection.focusPath ? [...selection.focusPath] : undefined,
  };
}

function cloneEntry(entry) {
  return { ...entry, selection: cloneSelection(entry.selection) };
}

export class TransactionHistory {
  constructor({ limit = 50, delay = 400, snapshot, restore, onChange }) {
    this.limit = Math.max(1, Number.parseInt(limit, 10) || 50);
    this.delay = Math.max(0, Number(delay) || 0);
    this.snapshot = snapshot;
    this.restore = restore;
    this.onChange = onChange;
    this.entries = [];
    this.index = -1;
    this.timer = null;
    this.pendingLabel = null;
    this.restoring = false;
  }

  reset(label = "initial") {
    this.cancelPending();
    const entry = this.snapshot(label);
    this.entries = [cloneEntry(entry)];
    this.index = 0;
    this.notify("reset", entry);
  }

  schedule(label = "typing", html) {
    if (this.restoring) return false;
    if (!this.delay) return this.commit(label, html);
    this.pendingLabel = label;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), this.delay);
    return true;
  }

  flush() {
    return this.pendingLabel !== null && this.commit(this.pendingLabel);
  }

  cancelPending() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.pendingLabel = null;
  }

  commit(label = "change", html) {
    if (this.restoring) return false;
    this.cancelPending();
    const entry = this.snapshot(label, html);
    const current = this.entries[this.index];
    if (current && current.value === entry.value) {
      current.selection = entry.selection;
      current.mode = entry.mode;
      return false;
    }

    if (this.index < this.entries.length - 1)
      this.entries.splice(this.index + 1);
    this.entries.push(entry);
    if (this.entries.length > this.limit) this.entries.splice(0, this.entries.length - this.limit);
    this.index = this.entries.length - 1;
    this.notify("commit", entry);
    return true;
  }

  undo() {
    this.flush();
    if (this.index <= 0) return false;
    this.index -= 1;
    this.apply("undo");
    return true;
  }

  redo() {
    this.flush();
    if (this.index >= this.entries.length - 1) return false;
    this.index += 1;
    this.apply("redo");
    return true;
  }

  apply(action) {
    const entry = cloneEntry(this.entries[this.index]);
    this.restoring = true;
    try {
      this.restore(entry, action);
    } finally {
      this.restoring = false;
    }
    this.notify(action, entry);
  }

  setLimit(limit) {
    this.limit = Math.max(1, Number.parseInt(limit, 10) || 50);
    if (this.entries.length > this.limit) {
      const start = Math.min(this.index, this.entries.length - this.limit);
      this.entries.splice(start + this.limit);
      this.entries.splice(0, start);
      this.index -= start;
    }
  }

  setDelay(delay) {
    this.flush();
    this.delay = Math.max(0, Number(delay) || 0);
  }

  notify(action, entry) {
    if (typeof this.onChange === "function") {
      this.onChange({ action, entry: cloneEntry(entry), index: this.index, length: this.entries.length });
    }
  }

  destroy() {
    this.cancelPending();
    this.entries = [];
    this.index = -1;
  }
}
