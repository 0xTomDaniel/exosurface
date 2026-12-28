// Keeps what the person sees in its place on the screen while the page is drawn anew.

/** At the very top of the page, with the cursor in no line, value or comment: what comes above the lines pushes them down, or the title would go under Exo's bar. `untyped`: as in `steady`, no line yet. */
export function isAtTop(scroller: HTMLElement | null, untyped?: Element): boolean {
  const cursor = document.activeElement?.closest(".sheet :is(.txt, .when, .val, textarea)");
  return (scroller ?? document.documentElement).scrollTop < 1 && (!cursor || untyped?.contains(cursor) === true);
}

/**
 * Draws, then scrolls by as much as the line the person is in has moved; where they are in none in sight, the first block in
 * sight. A page too short to scroll that far gets the room for it below its last block. `untyped`: an empty line that goes below
 * what comes, and holds nothing. `hangs`: where the page is too near its top to scroll that far, it gets the room above its first
 * block, until as much comes there or `giveRoom`.
 */
export function steady(box: HTMLElement, scroller: HTMLElement | null, draw: () => void, untyped?: Element, hangs = false): void {
  const scrolled = scroller ?? document.documentElement;
  const [top, bottom] = scroller ? [scroller.getBoundingClientRect().top, scroller.getBoundingClientRect().bottom] : [0, innerHeight];
  const inSight = (one: Element) => {
    const at = one.getBoundingClientRect();
    return at.bottom > top && at.top < bottom;
  };
  const line = box.contains(document.activeElement) && untyped?.contains(document.activeElement) !== true ? document.activeElement : null;
  const kept = line !== null && inSight(line) ? line : [...box.querySelectorAll(".b")].find((one) => one !== untyped && inSight(one));
  const before = kept?.getBoundingClientRect().top ?? 0;
  // The browser's own way of doing this would add to ours.
  scrolled.style.overflowAnchor = "none";
  draw();
  if (kept?.isConnected === true) {
    let moved = kept.getBoundingClientRect().top - before;
    const room = roomAbove(box);
    const wanted = moved > 0 ? Math.max(0, room - moved) : room + (hangs ? Math.max(0, -moved - scrolled.scrollTop) : 0);
    if (wanted !== room) {
      box.style.marginTop = `${String(wanted)}px`;
      moved += wanted - room;
    }
    const { bottom: end, height } = box.getBoundingClientRect();
    if (moved > 0 && end - moved < bottom) box.style.minHeight = `${String(height + bottom - (end - moved))}px`;
    scrolled.scrollTop += moved;
  }
  requestAnimationFrame(() => requestAnimationFrame(() => { scrolled.style.overflowAnchor = ""; }));
}

const roomAbove = (box: HTMLElement): number => Number.parseFloat(box.style.marginTop) || 0;
/** Whether `steady` left room above the first block. */
export const hasRoom = (box: HTMLElement): boolean => roomAbove(box) > 0;
/** Takes that room away as far as the page is scrolled: no line moves. */
export function giveRoom(box: HTMLElement, scroller: HTMLElement | null): void {
  const by = Math.min(roomAbove(box), (scroller ?? document.documentElement).scrollTop);
  if (by > 0) steady(box, scroller, () => { box.style.marginTop = `${String(roomAbove(box) - by)}px`; });
}
