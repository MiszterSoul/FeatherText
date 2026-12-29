// Consume each tag and its attributes in order, even while the user is
// typing an unfinished quote or comment. Never scan generated markup.
function highlightMarkup(source, emit) {
  const opening = /<!--|<\/?([a-zA-Z][\w:-]*)/g;
  const attribute = /[<>]|"[^"]*(?:"|$)|'[^']*(?:'|$)|[\w:.-]+/g;
  let tag;
  while ((tag = opening.exec(source))) {
    if (!tag[1]) {
      const close = source.indexOf("-->", opening.lastIndex);
      opening.lastIndex = close < 0 ? source.length : close + 3;
      emit("com", tag.index, opening.lastIndex);
      continue;
    }
    emit("tag", opening.lastIndex - tag[1].length, opening.lastIndex);
    attribute.lastIndex = opening.lastIndex;
    let match;
    while ((match = attribute.exec(source))) {
      const value = match[0];
      if (value === "<" || value === ">") break;
      if (value.startsWith('"') || value.startsWith("'"))
        emit("str", match.index, attribute.lastIndex);
      else if (/^\d/.test(value)) emit("num", match.index, attribute.lastIndex);
      else if (/^\s*=/.test(source.slice(attribute.lastIndex)))
        emit("attr", match.index, attribute.lastIndex);
    }
    if (!match) break;
    opening.lastIndex = match[0] === "<" ? match.index : attribute.lastIndex;
  }
}

const codeTokens = /(?<com>\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(?<str>`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(?<num>\b(?:0x[\da-fA-F]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)\b)|(?<kw>\b(?:abstract|arguments|as|async|await|boolean|break|byte|case|catch|char|class|const|continue|debugger|default|delete|do|double|else|enum|export|extends|false|final|finally|float|for|from|function|goto|if|implements|import|in|instanceof|int|interface|let|long|native|new|null|of|package|private|protected|public|return|short|static|super|switch|synchronized|this|throw|throws|transient|true|try|typeof|var|void|volatile|while|with|yield)\b)/g;
const cssTokens = /(?<com>\/\*[\s\S]*?(?:\*\/|$))|(?<str>"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(?<kw>@[a-zA-Z-]+)|(?<attr>\b[a-zA-Z-]+(?=\s*:))|(?<num>\b\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw)?)/g;

export function highlightSourceText(overlay, source, language) {
  const doc = overlay.ownerDocument;
  const fragment = doc.createDocumentFragment();
  // Most edits only change a text node or the value of one token. Reuse
  // matching nodes until the token structure changes, then rebuild the tail.
  let current = overlay.firstChild;
  const removeTail = () => {
    const tail = doc.createRange();
    tail.setStartBefore(current);
    tail.setEnd(overlay, overlay.childNodes.length);
    tail.deleteContents();
    current = null;
  };
  const append = (value, type) => {
    const className = type && "tok-" + type;
    if (current && (type
      ? current.localName === "span" && current.className === className
      : current.nodeType === 3)) {
      if (current.textContent !== value) current.textContent = value;
      current = current.nextSibling;
      return;
    }
    if (current) removeTail();
    if (!type) fragment.append(value);
    else {
      const span = doc.createElement("span");
      span.className = className;
      span.textContent = value;
      fragment.appendChild(span);
    }
  };
  let offset = 0;
  const emit = (type, start, end) => {
    if (start > offset) append(source.slice(offset, start));
    append(source.slice(start, end), type);
    offset = end;
  };

  if (language === "html" || language === "xml") highlightMarkup(source, emit);
  else {
    const pattern = language === "css" ? cssTokens : codeTokens;
    for (const match of source.matchAll(pattern)) {
      const end = match.index + match[0].length;
      const { com, str, kw, attr } = match.groups;
      const key = str && language === "json" && /^\s*:/.test(source.slice(end));
      let type = "num";
      if (com) type = "com";
      else if (attr || key) type = "attr";
      else if (str) type = "str";
      else if (kw) type = "kw";
      emit(type, match.index, end);
    }
  }
  if (offset < source.length) append(source.slice(offset));
  if (current) removeTail();
  if (fragment.firstChild) overlay.appendChild(fragment);
}
