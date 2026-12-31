// One drag with a pointer on the page, whatever it does: from a press, once it goes further than a slip of the hand, until it is let go
// or broken off. The page scrolls at its edges, Escape breaks off, and the click that the browser makes of its end reaches nobody.

export interface Point {
  readonly x: number;
  readonly y: number;
}
interface DragSteps {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** What scrolls around it; null: the window. */
  readonly scroller: HTMLElement | null;
  /** It went further than a slip of the hand. */
  readonly begins: () => void;
  /** The pointer is there now, or something else is under it. */
  readonly look: (at: Point) => void;
  /** Before a look: the page was scrolled or drawn anew. */
  readonly renewed?: () => void;
  /** Whether the page scrolls by this now that the pointer is near its edge; without it, it always does. */
  readonly scrolls?: (at: Point, by: number) => boolean;
  /** It is over, after its last look. `how`: by the person's hand, by Escape, or by anything else. */
  readonly ends: (how: DragEnd) => void;
  /** Instead of all that: a press that went no further. */
  readonly pressed?: () => void;
}
type DragEnd = "let go" | "escaped" | "broken off";
export interface Drag {
  /** The page was drawn anew: what is under the pointer may be another. */
  redrawn(): void;
  /** Breaks it off. */
  cancel(): void;
}
/** How far a press may slip. */
const SLIP = 5;

/** Follows the pointer of this press. */
export function followDrag({ pointerId, clientX, clientY }: PointerEvent, { box, scroller, begins, look, renewed, scrolls = () => true, ends, pressed }: DragSteps): Drag {
  let at: Point = { x: clientX, y: clientY };
  let isOn = false;
  let isOver = false;
  let isDown = true;
  let isRenewed = false;
  let turn = 0;
  const life = new AbortController();
  const { signal } = life;
  const tick = () => {
    const { top, bottom } = scroller?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
    const near = at.y < Math.max(0, top) + 60 ? -10 : at.y > Math.min(innerHeight, bottom) - 50 ? 10 : 0;
    const by = near !== 0 && scrolls(at, near) ? near : 0;
    if (by !== 0) (scroller ?? window).scrollBy(0, by);
    if (isRenewed) renewed?.();
    if (by !== 0 || isRenewed || !box.checkVisibility()) look(at);
    if (isOver) return;
    isRenewed = false;
    turn = requestAnimationFrame(tick);
  };
  const start = () => {
    isOn = true;
    // What was pressed may be moved by what others do meanwhile, and would lose the pointer.
    box.setPointerCapture(pointerId);
    begins();
    turn = requestAnimationFrame(tick);
  };
  const end = (how: DragEnd) => {
    if (isOver) return;
    isOver = true;
    life.abort();
    cancelAnimationFrame(turn);
    if (isOn) swallowClick();
    ends(how);
  };
  /** The browser makes a click of it where the pointer is let go, which after Escape is later. */
  const swallowClick = () => {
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
  addEventListener("pointermove", (moved) => {
    if (moved.pointerId !== pointerId) return;
    // Let go where the page did not hear it.
    if (moved.pointerType === "mouse" && moved.buttons === 0) {
      isDown = false;
      end("broken off");
      return;
    }
    at = { x: moved.clientX, y: moved.clientY };
    if (!isOn && Math.hypot(at.x - clientX, at.y - clientY) < SLIP) return;
    if (!isOn) start();
    look(at);
  }, { signal });
  addEventListener("pointerup", (up) => {
    if (up.pointerId !== pointerId) return;
    isDown = false;
    // What is drawn may have changed since the pointer moved last.
    if (isOn) look(at);
    end("let go");
    if (!isOn) pressed?.();
  }, { signal });
  document.addEventListener("scroll", () => { isRenewed = true; }, { capture: true, signal });
  addEventListener("pointercancel", (cancel) => {
    if (cancel.pointerId !== pointerId) return;
    isDown = false;
    end("broken off");
  }, { signal });
  addEventListener("keydown", (key) => {
    if (key.key !== "Escape") return;
    key.preventDefault();
    key.stopPropagation();
    end("escaped");
  }, { capture: true, signal });
  return {
    redrawn() { isRenewed = true; },
    cancel() { end("broken off"); },
  };
}

/** An element that shows over the page while a drag goes on, and is no part of it. */
export function overPage(name: string): HTMLElement {
  const element = document.createElement("div");
  element.className = name;
  element.popover = "manual";
  element.ariaHidden = "true";
  return element;
}
