import { escapeHTML } from "./security.js";

// Match the original buffer once. Re-tokenizing generated spans can turn
// their class attributes into visible text and shift the caret.
function tokenize(source, pattern, render) {
  let html = "";
  let offset = 0;
  for (const match of source.matchAll(pattern)) {
    html += escapeHTML(source.slice(offset, match.index)) + render(match);
    offset = match.index + match[0].length;
  }
  return html + escapeHTML(source.slice(offset));
}

function token(type, text) {
  return `<span class="tok-${type}">${escapeHTML(text)}</span>`;
}

function highlightMarkup(source) {
  const tags = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^"'<>])*)>/g;
  const attributes = /"[^"]*"|'[^']*'|[a-zA-Z_:][\w:.-]*(?=\s*=)|\b\d+(?:\.\d+)?\b/g;
  return tokenize(source, tags, ([raw, slash, name, rest]) => {
    if (!name) return token("com", raw);
    const attrs = tokenize(rest, attributes, ([value]) => {
      if (/^["']/.test(value)) return token("str", value);
      return token(/^\d/.test(value) ? "num" : "attr", value);
    });
    return `&lt;${slash}${token("tag", name)}${attrs}&gt;`;
  });
}

const codeTokens = /(?<com>\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(?<str>`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(?<num>\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b)|(?<kw>\b(?:abstract|arguments|as|async|await|boolean|break|byte|case|catch|char|class|const|continue|debugger|default|delete|do|double|else|enum|export|extends|false|final|finally|float|for|from|function|goto|if|implements|import|in|instanceof|int|interface|let|long|native|new|null|of|package|private|protected|public|return|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|typeof|var|void|volatile|while|with|yield)\b)/g;
const cssTokens = /(?<com>\/\*[\s\S]*?\*\/)|(?<str>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(?<kw>@[a-zA-Z-]+)|(?<attr>\b[a-zA-Z-]+(?=\s*:))|(?<num>\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw)?)/g;

export function highlightSourceText(source, language) {
  if (language === "html" || language === "xml") return highlightMarkup(source);
  const pattern = language === "css" ? cssTokens : codeTokens;
  return tokenize(source, pattern, (match) => {
    const { com, str, kw, attr } = match.groups;
    if (com) return token("com", com);
    if (str) {
      const end = match.index + str.length;
      const key = language === "json" && /^\s*:/.test(source.slice(end));
      return token(key ? "attr" : "str", str);
    }
    if (kw) return token("kw", kw);
    return token(attr ? "attr" : "num", match[0]);
  });
}
