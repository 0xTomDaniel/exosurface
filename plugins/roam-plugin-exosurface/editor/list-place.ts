// Where a list stands that opens at a line: a block's menu, the slash list.

/** The greatest height of a list, in which the menu of a line shows whole, and the air between it, what it belongs to and the edge of the window. */
const MOST = 400;
const AIR = 4;

/** From where to where the window shows the page: less than its height while the keyboard of a phone is up. Zoomed in with two fingers, the whole of it. */
function sight(): { readonly from: number; readonly to: number } {
  const seen = visualViewport;
  return seen && seen.scale <= 1 ? { from: seen.offsetTop, to: seen.offsetTop + seen.height } : { from: 0, to: innerHeight };
}

/**
 * Keeps `list`, which shows already, at `by` until the answer is called, `aside` from the right edge at least: under it, or
 * above it where only there is room for the whole list. With room in neither it takes the larger and scrolls in itself. Should
 * it get lower then, the item that the keys are at, `marked`, stays in sight.
 */
export function keepAt(list: HTMLElement, by: HTMLElement, aside: number, marked: () => Element | undefined): () => void {
  const place = () => {
    const { left, top, bottom } = by.getBoundingClientRect(), { from, to } = sight();
    // Its whole height, also while it is held lower: a list that was scrolled stays where it is.
    const high = Math.min(MOST, list.scrollHeight + list.offsetHeight - list.clientHeight);
    const [above, below] = [top - from - 2 * AIR, to - bottom - 2 * AIR];
    const isAbove = high > below && above > below;
    const height = Math.min(high, isAbove ? above : below);
    list.style.maxHeight = `${String(height)}px`;
    list.style.left = `${String(Math.max(6, Math.min(left, innerWidth - list.offsetWidth - aside)))}px`;
    list.style.top = `${String(isAbove ? top - height - AIR : bottom + AIR)}px`;
  };
  const isSeen = (one: Element) => one.getBoundingClientRect().bottom <= list.getBoundingClientRect().bottom;
  // The browser tells of a scroll with its next frame, so an arrow key may have scrolled the list at a height it has no more.
  const again = () => {
    const one = marked(), wasSeen = one !== undefined && isSeen(one);
    place();
    // One that a finger had drawn out of sight stays there.
    if (wasSeen && !isSeen(one)) one.scrollIntoView({ block: "nearest" });
  };
  place();
  const life = new AbortController(), { signal } = life;
  document.addEventListener("scroll", again, { capture: true, signal });
  for (const change of ["resize", "scroll"]) visualViewport?.addEventListener(change, again, { signal });
  return () => { life.abort(); };
}
