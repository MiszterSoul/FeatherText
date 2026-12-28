import { buttons } from "./commands.js";
import { editorIcons } from "./icons.js";

const TOGGLES = new Set([
  "bold", "italic", "underline", "strikethrough", "subscript", "superscript",
  "ul", "ol", "alignleft", "aligncenter", "alignright", "alignjustify",
  "fullscreen", "source",
]);

export const SOURCE_SETTINGS = {
  sourceWrapLines: ["wrap", "source.wrapLines"],
  sourceSmartTabs: ["braces", "source.smartTabs"],
  sourceAutoClose: ["code", "source.autoCloseTags"],
};

export function setPressed(control, active) {
  const value = String(!!active);
  if (control.getAttribute("aria-pressed") === value) return;
  control.classList.toggle("is-active", !!active);
  control.setAttribute("aria-pressed", value);
}

function element(doc, tag, className) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  return node;
}

function toolbar(editor, className, key) {
  const bar = element(editor.document, "div", className);
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", editor.t(key));
  return bar;
}

export function labelButton(control, label) {
  control.dataset.featherTooltip = label;
  control.setAttribute("aria-label", label);
}

function iconButton(doc, className, markup, label) {
  const control = element(doc, "button", className);
  control.type = "button";
  control.innerHTML = markup;
  labelButton(control, label);
  return control;
}

function addOption(select, value, text) {
  const option = select.ownerDocument.createElement("option");
  option.value = value;
  option.textContent = text;
  select.appendChild(option);
  return option;
}

export function buildSourceToolbar(editor) {
  const bar = toolbar(editor, "feather-source-toolbar", "source.label");
  bar.id = `${editor.id}_srcbar`;
  bar.style.display = "flex";
  const wrapper = element(editor.document, "div", "feather-select");
  const select = element(editor.document, "select");
  select.id = `${editor.id}_lang`;
  select.setAttribute("aria-label", editor.t("source.syntaxMode"));
  for (const language of ["html", "css", "javascript", "xml", "json"])
    addOption(select, language, language.toUpperCase());
  select.value = editor.sourceLanguage;
  editor.sourceLanguageSelect = select;
  wrapper.dataset.featherTooltip = editor.t("source.chooseSyntax");
  wrapper.appendChild(select);
  bar.appendChild(wrapper);

  editor.sourceToggles = [];
  for (const [setting, [icon, key]] of Object.entries(SOURCE_SETTINGS)) {
    const control = iconButton(editor.document, "feather-btn feather-toggle-btn", editorIcons[icon], editor.t(key));
    control.dataset.setting = setting;
    editor.sourceToggles.push(control);
    bar.appendChild(control);
  }
  bar.addEventListener("mousedown", (event) => {
    if (event.target.closest("button")) event.preventDefault();
  });
  return bar;
}

function formatDropdown(editor, item) {
  const heading = item === "format";
  const family = item === "fontname";
  const property = family ? "fontFamily" : "fontSize";
  const label = editor.t(heading ? "format.paragraphFormat" : `format.${property}`);
  const wrapper = element(editor.document, "div", heading ? "feather-select" : `feather-select feather-${item}`);
  wrapper.dataset.featherTooltip = label;
  const select = element(editor.document, "select");
  select.setAttribute("aria-label", label);
  if (heading) {
    for (const tag of editor.config.headings) {
      const value = String(tag).toLowerCase();
      addOption(select, value, value === "p" ? editor.t("format.paragraph")
        : editor.t("format.heading", { level: value.slice(1) }));
    }
  } else {
    const placeholder = addOption(select, "", label);
    placeholder.disabled = placeholder.selected = true;
    for (const value of family ? editor.config.fonts : editor.config.fontSizes) {
      const option = addOption(select, value, value);
      if (family) option.style.fontFamily = value;
    }
  }
  select.addEventListener("mousedown", () => editor.saveSelection());
  select.addEventListener("change", () => {
    if (editor.isMutationBlocked() || editor.isSource) return;
    editor.restoreSelection();
    if (heading) {
      editor.commandManager.execute("formatBlock", select.value === "p" ? "div" : select.value, {
        label: "format:block",
      });
      editor.updateToolbarState();
    } else if (editor.applyInlineStyle(property, select.value)) {
      editor.commitMutation(`format:${property}`, { nativeInput: true });
    }
    editor.focus();
  });
  wrapper.appendChild(select);
  return wrapper;
}

function colorPicker(editor, kind) {
  const doc = editor.document;
  const fore = kind === "fore";
  const wrapper = element(doc, "div", "feather-color");
  const input = element(doc, "input");
  input.type = "color";
  input.value = fore ? "#000000" : "#ffff00";
  input.tabIndex = -1;
  input.setAttribute("aria-hidden", "true");
  const trigger = iconButton(doc, "feather-color-trigger", editorIcons[`${kind}color`],
    editor.t(fore ? "format.textColor" : "format.backgroundColor"));
  trigger.setAttribute("aria-haspopup", "dialog");
  const swatch = element(doc, "span", "feather-swatch");
  swatch.style.backgroundColor = input.value;
  trigger.appendChild(swatch);
  trigger.addEventListener("pointerdown", () => editor.saveSelection());
  trigger.addEventListener("click", () => input.click());
  input.addEventListener("change", () => {
    if (editor.isMutationBlocked() || editor.isSource) return;
    editor.restoreSelection();
    if (editor.applyInlineStyle(fore ? "color" : "backgroundColor", input.value))
      editor.commitMutation(`format:${kind}color`, { nativeInput: true });
    editor.focus();
    swatch.style.backgroundColor = input.value;
  });

  const clear = iconButton(doc, "feather-clear-color", editorIcons.clearColor,
    editor.t(fore ? "format.clearTextColor" : "format.clearBackgroundColor"));
  clear.addEventListener("mousedown", (event) => {
    event.preventDefault();
    editor.saveSelection();
  });
  clear.addEventListener("click", () => {
    editor.restoreSelection();
    if (editor.clearColor(kind))
      editor.commitMutation(`format:clear-${kind}color`, { nativeInput: true });
    editor.focus();
  });
  wrapper.append(input, trigger, clear);
  return wrapper;
}

export function buildToolbar(editor) {
  const bar = toolbar(editor, "feather-toolbar", "toolbar.label");
  editor.toggleControls = [];
  let group;
  for (const item of editor.config.toolbar) {
    if (item === "|") {
      group = null;
      continue;
    }
    let control;
    if (["format", "fontname", "fontsize"].includes(item))
      control = formatDropdown(editor, item);
    else if (item === "forecolor" || item === "backcolor")
      control = colorPicker(editor, item === "forecolor" ? "fore" : "back");
    else if (Object.hasOwn(buttons, item)) {
      const definition = buttons[item];
      const label = editor.t(`toolbar.${item}`, {}, definition.tip || definition.tooltip || item);
      control = iconButton(editor.document, "feather-btn", definition.icon, label);
      control.dataset.command = item;
      if (TOGGLES.has(item)) editor.toggleControls.push(control);
    } else continue;
    if (!group) {
      group = element(editor.document, "div", "feather-group");
      bar.appendChild(group);
    }
    group.appendChild(control);
  }
  // Delegate command events once per toolbar, including clicks on nested SVG paths.
  bar.addEventListener("mousedown", (event) => {
    if (!event.target.closest("button[data-command]")) return;
    event.preventDefault();
    if (!editor.isSource) editor.saveSelection();
  });
  bar.addEventListener("click", (event) => {
    const control = event.target.closest("button[data-command]");
    if (!control || control.disabled) return;
    event.preventDefault();
    if (!editor.isSource) editor.restoreSelection();
    editor.exec(control.dataset.command);
  });
  return bar;
}
