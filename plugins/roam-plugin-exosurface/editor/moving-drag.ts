// A block, or all that are selected, dragged by a handle on the page, with the mouse, a pen or a finger: what is lifted, the words at the pointer, the mark
// where it would go. How a drag goes on and ends is pointer-drag.ts, where it may go moving.ts. The cursor stays where someone types.
import type { MenuPage } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { type Drop, dragging, dropAt } from "./moving.ts";
import { isColumns } from "./moving-ahead.ts";
import { type Drag, followDrag, overPage } from "./pointer-drag.ts";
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

export function openDragger({ box, scroller, frames, blocks, newRef, move }: DragOptions): Dragger {
  /** One that is folded away stands nowhere. */
  const rectOf = (ref: Ref) => {
    const frame = frames.get(ref);
    return frame?.checkVisibility() === true ? frame.getBoundingClientRect() : undefined;
  };
  const [ghost, mark] = [overPage("ghost"), overPage("dropmark")];
  let drag: Drag | undefined;

  return {
    grab(event, refs, pressed) {
      if (event.button !== 0 || drag) return;
      let drop: Drop | undefined;
      let lifted: readonly HTMLElement[] = [];
      const lift = () => {
        for (const one of lifted) one.classList.remove("lift");
        lifted = dragging({ blocks: blocks(), refs }).flatMap((one) => frames.get(one.ref) ?? []);
        for (const one of lifted) one.classList.add("lift");
      };
      drag = followDrag(event, {
        box, scroller, pressed,
        begins() {
          box.classList.add("dragging");
          const [ref = ""] = refs;
          ghost.textContent = refs.length > 1 ? `${String(refs.length)} blocks` : blocks().some((one) => one.ref === ref && isColumns(one)) ? "Columns" : saidBy(frames.get(ref)) || "Block";
          box.after(mark, ghost);
          mark.showPopover();
          ghost.showPopover();
          lift();
        },
        look(at) {
          ghost.style.left = `${String(at.x + 12)}px`;
          ghost.style.top = `${String(at.y + 8)}px`;
          // Unseen, the lines have no place to drop it at.
          drop = !box.checkVisibility() ? undefined : dropAt({ blocks: blocks(), refs }, { rectOf, page: box.getBoundingClientRect(), wide: innerWidth > 640 }, at);
          if (drop === undefined) {
            drag?.cancel();
            return;
          }
          for (const [side, length] of Object.entries(drop.mark)) mark.style.setProperty(side, `${String(length)}px`);
        },
        renewed: lift,
        ends(how) {
          drag = undefined;
          box.classList.remove("dragging");
          for (const one of lifted) one.classList.remove("lift");
          mark.remove();
          ghost.remove();
          const edits = how === "let go" ? drop?.edits(newRef) ?? [] : [];
          if (edits.length > 0) move(refs, edits);
        },
      });
    },
    redrawn() { drag?.redrawn(); },
    cancel() { drag?.cancel(); },
  };
}

/** A line in short: its time, words, amount and tick. A moved heading is named alone, without its section. */
function saidBy(frame: (HTMLElement & { readonly p?: { readonly t: HTMLElement; readonly when: HTMLInputElement; readonly val: HTMLInputElement; readonly ck: HTMLInputElement } }) | undefined): string {
  if (!frame?.p) return "";
  const { t, when, val, ck } = frame.p;
  return [when.hidden ? "" : when.value, withoutMarks(t.textContent).trim(), val.hidden ? "" : val.value, ck.hidden ? "" : ck.checked ? "(done)" : "(to do)"].filter((part) => part !== "").join(" ");
}
