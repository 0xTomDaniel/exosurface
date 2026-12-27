/**
 * Puts `wanted`, and nothing else, into `parent` in that order. `still` never leaves its place in the document, not even
 * for a moment: the others are moved around it. So a person typing in it keeps focus, caret and a word being composed.
 */
export function orderAround(parent: Node, wanted: readonly Node[], still: Node | null): void {
  const kept = new Set(wanted);
  for (const node of [...parent.childNodes]) if (!kept.has(node)) node.remove();
  const at = still?.parentNode === parent ? wanted.indexOf(still) : -1;
  if (still !== null && at >= 0) {
    fill(parent, wanted.slice(0, at), parent.firstChild);
    fill(parent, wanted.slice(at + 1), still.nextSibling);
  } else fill(parent, wanted, parent.firstChild);
}

function fill(parent: Node, nodes: readonly Node[], from: Node | null): void {
  let next = from;
  for (const node of nodes) {
    if (node === next) next = next.nextSibling;
    else parent.insertBefore(node, next);
  }
}
