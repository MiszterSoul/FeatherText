import { PROJECT_URL, SUPPORT_URL } from "./config.js";
import { editorIcons } from "./icons.js";
import { normalizeSafeUrl } from "./security.js";
import { isAutosaveEnabled } from "./autosave.js";

export function buildStatus(editor) {
  function element(tag, className) {
    const node = editor.document.createElement(tag);
    node.className = className;
    return node;
  }

  const status = element("div", "feather-status");
  status.setAttribute("role", "status");
  const counters = element("div", "feather-counters");
  const attribution = element("div", "feather-attribution");

  function addCounter(className, labelKey) {
    const badge = element("span", "feather-badge");
    const count = element("span", className);
    count.textContent = "0";
    badge.append(count, " " + editor.t(labelKey));
    counters.appendChild(badge);
    return count;
  }

  editor.wordCountEl = addCounter("feather-word-count", "status.words");
  editor.charCountEl = addCounter("feather-char-count", "status.characters");

  if (isAutosaveEnabled(editor.config.autosave)) {
    const state = element("span", "feather-save-state");
    state.setAttribute("role", "status");
    state.setAttribute("aria-live", "polite");
    state.textContent = editor.t("autosave.on");
    counters.appendChild(state);
    editor.saveStateEl = state;
  }

  function addLink(className, url, labelKey, icon) {
    const safeUrl = normalizeSafeUrl(url, {
      kind: "external",
      allowRelative: false,
    });
    if (!safeUrl) return;
    const link = element("a", className);
    const label = editor.t(labelKey);
    link.href = safeUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.setAttribute("aria-label", label);
    link.title = label;
    link.dataset.featherTooltip = label;
    link.innerHTML = icon;
    attribution.appendChild(link);
  }

  addLink(
    "feather-attribution-project",
    PROJECT_URL,
    "status.github",
    editorIcons.github,
  );
  addLink(
    "feather-attribution-support",
    SUPPORT_URL,
    "status.support",
    editorIcons.coffee,
  );
  status.append(counters, attribution);
  return status;
}
