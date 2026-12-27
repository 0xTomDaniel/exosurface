// Keeps what the person sees in its place on the screen while the page is drawn anew.

/**
 * Draws, then scrolls by as much as the line the person is in has moved; where they are in none in sight, the first block in
 * sight. A page too short to scroll that far gets the room for it below its last block.
 */
export function steady(box: HTMLElement, scroller: HTMLElement | null, draw: () => void): void {
  const scrolled = scroller ?? document.documentElement;
  const [top, bottom] = scroller ? [scroller.getBoundingClientRect().top, scroller.getBoundingClientRect().bottom] : [0, innerHeight];
  const inSight = (one: Element) => {
    const at = one.getBoundingClientRect();
    return at.bottom > top && at.top < bottom;
  };
  const line = box.contains(document.activeElement) ? document.activeElement : null;
  const kept = line !== null && inSight(line) ? line : [...box.querySelectorAll(".b")].find(inSight);
  const before = kept?.getBoundingClientRect().top ?? 0;
  // The browser's own way of doing this would add to ours.
  scrolled.style.overflowAnchor = "none";
  draw();
  if (kept?.isConnected === true) {
    const moved = kept.getBoundingClientRect().top - before;
    const { bottom: end, height } = box.getBoundingClientRect();
    if (moved > 0 && end - moved < bottom) box.style.minHeight = `${String(height + bottom - (end - moved))}px`;
    scrolled.scrollTop += moved;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { scrolled.style.overflowAnchor = ""; }));
}
