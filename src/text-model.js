export const TEXT_BOUNDARY = "\u0000";
const BLOCK_ELEMENTS = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "CAPTION",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIELDSET",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "FORM",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "MAIN",
  "NAV",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TBODY",
  "TD",
  "TFOOT",
  "TH",
  "THEAD",
  "TR",
  "UL",
]);

// Search records DOM offsets and uses an unmatchable separator between blocks.
// Plain-text reads only need the text, with line breaks between those blocks.
export function textModel(rootElement, indexed = true) {
  const nodes = indexed ? [] : null;
  const boundary = indexed ? TEXT_BOUNDARY : "\n";
  let text = "";
  let separate = false;
  const visit = (node, root = false) => {
    if (node.nodeType === 3) {
      const data = node.data;
      if (!data) return;
      if (separate && text && !text.endsWith(boundary)) text += boundary;
      separate = false;
      const start = text.length;
      text += data;
      nodes?.push({ node, start, end: text.length });
      return;
    }
    if (node.nodeType !== 1) return;
    if (!root && (
      node.tagName === "BR" ||
      node.localName === "script" ||
      node.localName === "style" ||
      (indexed && node.getAttribute("contenteditable")?.toLowerCase() === "false")
    )) {
      separate = true;
      return;
    }
    const block = !root && BLOCK_ELEMENTS.has(node.tagName);
    if (block) separate = true;
    for (let child = node.firstChild; child; child = child.nextSibling)
      visit(child);
    if (block) separate = true;
  };
  visit(rootElement, true);
  return { text, nodes };
}
