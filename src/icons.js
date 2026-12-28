const outline = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';
const icon = (d, shapes = "", style = outline) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" ${style} aria-hidden="true" focusable="false">${shapes}<path d="${d}"/></svg>`;
const rect = (x, y, width, height, rx = 2) =>
  `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${rx}"/>`;
const circle = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;

const script = (y) => icon(`M3 6l9 12M3 18l9-12M15 ${y}a3 3 0 0 1 6 0q0 1-6 5h6`);
const listLines = "M8 7h12M8 12h12M8 17h12";
const indentLines = "M3 4h18M12 9h9M12 15h9M3 20h18";

export const editorIcons = Object.freeze({
  bold: icon("M6 4h7a4 4 0 0 1 0 8H6zM6 12h8a4 4 0 0 1 0 8H6z"),
  italic: icon("M19 4h-9M14 20H5M15 4 9 20"),
  underline: icon("M6 4v7a6 6 0 0 0 12 0V4M4 20h16"),
  strikethrough: icon("M17 7c-.6-2-2.5-3-5-3-3 0-5 1.5-5 4 0 2 2 3 5 4s5 2 5 4c0 2.5-2 4-5 4-2.5 0-4.5-1-5.5-3M3 12h18"),
  superscript: script(5),
  subscript: script(17),
  forecolor: icon("M5 18 12 3l7 15M8 12h8"),
  backcolor: icon("M9 15l-3-3 9-9 5 5-9 9zM7 13l-4 5h5l2-2"),
  clearColor: icon("M6 6l12 12M18 6 6 18"),
  link: icon("M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07L12 9M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07L12 15"),
  unlink: icon("M10 13a5 5 0 0 0 7.54.54l2.46-2.46M14 11a5 5 0 0 0-7.54-.54L4 13a5 5 0 0 0 7.07 7.07M3 3l18 18"),
  image: icon("M21 15l-5-5L5 21", rect(3, 4, 18, 16) + circle(8.5, 9, 1.5)),
  video: icon("M17 10 22 7 22 17 17 14", rect(3, 5, 14, 14)),
  table: icon("M3 10h18M3 16h18M9 4v16M15 4v16", rect(3, 4, 18, 16)),
  ul: icon(listLines, circle(4, 7, 1) + circle(4, 12, 1) + circle(4, 17, 1)),
  ol: icon(listLines + "M4 7h1v4M3 11h2M3 15h2l-2 4h2"),
  indent: icon(indentLines + "M4 9 7 12 4 15"),
  outdent: icon(indentLines + "M7 9 4 12 7 15"),
  alignleft: icon("M4 6h16M4 10h10M4 14h16M4 18h8"),
  aligncenter: icon("M4 6h16M7 10h10M4 14h16M8 18h8"),
  alignright: icon("M4 6h16M10 10h10M4 14h16M12 18h8"),
  alignjustify: icon("M4 6h16M4 10h16M4 14h16M4 18h16"),
  blockquote: icon("M4 6h6v6q0 5-5 6l3-6H4zM14 6h6v6q0 5-5 6l3-6h-4z"),
  code: icon("M9 18 3 12 9 6M15 6 21 12 15 18M14 4 10 20"),
  hr: icon("M4 12h16"),
  undo: icon("M8 4 3 9 8 14M3 9h11a6 6 0 0 1 6 6v4"),
  redo: icon("M16 4 21 9 16 14M21 9H10a6 6 0 0 0-6 6v4"),
  find: icon("M15 15l6 6", circle(10, 10, 7)),
  fullscreen: icon("M8 3H3v5M3 3l6 6M16 3h5v5M15 9l6-6M3 16v5h5M3 21l6-6M16 21h5v-5M15 15l6 6"),
  source: icon("M9 9 6 12 9 15M15 9 18 12 15 15", rect(2, 4, 20, 16)),
  copy: icon("M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1", rect(9, 9, 11, 11)),
  paste: icon("M8 4h8M9 11h6M9 15h6", rect(6, 3, 12, 18) + rect(9, 1, 6, 4, 1)),
  clearformat: icon("M5 5h14M7 5l5 14M16 13l4 4M20 13l-4 4"),
  wrap: icon("M4 6h16M4 12h12M13 9 16 12 13 15M4 18h6"),
  braces: icon("M10 5 6 12 10 19M14 5 18 12 14 19"),
  github: icon("M12 .7a11.5 11.5 0 0 0-3.64 22.41c.58.11.79-.25.79-.56v-2.23c-3.22.7-3.9-1.37-3.9-1.37-.53-1.34-1.29-1.7-1.29-1.7-1.05-.72.08-.71.08-.71 1.16.08 1.78 1.2 1.78 1.2 1.04 1.77 2.72 1.26 3.38.96.1-.75.4-1.26.74-1.55-2.57-.29-5.27-1.28-5.27-5.68 0-1.26.45-2.28 1.19-3.09-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.16 1.18a10.9 10.9 0 0 1 5.76 0c2.19-1.49 3.16-1.18 3.16-1.18.63 1.59.23 2.76.11 3.05.74.81 1.19 1.83 1.19 3.09 0 4.42-2.71 5.38-5.29 5.67.42.36.79 1.06.79 2.14v3.17c0 .31.21.68.8.56A11.5 11.5 0 0 0 12 .7Z", "", 'fill="currentColor"'),
  coffee: icon("M18 8h1a3 3 0 0 1 0 6h-1M4 8h14v5a7 7 0 0 1-14 0ZM6 21h10M8 3v2M12 2v3M16 3v2"),
});

// Keep the full exported icon collection for module consumers. The
// standalone editor can omit artwork that no built-in command uses.
export const iconMarkup = /* @__PURE__ */ (() => Object.freeze({
  ...editorIcons,
  palette: icon("M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.63-.29-1.23-.78-1.62A2.25 2.25 0 0 1 15 13.75h1.75A4.25 4.25 0 0 0 21 9.5C21 5.91 16.97 3 12 3z", circle(7.5, 10.5, 0.8) + circle(10.5, 7.5, 0.8) + circle(15.5, 7.5, 0.8)),
  theme: icon("M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41", circle(12, 12, 4)),
}))();
