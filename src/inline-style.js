function parentElement(node) {
  return node.nodeType === 1 ? node : node.parentElement;
}

// Keep block boundaries, links and other inline marks intact when a selection
// spans more than one text node. Wrapping a whole paragraph in a span produces
// invalid HTML and can change the document on the next source round trip.
export function styleRange(range, property, value) {
  const root = range.commonAncestorContainer;
  const doc = root.ownerDocument;
  if (range.collapsed) {
    const span = doc.createElement("span");
    span.style[property] = value;
    span.textContent = "\u200B";
    range.insertNode(span);
    range.setStart(span.firstChild, 1);
    range.collapse(true);
    return true;
  }

  const nodes = [];
  const walker = doc.createTreeWalker(root, doc.defaultView.NodeFilter.SHOW_TEXT);
  if (root.nodeType === 3) nodes.push(root);
  while (walker.nextNode()) {
    if (range.intersectsNode(walker.currentNode)) nodes.push(walker.currentNode);
  }
  const selected = [];
  for (const node of nodes) {
    const start = node === range.startContainer ? range.startOffset : 0;
    const end = node === range.endContainer ? range.endOffset : node.length;
    if (start >= end || node.parentElement.closest('[contenteditable="false"]')) continue;
    if (end < node.length) node.splitText(end);
    const text = start ? node.splitText(start) : node;
    let span = text.parentElement;
    if (span.tagName !== "SPAN" || span.childNodes.length !== 1) {
      span = doc.createElement("span");
      text.replaceWith(span);
      span.appendChild(text);
    }
    span.style[property] = value;
    selected.push(text);
  }
  if (!selected.length) return false;
  range.setStart(selected[0], 0);
  range.setEnd(selected.at(-1), selected.at(-1).length);
  return true;
}

// Move a boundary outside the colored span, splitting only the inline
// ancestors on that path. The untouched side retains all its formatting.
function splitBoundary(marker, root, property) {
  let outer;
  for (let el = marker.parentElement; el && el !== root; el = el.parentElement) {
    if (el.tagName === "SPAN" && el.style[property]) outer = el;
  }
  if (!outer) return;
  while (marker.parentElement !== outer.parentElement) {
    const parent = marker.parentElement;
    const after = parent.cloneNode(false);
    after.removeAttribute("id");
    while (marker.nextSibling) after.appendChild(marker.nextSibling);
    parent.after(marker);
    if (after.textContent || after.childElementCount) marker.after(after);
    if (!parent.textContent && !parent.childElementCount) parent.remove();
    if (parent === outer) break;
  }
}

export function clearRangeColor(range, root, property) {
  const doc = root.ownerDocument;
  const container = parentElement(range.commonAncestorContainer);
  const affected = new Set();
  for (let el = container; el && el !== root; el = el.parentElement) {
    if (el.style[property]) affected.add(el);
  }
  if (!range.collapsed) {
    for (const el of container.querySelectorAll("[style]")) {
      if (el.style[property] && range.intersectsNode(el)) affected.add(el);
    }
  }
  if (!affected.size) return false;

  let start, end;
  if (!range.collapsed) {
    start = doc.createComment("start");
    end = doc.createComment("end");
    const tail = range.cloneRange();
    tail.collapse(false);
    tail.insertNode(end);
    range.insertNode(start);
    splitBoundary(end, root, property);
    splitBoundary(start, root, property);
    range.setStartAfter(start);
    range.setEndBefore(end);
    // The start split creates new selected spans.
    for (const el of parentElement(range.commonAncestorContainer).querySelectorAll("span[style]")) {
      if (el.style[property] && range.intersectsNode(el)) affected.add(el);
    }
  }
  const targets = [...affected].filter((el) => range.intersectsNode(el));
  for (const el of targets) {
    el.style[property] = "";
    if (!el.getAttribute("style")) el.removeAttribute("style");
    if (start && el.tagName === "SPAN" && !el.attributes.length)
      el.replaceWith(...el.childNodes);
  }
  if (start) {
    range.setStartAfter(start);
    range.setEndBefore(end);
    start.remove();
    end.remove();
  }
  return true;
}
