// What a page with a surface on it says, its content apart from its controls, for the demos that say what a person reads there.

export interface PageWords {
  /** What the surface's blocks say, in order. */
  readonly content: readonly string[];
  /** The surface's title. */
  readonly title: readonly string[];
  /** What the bar above the blocks and the foot under them tell, but for the names of their buttons. */
  readonly told: readonly string[];
  /** The names of the surface's buttons, and what the marks, the comments and Exo's cursor beside its blocks say. */
  readonly controls: readonly string[];
  /** On the surface, and none of these: nothing of the surface's own is. */
  readonly other: readonly string[];
  /** On the page beside the surface: Pi Roam's own and the sidebar's. */
  readonly outside: readonly string[];
}

/**
 * In the page: a function that answers its `PageWords`. Where a word stands says what it is, not what it says: a block is a
 * `.b`, what Exo drew in it a `.viz`, and a button there is Exo's own, so it is content.
 */
export const PAGE_WORDS = `() => {
  const said = { content: [], title: [], told: [], controls: [], other: [], outside: [] };
  const kindOf = (one, within) =>
    one.matches(".exo-editor") ? "other"
      : within === "outside" ? within
      : one.matches(".viz, .b") ? "content"
      : one.matches(".exo-did, .sug, .exo-cursor, .marks, .folds, .batch, .went, .thread") ? "controls"
      : one.matches("button") && one.closest(".viz") === null && one.getRootNode() === document ? "controls"
      : one.matches(".exo-bar, .foot") ? "told"
      : one.matches(".surface-name") ? "title"
      : within;
  let last;
  const read = (node, within) => {
    if (node.nodeType === 3) {
      const words = node.data.trim();
      if (words === "" || !node.parentElement?.checkVisibility({ visibilityProperty: true })) return;
      // Letters of one line may stand in several pieces.
      if (last === node.parentElement) said[within].push(said[within].pop() + node.data.trimEnd());
      else said[within].push(words);
      last = node.parentElement;
    } else if (node.nodeType === 1 && !["STYLE", "SCRIPT", "NOSCRIPT"].includes(node.nodeName)) {
      const kind = kindOf(node, within);
      for (const one of [...(node.shadowRoot?.childNodes ?? []), ...node.childNodes]) read(one, kind);
    }
  };
  read(document.body, "outside");
  return said;
}`;
