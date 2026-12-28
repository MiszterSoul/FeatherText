import { textModel } from "./text-model.js";

const FORBIDDEN_ELEMENTS = new Set([
  "base",
  "button",
  "embed",
  "form",
  "input",
  "link",
  "math",
  "meta",
  "object",
  "option",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
]);

const ALLOWED_ELEMENTS = new Set([
  "a",
  "b",
  "blockquote",
  "br",
  "caption",
  "code",
  "del",
  "div",
  "em",
  "figcaption",
  "figure",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "iframe",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
]);

const GLOBAL_ATTRIBUTES = new Set(["dir", "lang", "title"]);
const ELEMENT_ATTRIBUTES = Object.freeze({
  a: new Set(["href", "rel", "target"]),
  iframe: new Set([
    "allow",
    "allowfullscreen",
    "height",
    "loading",
    "referrerpolicy",
    "src",
    "title",
    "width",
  ]),
  img: new Set(["alt", "height", "src", "width"]),
  ol: new Set(["reversed", "start", "type"]),
  td: new Set(["colspan", "rowspan"]),
  th: new Set(["colspan", "rowspan", "scope"]),
});

const ALLOWED_PROTOCOLS = Object.freeze({
  link: new Set(["http:", "https:", "mailto:", "tel:"]),
  image: new Set(["http:", "https:"]),
  video: new Set(["http:", "https:"]),
  external: new Set(["http:", "https:"]),
});

export function escapeHTML(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function normalizeSafeUrl(value, options = {}) {
  const kind = options.kind || "link";
  const allowRelative =
    options.allowRelative !== false && kind !== "external" && kind !== "video";
  const raw = String(value ?? "").trim();
  if (!raw || /[\u0000-\u001F\u007F]/.test(raw)) return null;

  const colon = raw.indexOf(":");
  if (colon >= 0) {
    const compactScheme = raw
      .slice(0, colon + 1)
      .replace(/\s+/g, "")
      .toLowerCase();
    if (["javascript:", "data:", "vbscript:", "file:"].includes(compactScheme))
      return null;
  }

  const explicitScheme = /^[a-z][a-z\d+.-]*:/i.test(raw);
  const protocolRelative = raw.startsWith("//");
  if (!explicitScheme && !protocolRelative) return allowRelative ? raw : null;

  try {
    const parsed = new URL(
      raw,
      options.baseUrl || "https://feathertext.invalid/",
    );
    const allowed = ALLOWED_PROTOCOLS[kind] || ALLOWED_PROTOCOLS.link;
    return allowed.has(parsed.protocol.toLowerCase()) ? raw : null;
  } catch {
    return null;
  }
}

export function isSafeUrl(value, options = {}) {
  return normalizeSafeUrl(value, options) !== null;
}

export function normalizeUserLink(value) {
  const raw = String(value ?? "").trim();
  if (/^[\w.-]+\.[a-z]{2,}(?:[/:?#]|$)/i.test(raw))
    return normalizeSafeUrl(`https://${raw}`, { kind: "link" });
  return normalizeSafeUrl(raw, { kind: "link" });
}

export function toSafeVideoEmbedUrl(value) {
  const raw = normalizeSafeUrl(value, { kind: "video", allowRelative: false });
  if (!raw) return null;

  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    let id = "";
    if (host === "youtu.be")
      id = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
      else {
        const match = url.pathname.match(/^\/(?:embed|shorts)\/([\w-]+)$/);
        id = match ? match[1] : "";
      }
    }
    if (/^[\w-]{6,20}$/.test(id))
      return `https://www.youtube-nocookie.com/embed/${id}`;

    if (host === "vimeo.com" || host === "player.vimeo.com") {
      const match = url.pathname.match(/(?:\/video)?\/(\d+)(?:\/|$)/);
      if (match) return `https://player.vimeo.com/video/${match[1]}`;
    }
  } catch {
    return null;
  }
  return null;
}

function numericAttribute(value, minimum, maximum) {
  const number = Number.parseInt(value, 10);
  return Number.isFinite(number) && number >= minimum && number <= maximum
    ? String(number)
    : null;
}

function sanitizeAttributes(element) {
  const tag = element.tagName.toLowerCase();
  const allowedForElement = ELEMENT_ATTRIBUTES[tag];
  for (const attribute of [...element.attributes]) {
    const name = attribute.name.toLowerCase();
    if (
      name.startsWith("on") ||
      name === "srcdoc" ||
      name === "style" ||
      name === "id" ||
      name === "class"
    ) {
      element.removeAttribute(attribute.name);
      continue;
    }
    if (
      !GLOBAL_ATTRIBUTES.has(name) &&
      !allowedForElement?.has(name) &&
      !name.startsWith("aria-")
    ) {
      element.removeAttribute(attribute.name);
      continue;
    }
    if (name === "href") {
      const safe = normalizeSafeUrl(attribute.value, { kind: "link" });
      if (safe) element.setAttribute("href", safe);
      else element.removeAttribute(attribute.name);
    } else if (name === "src") {
      const safe =
        tag === "iframe"
          ? toSafeVideoEmbedUrl(attribute.value)
          : normalizeSafeUrl(attribute.value, { kind: "image" });
      if (safe) element.setAttribute("src", safe);
      else element.removeAttribute(attribute.name);
    } else if (name === "width" || name === "height") {
      const safe = numericAttribute(attribute.value, 1, 10000);
      if (safe) element.setAttribute(name, safe);
      else element.removeAttribute(attribute.name);
    } else if (name === "colspan" || name === "rowspan") {
      const safe = numericAttribute(attribute.value, 1, 100);
      if (safe) element.setAttribute(name, safe);
      else element.removeAttribute(attribute.name);
    } else if (name === "target" && attribute.value !== "_blank") {
      element.removeAttribute(attribute.name);
    } else if (
      name === "scope" &&
      !["row", "col", "rowgroup", "colgroup"].includes(
        attribute.value.toLowerCase(),
      )
    ) {
      element.removeAttribute(attribute.name);
    }
  }

  if (tag === "a" && element.getAttribute("target") === "_blank")
    element.setAttribute("rel", "noopener noreferrer");
  if ((tag === "img" || tag === "iframe") && !element.hasAttribute("src"))
    element.remove();
}

function cleanTree(root, documentRef) {
  for (const node of [...root.childNodes]) {
    if (node.nodeType === 8) {
      node.remove();
      continue;
    }
    if (node.nodeType !== 1) continue;

    const tag = node.tagName.toLowerCase();
    if (FORBIDDEN_ELEMENTS.has(tag)) {
      node.remove();
      continue;
    }

    cleanTree(node, documentRef);
    if (!ALLOWED_ELEMENTS.has(tag)) {
      const fragment = documentRef.createDocumentFragment();
      while (node.firstChild) fragment.appendChild(node.firstChild);
      node.replaceWith(fragment);
      continue;
    }
    sanitizeAttributes(node);
  }
}

// Keep untrusted elements in the detached document until cleaning is complete.
// Source counters only need the text and can skip importing the whole tree.
function parseBody(html, documentRef, sanitize = false) {
  const Parser = documentRef?.defaultView?.DOMParser || globalThis.DOMParser;
  if (!Parser) return null;
  const { body } = new Parser().parseFromString(String(html ?? ""), "text/html");
  if (sanitize) cleanTree(body, body.ownerDocument);
  return body;
}

export function replaceElementHTML(element, html, options = {}) {
  const doc = options.document || element?.ownerDocument;
  if (!element || !doc) return "";
  if (html === "") {
    element.replaceChildren();
    return "";
  }
  const body = parseBody(html, doc, options.sanitize);
  if (body) {
    const fragment = doc.createDocumentFragment();
    while (body.firstChild) fragment.appendChild(body.firstChild);
    element.replaceChildren(fragment);
  } else element.textContent = String(html ?? "");
  return element.innerHTML;
}

export function htmlToText(html, options = {}) {
  const doc = options.document || globalThis.document;
  const body = parseBody(html, doc);
  return body ? textModel(body, false).text : String(html ?? "");
}

export function containsHTMLTag(value) {
  const source = String(value ?? "");
  const start = source.search(/<\/?[a-z]/i);
  return start !== -1 && source.indexOf(">", start + 2) !== -1;
}

const ENTITIES = { amp: "&", apos: "'", gt: ">", lt: "<", quot: '"' };

export function decodeHTMLEntities(value) {
  return String(value ?? "").replace(
    /&(amp|apos|gt|lt|quot|#(?:x[\da-f]{1,14}|\d{1,15}));/gi,
    (match, entity) => {
      const name = entity.toLowerCase();
      if (name[0] !== "#") return ENTITIES[name];
      const point = name[1] === "x"
        ? Number.parseInt(name.slice(2), 16)
        : Number(name.slice(1));
      return point <= 0x10ffff ? String.fromCodePoint(point) : match;
    },
  );
}

/**
 * Applies a deliberately conservative built-in baseline policy for untrusted HTML.
 * This small allowlist is not a complete sanitizer or a replacement for a reviewed,
 * application-specific security boundary (for example, a maintained sanitizer plus CSP).
 */
export function sanitizeUntrustedHTML(html, options = {}) {
  const documentRef = options.document || globalThis.document;
  return parseBody(html, documentRef, true)?.innerHTML ?? escapeHTML(html);
}
