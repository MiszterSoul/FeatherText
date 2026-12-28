let dialogSequence = 0;

export function trapDialogTab(event, dialog) {
  if (event.key !== "Tab") return;
  const focusable = dialog.querySelectorAll(
    "input:not([disabled]), button:not([disabled])",
  );
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const focused = dialog.ownerDocument.activeElement;
  if (!first || focused !== (event.shiftKey ? first : last)) return;
  event.preventDefault();
  (event.shiftKey ? last : first).focus();
}

export function restoreDialogFocus(editor, previousFocus) {
  const previousFocusUsable =
    previousFocus?.isConnected &&
    !previousFocus.closest?.(".feather-hidden") &&
    !previousFocus.disabled;
  (previousFocusUsable ? previousFocus : editor.activeSurface())?.focus();
}

function fieldElement(documentRef, dialogId, field) {
  const wrapper = documentRef.createElement("div");
  wrapper.className = "feather-dialog-field";
  const id = `${dialogId}_${field.name}`;
  const label = documentRef.createElement("label");
  label.htmlFor = id;
  label.textContent = field.label;
  const input = documentRef.createElement("input");
  input.id = id;
  input.name = field.name;
  input.type = field.type || "text";
  if (field.value != null) input.value = String(field.value);
  if (field.placeholder) input.placeholder = field.placeholder;
  if (field.accept) input.accept = field.accept;
  if (field.required) input.required = true;
  if (field.min != null) input.min = String(field.min);
  if (field.max != null) input.max = String(field.max);
  if (field.step != null) input.step = String(field.step);
  if (field.autocomplete) input.autocomplete = field.autocomplete;
  if (input.type === "checkbox") {
    wrapper.classList.add("feather-dialog-checkbox");
    wrapper.append(input, label);
  } else if (field.description) {
    const description = documentRef.createElement("small");
    description.id = `${id}_description`;
    description.textContent = field.description;
    input.setAttribute("aria-describedby", description.id);
    wrapper.append(label, input, description);
  } else {
    wrapper.append(label, input);
  }
  return { wrapper, input };
}

export class DialogManager {
  constructor(editor) {
    this.editor = editor;
    this.active = null;
  }

  open(options) {
    this.close(false);
    this.editor.findReplaceManager?.close();
    const documentRef = this.editor.element.ownerDocument;
    const focused = documentRef.activeElement;
    const previousFocus = this.editor.wrapper.contains(focused)
      ? focused
      : this.editor.activeSurface();
    const dialogId = `feather_dialog_${++dialogSequence}`;
    const overlay = documentRef.createElement("div");
    overlay.className = "feather-dialog-backdrop";

    const dialog = documentRef.createElement("section");
    dialog.className = "feather-dialog";
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", `${dialogId}_title`);

    const title = documentRef.createElement("h2");
    title.id = `${dialogId}_title`;
    title.textContent = options.title;
    const form = documentRef.createElement("form");
    form.noValidate = true;
    if (options.description) {
      const description = documentRef.createElement("p");
      description.className = "feather-dialog-description";
      description.id = `${dialogId}_description`;
      description.textContent = options.description;
      dialog.setAttribute("aria-describedby", description.id);
      form.appendChild(description);
    }
    const fields = new Map();
    for (const definition of options.fields || []) {
      const { wrapper, input } = fieldElement(
        documentRef,
        dialogId,
        definition,
      );
      fields.set(definition.name, input);
      form.appendChild(wrapper);
    }

    const error = documentRef.createElement("div");
    error.className = "feather-dialog-error";
    error.id = `${dialogId}_error`;
    error.setAttribute("role", "alert");
    error.hidden = true;
    form.appendChild(error);

    const actions = documentRef.createElement("div");
    actions.className = "feather-dialog-actions";
    const cancel = documentRef.createElement("button");
    cancel.type = "button";
    cancel.className = "feather-dialog-cancel";
    cancel.textContent = options.cancelLabel || this.editor.t("common.cancel");
    const confirm = documentRef.createElement("button");
    confirm.type = "submit";
    confirm.className = "feather-dialog-confirm";
    confirm.textContent = options.confirmLabel || this.editor.t("common.insert");
    actions.append(cancel, confirm);
    form.appendChild(actions);
    dialog.append(title, form);
    overlay.appendChild(dialog);
    this.editor.wrapper.appendChild(overlay);

    let resolvePromise;
    const promise = new Promise((resolve) => {
      resolvePromise = resolve;
    });
    const active = {
      overlay,
      dialog,
      form,
      fields,
      error,
      cancel,
      confirm,
      previousFocus,
      mutating: options.mutating === true,
      resolve: resolvePromise,
      settled: false,
    };
    this.active = active;
    const controller = new this.editor.window.AbortController();
    const initial = fields.get(options.initialField) || fields.values().next().value;
    let pending = false;
    let invalidField;
    let fieldDescription;

    const finish = (result) => {
      if (active.settled) return;
      active.settled = true;
      if (result === false) controller.abort();
      active.overlay.remove();
      if (this.active === active) this.active = null;
      restoreDialogFocus(this.editor, active.previousFocus);
      active.resolve(result);
      this.editor.emit("dialogclose", { confirmed: result !== false });
    };
    active.finish = finish;

    cancel.addEventListener("click", () => finish(false));
    overlay.addEventListener("mousedown", (event) => {
      if (event.target === overlay) {
        event.preventDefault();
        finish(false);
      }
    });
    dialog.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(false);
        return;
      }
      trapDialogTab(event, dialog);
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (pending || active.settled) return;
      error.hidden = true;
      if (invalidField) {
        invalidField.removeAttribute("aria-invalid");
        if (fieldDescription)
          invalidField.setAttribute("aria-describedby", fieldDescription);
        else invalidField.removeAttribute("aria-describedby");
      }
      const values = Object.create(null);
      for (const [name, input] of fields)
        values[name] = input.type === "checkbox" ? input.checked
          : input.type === "file" ? input.files?.[0] || null : input.value;
      pending = true;
      confirm.setAttribute("aria-disabled", "true");
      dialog.setAttribute("aria-busy", "true");
      try {
        const result = await options.onConfirm(values, { signal: controller.signal });
        if (result === false)
          throw new Error(
            options.invalidMessage || this.editor.t("common.invalidValues"),
          );
        finish(result ?? true);
      } catch (caught) {
        if (active.settled) return;
        pending = false;
        confirm.removeAttribute("aria-disabled");
        dialog.removeAttribute("aria-busy");
        error.textContent = caught?.message || String(caught);
        error.hidden = false;
        invalidField =
          fields.get(options.errorField?.(values)) ||
          [...fields.values()].find((input) => !input.validity.valid) ||
          initial;
        if (invalidField) {
          fieldDescription = invalidField.getAttribute("aria-describedby");
          invalidField.setAttribute("aria-invalid", "true");
          invalidField.setAttribute(
            "aria-describedby",
            fieldDescription ? `${fieldDescription} ${error.id}` : error.id,
          );
        }
        (invalidField || confirm).focus();
      }
    });

    (initial || confirm).focus();
    dialog.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    this.editor.emit("dialogopen", { title: options.title, dialog });
    promise.dialog = dialog;
    return promise;
  }

  close(result = false) {
    if (!this.active) return false;
    this.active.finish(result);
    return result;
  }

  destroy() {
    this.close(false);
    this.editor = null;
  }
}
