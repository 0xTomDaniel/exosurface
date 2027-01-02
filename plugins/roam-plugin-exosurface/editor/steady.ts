// Keeps what the person sees in its place on the screen while the page is drawn anew.

/** At the very top of the page, with the cursor in no line, value or comment: what comes above the lines pushes them down, or the title would go under Exo's bar. `untyped`: as in `steady`, no line yet. */
export function isAtTop(scroller: HTMLElement | null, untyped?: Element): boolean {
  const cursor = document.activeElement?.closest(".sheet :is(.txt, .when, .val, textarea)");
  return (scroller ?? document.documentElement).scrollTop < 1 && (!cursor || untyped?.contains(cursor) === true);
}

/**
 * Draws, then scrolls by as much as the line the person is in has moved; where they are in none in sight, the first block in
 * sight. A page too short to scroll that far gets the room for it below its last block. `untyped`: an empty line that goes below
 * what comes, and holds nothing. A block that is drawn anew, as a column left alone, is held by its words in the new frame.
 */
export function steady(box: HTMLElement, scroller: HTMLElement | null, draw: () => void, untyped?: Element): void {
  const scrolled = scroller ?? document.documentElement;
  const [top, bottom] = scroller ? [scroller.getBoundingClientRect().top, scroller.getBoundingClientRect().bottom] : [0, innerHeight];
  const inSight = (one: Element) => {
    const at = one.getBoundingClientRect();
    return at.bottom > top && at.top < bottom;
  };
  const line = box.contains(document.activeElement) && untyped?.contains(document.activeElement) !== true ? document.activeElement : null;
  const kept = line !== null && inSight(line) ? line : [...box.querySelectorAll(".b")].find((one) => one !== untyped && inSight(one));
  const before = kept?.getBoundingClientRect().top ?? 0;
  const block = kept?.closest<HTMLElement>(".b"), words = block?.querySelector(".txt")?.getBoundingClientRect().top;
  // The browser's own way of doing this would add to ours.
  scrolled.style.overflowAnchor = "none";
  draw();
  const anew = kept?.isConnected === false && words !== undefined ? box.querySelector(`.b[data-id="${CSS.escape(block?.dataset["id"] ?? "")}"] .txt`) : null;
  if (kept?.isConnected === true || anew) {
    const moved = anew ? anew.getBoundingClientRect().top - (words ?? 0) : (kept?.getBoundingClientRect().top ?? 0) - before;
    const { bottom: end, height } = box.getBoundingClientRect();
    if (moved > 0 && end - moved < bottom) box.style.minHeight = `${String(height + bottom - (end - moved))}px`;
    scrolled.scrollTop += moved;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { scrolled.style.overflowAnchor = ""; }));
}
