// Blocks selected by a drag over them with the mouse: a rectangle from where it began to the pointer, and the blocks at the heights it
// reaches, from the first to the last, in the one selection there is (keeping-several.ts). Where such a drag may begin its caller knows.
//
// A move of the pointer costs the same on a surface of any size: it looks at what is under the pointer. Only where no block is, in the
// room between two or beyond the last, it halves its way to the nearest. What stands where is read at a press and after a draw.
import type { MenuBlock } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { isColumns, onPage } from "./moving-ahead.ts";
import { type Drag, followDrag, overPage, type Point } from "./pointer-drag.ts";

export interface DragOverOptions {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** What scrolls around it; null: the window. */
  readonly scroller: HTMLElement | null;
  /** The blocks' drawn frames, those of columns too. */
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
  /** The surface as shown now, in reading order. */
  readonly blocks: () => readonly MenuBlock[];
  /** Selects the blocks from one to the other. */
  readonly choose: (one: Ref, other: Ref) => void;
  /** Selects none. */
  readonly none: () => void;
}
export interface DragOver {
  /** A press of the mouse: it selects once it goes further than a slip of the hand. Until then, and without that, it is a press like any other. */
  begin(event: PointerEvent): void;
  /** The blocks are drawn anew: some may be gone, new or elsewhere. */
  redrawn(): void;
  /** Ends it where it is. */
  cancel(): void;
}
/** Up or down the page. */
type Way = -1 | 1;
/** What is drawn where: the elements a person sees, from the top, in the page's box and in each column. */
interface Standing {
  readonly rows: ReadonlyMap<Element, readonly HTMLElement[]>;
  /** The place of each among those beside it. */
  readonly nth: ReadonlyMap<Element, number>;
  /** Those that can be selected by themselves: the blocks on the surface itself and in its columns. */
  readonly refs: ReadonlyMap<Element, Ref>;
  /** The sets of columns. */
  readonly sets: ReadonlyMap<Element, Ref>;
  /** Where each of the surface's blocks comes in reading order, and what it stands in. */
  readonly order: ReadonlyMap<Ref, { readonly at: number; readonly parent: Ref | null }>;
}
/** Where the drag began, by the blocks there, which may move: at one, or between the one above and the one below. */
interface Start {
  readonly above: Ref | undefined;
  readonly below: Ref | undefined;
  /** The column it began in. */
  readonly column: Ref | null;
  /** The block that the place is told from, and how far that is from its corner. */
  readonly from: Ref | undefined;
  readonly off: Point;
}

/** Inside a block's round corners. */
const INSIDE = 8;
/** Right of a column up to the middle of the room between two (page.css) is still at that column, as for what is dragged there (moving.ts). */
const BESIDE_COLUMN = 22;

export function openDragOver({ box, scroller, frames, blocks, choose, none }: DragOverOptions): DragOver {
  const rectangle = overPage("reach");
  let drag: Drag | undefined;
  /** The blocks were drawn anew since the last look. */
  let isDrawn = false;

  const read = (): Standing => {
    const shown = blocks();
    const [rows, nth, refs, sets] = [new Map<Element, readonly HTMLElement[]>(), new Map<Element, number>(), new Map<Element, Ref>(), new Map<Element, Ref>()];
    const holds = (holder: HTMLElement) => {
      const seen = [...holder.children].filter((one): one is HTMLElement => one instanceof HTMLElement && one.checkVisibility());
      rows.set(holder, seen);
      for (const [n, one] of seen.entries()) nth.set(one, n);
    };
    holds(box);
    const setRefs = new Set<Ref | null>(shown.filter(isColumns).map(({ ref }) => ref));
    const there = onPage(shown);
    for (const { ref, parent } of shown) {
      const frame = there.has(ref) ? frames.get(ref) : undefined;
      if (frame?.checkVisibility() !== true) continue;
      if (setRefs.has(ref)) sets.set(frame, ref);
      else if (setRefs.has(parent)) holds(frame);
      else refs.set(frame, ref);
    }
    return { rows, nth, refs, sets, order: new Map(shown.map(({ ref, parent }, at) => [ref, { at, parent }])) };
  };

  /** Side by side, the column at `x`; below each other, the first one that way. */
  const columnIn = (now: Standing, set: Element, x: number, way: Way): Element | undefined => {
    const columns = [...set.children].filter((one) => now.rows.has(one)).map((one) => ({ one, rect: one.getBoundingClientRect() }));
    const [first, second] = columns;
    if (first && second && second.rect.top >= first.rect.bottom) return columns.at(way === 1 ? 0 : -1)?.one;
    return (columns.find(({ rect }) => x < rect.right + BESIDE_COLUMN) ?? columns.at(-1))?.one;
  };
  /** The first block from the place `n` in `holder` on, that way; behind the end of a column, below or above the set. */
  const next = (now: Standing, holder: Element, n: number, x: number, way: Way): Ref | undefined => {
    const all = now.rows.get(holder) ?? [];
    for (let one = all[n]; one; one = all[(n += way)]) {
      const ref = now.refs.get(one);
      if (ref !== undefined) return ref;
      const column = now.sets.has(one) ? columnIn(now, one, x, way) : undefined;
      if (column) return next(now, column, way === 1 ? 0 : (now.rows.get(column)?.length ?? 0) - 1, x, way);
    }
    const set = holder === box ? undefined : now.nth.get(holder.parentElement ?? box);
    return set === undefined ? undefined : next(now, box, set + way, x, way);
  };
  /** The block at that place in its column, else the next one that way; and the column. */
  const blockAt = (now: Standing, { x, y }: Point, way: Way): { readonly ref: Ref | undefined; readonly column: Ref | null } => {
    const hit = document.elementsFromPoint(x, y);
    const on = hit.find((one) => now.refs.has(one));
    if (on) return { ref: now.refs.get(on), column: null };
    const set = hit.find((one) => now.sets.has(one));
    const holder = hit.find((one) => one !== box && now.rows.has(one)) ?? (set && columnIn(now, set, x, way)) ?? box;
    const all = now.rows.get(holder) ?? [];
    let [low, high] = [0, all.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((all[middle]?.getBoundingClientRect().bottom ?? 0) > y) high = middle;
      else low = middle + 1;
    }
    // `low` is the first that ends below the place: it may be there, beside `x` or as something of the page's own.
    const isThere = (all[low]?.getBoundingClientRect().top ?? Infinity) <= y;
    return { ref: next(now, holder, way === 1 || isThere ? low : low - 1, x, way), column: holder === box ? null : (holder as HTMLElement).dataset["id"] ?? null };
  };
  /** That place of the screen, or the nearest one that is over the lines and in view. */
  const onLines = (now: Standing, { x, y }: Point): Point => {
    const { left, right } = (now.rows.get(box)?.[0] ?? box).getBoundingClientRect();
    const { top, bottom } = scroller?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
    return { x: Math.max(left + INSIDE, Math.min(x, right - INSIDE, innerWidth - 1)), y: Math.max(top, 0, Math.min(y, bottom - 1, innerHeight - 1)) };
  };
  const cornerOf = (ref: Ref | undefined): Point => {
    const { left: x, top: y } = (ref === undefined ? undefined : frames.get(ref))?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return { x, y };
  };
  const startAt = (from: Ref | undefined, at: Point) => {
    const corner = cornerOf(from);
    return { from, off: { x: at.x - corner.x, y: at.y - corner.y } };
  };
  /** The same start once other blocks are drawn: where its own are gone it is between those that were around them. */
  const stillFrom = (start: Start, was: Standing, now: Standing, at: Point): Start => {
    const there = new Set(now.refs.values());
    const order = [...was.order.keys()];
    const left = (ref: Ref | undefined, way: Way) => {
      let n = ref === undefined ? -1 : order.indexOf(ref);
      while (order[n] !== undefined && !there.has(order[n] ?? "")) n += way;
      return order[n];
    };
    const [above, below] = [left(start.above, -1), left(start.below, 1)];
    const from = below ?? above;
    return { above, below, column: start.column !== null && now.order.has(start.column) ? start.column : null, ...(from === start.from ? { from, off: start.off } : startAt(from, at)) };
  };
  /** From which block on a drag from `start` that way selects up to `to`; undefined: it has reached none yet. */
  const firstOf = (now: Standing, { above, below, column }: Start, to: Ref, way: Way): Ref | undefined => {
    const first = way === 1 ? above : below;
    if (above !== undefined && above === below) return first;
    const [from, end] = [first === undefined ? undefined : now.order.get(first), now.order.get(to)];
    if (first !== undefined && from && end && (way === 1 ? from.at >= end.at : from.at <= end.at)) return first;
    // Out of the room under a column's lines and into another column: from the line of its own that is there.
    return column === null || end?.parent === column ? undefined : [above, below].find((ref) => ref !== undefined && now.order.get(ref)?.parent === column);
  };
  /** The set of columns that both stand in, in different ones: they are selected as one. */
  const setAround = (now: Standing, one: Ref, other: Ref): Ref | undefined => {
    const columnOf = (ref: Ref) => now.order.get(ref)?.parent ?? ref;
    const [from, to] = [columnOf(one), columnOf(other)];
    const set = now.order.get(from)?.parent;
    return from !== to && set != null && set === now.order.get(to)?.parent ? set : undefined;
  };

  return {
    begin(event) {
      if (drag) return;
      const pressed = { x: event.clientX, y: event.clientY };
      isDrawn = false;
      let now = read();
      const place = onLines(now, pressed);
      const [up, down] = [blockAt(now, place, -1), blockAt(now, place, 1)];
      let start: Start = { above: up.ref, below: down.ref, column: up.column, ...startAt(down.ref ?? up.ref, pressed) };
      if (start.from === undefined) return;
      /** Where it began, on the screen as it is now. */
      let began: Point = pressed;
      const life = new AbortController();
      // Else the browser selects the words the pointer goes over. Refused from the press on: once a press has put the cursor in a line,
      // WebKit asks no more. The click of a press without a drag puts it there (live-page.ts, pressBeside). A press that is to select
      // words, a second one or one with Shift, does.
      let refuses = false;
      addEventListener("mousedown", ({ detail, shiftKey }) => { refuses = detail === 1 && !shiftKey; }, { capture: true, signal: life.signal });
      addEventListener("pointermove", () => { refuses = true; }, { capture: true, signal: life.signal });
      addEventListener("selectstart", (selects) => { if (refuses) selects.preventDefault(); }, { capture: true, signal: life.signal });
      drag = followDrag(event, {
        box, scroller,
        // Not where it only began near the edge.
        scrolls: (at, by) => (by < 0 ? at.y < pressed.y : at.y > pressed.y),
        begins() {
          // The next key is for the blocks, not for a line.
          getSelection()?.removeAllRanges();
          if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
          box.after(rectangle);
          rectangle.showPopover();
        },
        look(at) {
          if (!box.checkVisibility()) {
            drag?.cancel();
            return;
          }
          if (isDrawn) {
            isDrawn = false;
            const was = now;
            now = read();
            start = stillFrom(start, was, now, began);
          }
          const corner = cornerOf(start.from);
          began = { x: corner.x + start.off.x, y: corner.y + start.off.y };
          const sides = { left: Math.min(began.x, at.x), top: Math.min(began.y, at.y), width: Math.abs(at.x - began.x), height: Math.abs(at.y - began.y) };
          for (const [side, length] of Object.entries(sides)) rectangle.style.setProperty(side, `${String(length)}px`);
          // Back from the pointer to where it began.
          const way = at.y < began.y ? 1 : -1;
          const { ref: to } = blockAt(now, onLines(now, at), way);
          const from = to === undefined ? undefined : firstOf(now, start, to, way);
          if (from === undefined || to === undefined) {
            none();
            return;
          }
          const set = setAround(now, from, to);
          choose(set ?? from, set ?? to);
        },
        ends(how) {
          life.abort();
          drag = undefined;
          rectangle.remove();
          if (how === "escaped") none();
        },
      });
    },
    redrawn() {
      isDrawn = true;
      drag?.redrawn();
    },
    cancel() { drag?.cancel(); },
  };
}
