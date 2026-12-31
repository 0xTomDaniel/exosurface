// Exo's cursor over the lines: at the end of the words of the block Exo reads or writes, faded at the last one while it rests
// or its model is silent. It is no part of a block, and moves neither a line nor the person's cursor or page. Look and rules are the prototype's.
import type { Ref } from "./blocks.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import type { Folds } from "./folds.ts";

/** Longer after its last words Exo writes no more: it reads on, or rests. */
const WRITES_MS = 20_000;
/** Between the words and the side of their table, in pixels, once Find has scrolled it. */
const ROOM = 24;

type Seen = Pick<ExoOnSurface, "at" | "working"> & { /** Exo's model has sent nothing for too long. */ readonly isSilent: boolean };
export interface ExoCursor {
  show(now: Seen): void;
  /** Exo's words are being drawn in that block: the cursor is at the last letter there. null: they all are. */
  ink(ref: Ref | null): void;
  /** Scrolls the page until the cursor is in the middle of the window. */
  find(): void;
  close(): void;
}

/** `cursor`: the element to place, with a span for its words. `scroller`: what scrolls the lines. `out`: told whether it is out of view. `folds`: what the person folded, once the page is there; in a fold there is no cursor, and Find opens it. */
export function openExoCursor({ box, scroller, cursor, says, out, folds }: { readonly box: HTMLElement; readonly scroller: HTMLElement | Window; readonly cursor: HTMLElement; readonly says: Readonly<Record<"reads" | "is", string>>; readonly out: (isOut: boolean) => void; readonly folds: () => Pick<Folds, "hides" | "open"> | undefined }): ExoCursor {
  let now: Seen = { at: null, working: false, isSilent: false };
  let inked: Ref | null = null;
  let frame = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const label = cursor.querySelector("span");
  const refNow = () => inked ?? now.at?.ref;
  const line = () => {
    const ref = refNow();
    const block = ref === undefined ? null : box.querySelector(`.b:not(.unseen)[data-id="${CSS.escape(ref)}"]`);
    // A step's and a row's stand deeper than a line's; those of the blocks inside it are not its own.
    const words = [...(block?.querySelectorAll<HTMLElement>(".txt") ?? [])].find((one) => one.closest(".b") === block);
    return words?.checkVisibility() ? words : null;
  };
  const doing = (): "writing" | "reading" | "idle" => {
    clearTimeout(later);
    if (inked !== null) return "writing";
    if (now.isSilent) return "idle";
    const left = now.at?.doing === "writing" ? Date.parse(now.at.since) + WRITES_MS - Date.now() : 0;
    if (left > 0) later = setTimeout(soon, left);
    return left > 0 ? "writing" : now.working ? "reading" : "idle";
  };
  const place = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    const words = line();
    cursor.hidden = words === null;
    if (words === null) {
      const ref = refNow();
      out(ref !== undefined && folds()?.hides(ref) === true);
      return;
    }
    const { left, top, height } = endOf(words);
    // Beside what a wide table shows of itself, where the cursor would stand over other words.
    const table = words.closest(".scroll")?.getBoundingClientRect();
    const isAside = table !== undefined && (left < table.left || left > table.right);
    cursor.hidden = isAside;
    const is = doing(), said = is === "reading" ? says.reads : says.is;
    if (label && label.textContent !== said) label.textContent = said;
    cursor.className = `exo-cursor ${is}${inked === null ? "" : " ink"}`;
    const page = (cursor.offsetParent ?? document.documentElement).getBoundingClientRect();
    Object.assign(cursor.style, { left: `${String(left + 1 - page.left)}px`, top: `${String(top - page.top)}px`, height: `${String(height)}px` });
    // The line's marks begin where its words must end.
    cursor.classList.toggle("up", left + (label?.offsetWidth ?? 0) + 8 > words.getBoundingClientRect().right);
    const bar = box.parentElement?.querySelector(".exo-bar")?.getBoundingClientRect().bottom ?? 0;
    out(isAside || top + height <= bar || top >= innerHeight);
  };
  /** Once for all that changes before the page is drawn. */
  const soon = () => { frame ||= requestAnimationFrame(place); };
  const sizes = new ResizeObserver(soon);
  sizes.observe(box);
  // What stands above the lines moves them as it grows, and changes nothing in them.
  if (box.parentElement) sizes.observe(box.parentElement);
  const drawn = new MutationObserver(soon);
  drawn.observe(box, { subtree: true, childList: true, characterData: true, attributeFilter: ["hidden", "class"] });
  scroller.addEventListener("scroll", soon, { passive: true });
  // A wide table scrolls by itself, and tells only those that listen on the way down.
  box.addEventListener("scroll", soon, { passive: true, capture: true });
  window.addEventListener("resize", soon);
  return {
    show(next) {
      now = next;
      soon();
    },
    ink(ref) {
      inked = ref;
      place();
    },
    find() {
      const ref = refNow();
      if (ref !== undefined) folds()?.open([ref]);
      const words = line();
      if (words === null) return;
      const table = words.closest(".scroll");
      const shown = table?.getBoundingClientRect(), { left: end } = endOf(words);
      // Sideways to all of the words, or to the end of those that are wider than the table.
      if (shown && (end < shown.left || end > shown.right)) table?.scrollBy({ left: Math.max(words.getBoundingClientRect().left - shown.left - ROOM, end - shown.right + ROOM), behavior: "instant" });
      // Not to the element, which may be on its way there still.
      const { top, height } = endOf(words);
      scroller.scrollBy({ top: top + height / 2 - innerHeight / 2, behavior: "instant" });
      place();
    },
    close() {
      cancelAnimationFrame(frame);
      clearTimeout(later);
      sizes.disconnect();
      drawn.disconnect();
      scroller.removeEventListener("scroll", soon);
      box.removeEventListener("scroll", soon, { capture: true });
      window.removeEventListener("resize", soon);
    },
  };
}

/** After the last letter of a line, or where its first one would be. What stands in a `.vh` is not seen yet, and a mark of its look (`.mk`) not at all. */
function endOf(words: HTMLElement): Pick<DOMRect, "left" | "top" | "height"> {
  const texts = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
  let last: Node | null = null;
  while (texts.nextNode()) if (texts.currentNode.textContent && !texts.currentNode.parentElement?.closest(".vh, .mk")) last = texts.currentNode;
  if (last?.textContent) {
    const { length } = last.textContent;
    const letter = document.createRange();
    letter.setStart(last, length - 1);
    letter.setEnd(last, length);
    const at = [...letter.getClientRects()].at(-1);
    if (at) return { left: at.right, top: at.top, height: at.height };
  }
  const { left, top } = words.getBoundingClientRect();
  return { left, top, height: parseFloat(getComputedStyle(words).lineHeight) || 24 };
}
