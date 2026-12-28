import { normalizeLanguage } from "./i18n.js";

export const PROJECT_URL = "https://github.com/MiszterSoul/FeatherText";
export const SUPPORT_URL = "https://buymeacoffee.com/devpeter";

function theme(bg, panel, border, accent, text, muted, hover, shadow) {
  return Object.freeze({ bg, panel, border, accent, text, muted, hover, shadow });
}

export const themes = Object.freeze({
  dark: theme(
    "#0f1115", "#151922", "#222938", "#6ea8fe",
    "#e6e9ef", "#98a2b3", "#1a2030",
    "0 6px 24px rgba(0, 0, 0, 0.25)",
  ),
  light: theme(
    "#ffffff", "#f8f9fa", "#dee2e6", "#0d6efd",
    "#212529", "#626b74", "#e9ecef",
    "0 6px 24px rgba(0, 0, 0, 0.08)",
  ),
  ocean: theme(
    "#0a192f", "#112240", "#233554", "#64ffda",
    "#ccd6f6", "#8892b0", "#172a45",
    "0 6px 24px rgba(0, 0, 0, 0.3)",
  ),
  forest: theme(
    "#0d1117", "#161b22", "#30363d", "#58a6ff",
    "#c9d1d9", "#8b949e", "#1f2428",
    "0 10px 40px rgba(0, 0, 0, 0.3)",
  ),
  "dark-b": theme(
    "#0c0f14", "#111624", "#1e2636", "#8ab4ff",
    "#eff3ff", "#a6b1c2", "#182137",
    "0 10px 40px rgba(0, 0, 0, 0.35)",
  ),
  aurora: theme(
    "#08131b", "#102330", "#1f4350", "#58f0d0",
    "#dcfbff", "#8ec8cf", "#173545",
    "0 12px 34px rgba(2, 10, 14, 0.38)",
  ),
  dawn: theme(
    "#fff7ee", "#fffdf8", "#eedbc6", "#c76b32",
    "#412514", "#8f6c58", "#fbe7d4",
    "0 12px 32px rgba(141, 97, 67, 0.18)",
  ),
  rose: theme(
    "#1d1118", "#271620", "#4c2d3f", "#ff79b3",
    "#fde8f4", "#ca9db5", "#341d2a",
    "0 12px 34px rgba(27, 11, 20, 0.42)",
  ),
  graphite: theme(
    "#13161b", "#1b2027", "#303844", "#d4ff5a",
    "#f6f8fb", "#9fa8b8", "#242b34",
    "0 12px 32px rgba(6, 7, 10, 0.36)",
  ),
  canyon: theme(
    "#20140f", "#2b1d16", "#5b3a2b", "#ffb067",
    "#fff1e6", "#d5ab90", "#38261e",
    "0 14px 36px rgba(20, 9, 5, 0.42)",
  ),
  midnight: theme(
    "#0b1020", "#131a2e", "#2b3760", "#9d8cff",
    "#f1efff", "#a9b1cf", "#1c2642",
    "0 14px 38px rgba(4, 7, 18, 0.46)",
  ),
  solarized: theme(
    "#002b36", "#073642", "#586e75", "#d6a900",
    "#eee8d5", "#a7b7b7", "#0d4653",
    "0 14px 36px rgba(0, 23, 29, 0.42)",
  ),
  lavender: theme(
    "#f6f2ff", "#ffffff", "#d9ccef", "#6941c6",
    "#2d2440", "#6f6282", "#eee7fb",
    "0 12px 30px rgba(85, 61, 128, 0.16)",
  ),
  mint: theme(
    "#effaf5", "#ffffff", "#b8decf", "#087a55",
    "#153d30", "#56766b", "#dcf3e9",
    "0 12px 30px rgba(29, 103, 77, 0.16)",
  ),
  ember: theme(
    "#21120e", "#2d1812", "#5e3327", "#ff9a62",
    "#fff0e8", "#d3a18f", "#3b2119",
    "0 14px 38px rgba(22, 8, 4, 0.46)",
  ),
  "high-contrast": theme(
    "#000000", "#000000", "#ffffff", "#00ffff",
    "#ffffff", "#e6e6e6", "#262626",
    "0 0 0 2px currentColor",
  ),
});

const defaultToolbar = [
  "format",
  "fontname",
  "fontsize",
  "|",
  "bold",
  "italic",
  "underline",
  "strikethrough",
  "|",
  "link",
  "unlink",
  "image",
  "video",
  "table",
  "|",
  "ul",
  "ol",
  "indent",
  "outdent",
  "|",
  "alignleft",
  "aligncenter",
  "alignright",
  "alignjustify",
  "|",
  "blockquote",
  "code",
  "clearformat",
  "hr",
  "|",
  "forecolor",
  "backcolor",
  "|",
  "undo",
  "redo",
  "|",
  "fullscreen",
  "source",
  "copy",
  "paste",
];

const permanentStatus = {
  wordCount: true,
  charCount: true,
  attribution: true,
  supportLink: true,
  projectUrl: PROJECT_URL,
  supportUrl: SUPPORT_URL,
};

export const defaultConfig = Object.freeze({
  theme: "dark",
  language: "en",
  toolbar: Object.freeze(defaultToolbar),
  headings: Object.freeze(["P", "H1", "H2", "H3", "H4", "H5", "H6"]),
  sanitizePaste: true,
  placeholder: "Start typing...",
  autosave: false,
  autosaveInterval: 30000,
  ...permanentStatus,
  maxLength: null,
  height: "auto",
  minHeight: 220,
  maxHeight: 600,
  fonts: Object.freeze([
    "Arial",
    "Georgia",
    "Impact",
    "Tahoma",
    "Times New Roman",
    "Verdana",
    "Courier New",
    "Comic Sans MS",
  ]),
  fontSizes: Object.freeze([
    "10px",
    "12px",
    "14px",
    "16px",
    "18px",
    "20px",
    "24px",
    "28px",
    "32px",
    "36px",
  ]),
  onReady: null,
  onChange: null,
  onFocus: null,
  onBlur: null,
  onPaste: null,
  onKeydown: null,
  startInSource: false,
  ariaLabel: "Rich text editor",
  sourceAriaLabel: "HTML source editor",
  historyLimit: 50,
  historyDebounceMs: 400,
  countDebounceMs: 200,
  pasteMode: "auto",
  pasteFilter: null,
  linkOnPaste: false,
  sourceTabSize: 4,
  sourceRows: 10,
  sourceWrapLines: false,
  sourceSmartTabs: true,
  sourceAutoClose: true,
  sourceIndentUnit: null,
  sourceHighlightThreshold: 100000,
  tooltipOffset: 14,
  logErrors: true,
  fancy: false,
  themeTransitions: false,
  readOnly: false,
  disabled: false,
  imageUpload: null,
  tableMaxRows: 20,
  tableMaxColumns: 20,
  plugins: Object.freeze([]),
});

const ARRAY_KEYS = Object.keys(defaultConfig).filter((key) =>
  Array.isArray(defaultConfig[key]),
);

export function createConfig(overrides = {}, base = defaultConfig) {
  const result = {
    ...base,
    ...(typeof overrides === "object" ? overrides : {}),
    ...permanentStatus,
  };
  for (const key of ARRAY_KEYS) {
    if (!Object.hasOwn(result, key)) continue;
    const value = result[key];
    result[key] = Array.isArray(value) ? [...value] : [];
  }
  for (const key of ["theme", "autosave"]) {
    const value = result[key];
    if (value && typeof value === "object") result[key] = { ...value };
  }
  result.language = normalizeLanguage(result.language);
  result.fancy = result.fancy === true;
  result.linkOnPaste = result.linkOnPaste === true;
  return result;
}

export function copyConfig(config) {
  return createConfig(config, {});
}
