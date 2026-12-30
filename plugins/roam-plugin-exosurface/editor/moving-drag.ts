// A block, or all that are selected, dragged by a handle on the page, with the mouse, a pen or a finger: what is lifted, the words at the pointer, the mark
// where it would go, and the page scrolling at its edges. Where it may go is moving.ts. The cursor stays where someone types.
import type { MenuPage } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { type Drop, dragging, dropAt } from "./moving.ts";
import { isColumns } from "./moving-ahead.ts";
import { withoutMarks } from "./word-marks.ts";

export interface DragOptions extends Pick<MenuPage, "blocks" | "newRef" | "move"> {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** What scrolls around it; null: the window. */
  readonly scroller: HTMLElement | null;
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
}
export interface Dragger {
  /** A press on the handle of one of `refs`: a drag of them all once it goes further than a slip of the hand, else `pressed`. */
  grab(event: PointerEvent, refs: readonly Ref[], pressed: () => void): void;
  /** The blocks are drawn anew: what is dragged may be gone, and the place under the pointer another. */
  redrawn(): void;
  /** Lets go without a drop. */
  cancel(): void;
}
/** How far a press may slip. */
const SLIP = 5;

export function openDragger({ box, scroller, frames, blocks, newRef, move }: DragOptions): Dragger {
  /** One that is folded away stands nowhere. */
  const rectOf = (ref: Ref) => {
    const frame = frames.get(ref);
    return frame?.checkVisibility() === true ? frame.getBoundingClientRect() : undefined;
  };
  const overPage = (name: string) => {
    const element = document.createElement("div");
    element.className = name;
    element.popover = "manual";
    element.ariaHidden = "true";
    return element;
  };
  const [ghost, mark] = [overPage("ghost"), overPage("dropmark")];
  let drag: { readonly end: () => void; look: boolean } | undefined;

  return {
    grab(event, refs, pressed) {
      if (event.button !== 0 || drag) return;
      const { pointerId, clientX, clientY } = event;
      let at = { x: clientX, y: clientY };
      let isOn = false;
      let isDown = true;
      let turn = 0;
      let drop: Drop | undefined;
      let lifted: readonly HTMLElement[] = [];
      const life = new AbortController();
      const { signal } = life;
      const look = () => {
        ghost.style.left = `${String(at.x + 12)}px`;
        ghost.style.top = `${String(at.y + 8)}px`;
        // Unseen, the lines have no place to drop it at.
        drop = !box.checkVisibility() ? undefined : dropAt({ blocks: blocks(), refs }, { rectOf, page: box.getBoundingClientRect(), wide: innerWidth > 640 }, at);
        if (drop === undefined) {
          end();
          return;
        }
        for (const [side, length] of Object.entries(drop.mark)) mark.style.setProperty(side, `${String(length)}px`);
      };
      const lift = () => {
        for (const one of lifted) one.classList.remove("lift");
        lifted = dragging({ blocks: blocks(), refs }).flatMap((one) => frames.get(one.ref) ?? []);
        for (const one of lifted) one.classList.add("lift");
      };
      const tick = () => {
        const { top, bottom } = scroller?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
        const by = at.y < Math.max(0, top) + 60 ? -10 : at.y > Math.min(innerHeight, bottom) - 50 ? 10 : 0;
        if (by !== 0) (scroller ?? window).scrollBy(0, by);
        if (drag?.look) lift();
        if (by !== 0 || drag?.look || !box.checkVisibility()) look();
        if (!drag) return;
        drag.look = false;
        turn = requestAnimationFrame(tick);
      };
      const start = () => {
        isOn = true;
        // The handle may be moved by what others do meanwhile, and would lose the pointer.
        box.setPointerCapture(pointerId);
        box.classList.add("dragging");
        const [ref = ""] = refs;
        ghost.textContent = refs.length > 1 ? `${String(refs.length)} blocks` : blocks().some((one) => one.ref === ref && isColumns(one)) ? "Columns" : saidBy(frames.get(ref)) || "Block";
        box.after(mark, ghost);
        mark.showPopover();
        ghost.showPopover();
        lift();
        turn = requestAnimationFrame(tick);
      };
      const end = () => {
        life.abort();
        cancelAnimationFrame(turn);
        drag = undefined;
        if (!isOn) return;
        box.classList.remove("dragging");
        for (const one of lifted) one.classList.remove("lift");
        mark.remove();
        ghost.remove();
        // The browser makes a click of it where the pointer is let go, which after Escape is later.
        const over = new AbortController();
        addEventListener("click", (click) => { click.stopPropagation(); }, { capture: true, signal: over.signal });
        const isUp = () => {
          setTimeout(() => { over.abort(); });
          // That click comes before the next press or key, whose own click is the person's. The timer may come later than that.
          for (const name of ["pointerdown", "keydown"]) addEventListener(name, () => { over.abort(); }, { capture: true, signal: over.signal });
        };
        if (!isDown) isUp();
        else for (const name of ["pointerup", "pointercancel"] as const) addEventListener(name, (up) => { if (up.pointerId === pointerId) isUp(); }, { capture: true, signal: over.signal });
      };
      drag = { end, look: false };
      addEventListener("pointermove", (moved) => {
        if (moved.pointerId !== pointerId) return;
        at = { x: moved.clientX, y: moved.clientY };
        if (!isOn && Math.hypot(at.x - clientX, at.y - clientY) < SLIP) return;
        if (!isOn) start();
        look();
      }, { signal });
      addEventListener("pointerup", (up) => {
        if (up.pointerId !== pointerId) return;
        isDown = false;
        // What is drawn may have changed since the pointer moved last.
        if (isOn) look();
        const edits = isOn ? drop?.edits(newRef) ?? [] : [];
        end();
        if (edits.length > 0) move(refs, edits);
        else if (!isOn) pressed();
      }, { signal });
      document.addEventListener("scroll", () => { if (drag) drag.look = true; }, { capture: true, signal });
      addEventListener("pointercancel", (cancel) => {
        if (cancel.pointerId !== pointerId) return;
        isDown = false;
        end();
      }, { signal });
      addEventListener("keydown", (key) => {
        if (key.key !== "Escape") return;
        key.preventDefault();
        key.stopPropagation();
        end();
      }, { capture: true, signal });
    },
    redrawn() { if (drag) drag.look = true; },
    cancel() { drag?.end(); },
  };
}

/** A line in short: its time, words, amount and tick. A moved heading is named alone, without its section. */
function saidBy(frame: (HTMLElement & { readonly p?: { readonly t: HTMLElement; readonly when: HTMLInputElement; readonly val: HTMLInputElement; readonly ck: HTMLInputElement } }) | undefined): string {
  if (!frame?.p) return "";
  const { t, when, val, ck } = frame.p;
  return [when.hidden ? "" : when.value, withoutMarks(t.textContent).trim(), val.hidden ? "" : val.value, ck.hidden ? "" : ck.checked ? "(done)" : "(to do)"].filter((part) => part !== "").join(" ");
}
