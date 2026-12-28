// Where a block may go on a surface: from the blocks in order, what is drawn where and the pointer's place, the one act that puts
// a dragged block there and the mark that shows the place; and one step up or down. Pure. No place is offered that the document
// would refuse.
import { headingLevel } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { MenuBlock } from "./block-menu.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import { isColumns, movingWith, sectionEndAt, staysIn } from "./moving-ahead.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

export type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;
export interface Dragged {
  /** The surface as shown, in reading order. */
  readonly blocks: readonly SurfaceBlock[];
  readonly ref: Ref;
}
export interface Drawn {
  /** Where a block, columns or a column stand; undefined: nowhere. */
  readonly rectOf: (ref: Ref) => Rect | undefined;
  /** Where all blocks stand. */
  readonly page: Rect;
  /** Columns stand side by side. Else they stand below each other, and no new one is made. */
  readonly wide: boolean;
}
export interface Drop {
  readonly mark: Pick<Rect, "left" | "top" | "width" | "height">;
  /** The edits of one act; none: it is there already. `newRef` makes a ref never used. */
  readonly edits: (newRef: () => Ref) => readonly Edit[];
}

const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const MOST_COLUMNS = 4;

/** What moves with the dragged block; empty: it is gone. */
export const dragging = ({ blocks, ref }: Dragged): readonly SurfaceBlock[] => movingWith(blocks, ref);

/** Where the block goes when it is let go at `x`, `y`; undefined: it is gone. */
export function dropAt({ blocks, ref }: Dragged, { rectOf, page, wide }: Drawn, { x, y }: { readonly x: number; readonly y: number }): Drop | undefined {
  const taken = new Set(movingWith(blocks, ref).map((block) => block.ref));
  if (taken.size === 0) return undefined;
  const under = (parent: Ref | null) => blocks.filter((block) => block.parent === parent && !taken.has(block.ref));
  const own = staysIn(blocks, ref);
  /** Columns stand at the full width alone, and what never leaves its drawing or card goes into none. */
  const full = own !== null || holdsColumns(blocks, taken);
  const right = (rect: Rect) => ({ left: rect.right + 4, top: rect.top, width: 3, height: rect.height });
  const move = (parent: Ref | null, before: Ref | null, one = ref): Edit => ({ do: "move", ref: one, parent, before });
  const column = (made: Ref, parent: Ref): Edit => ({ do: "insert", block: { ...COLUMN, ref: made }, words: { "": "" }, parent, before: null });
  const top = under(null);

  let parent = own;
  for (const columns of full ? [] : top.filter(isColumns)) {
    const rect = rectOf(columns.ref);
    if (rect === undefined || y < rect.top || y > rect.bottom) continue;
    const all = blocks.filter((block) => block.parent === columns.ref);
    if (wide && x > rect.right - 14 && all.length < MOST_COLUMNS)
      return {
        mark: right(rect),
        edits: (newRef) => {
          const made = newRef();
          return [column(made, columns.ref), move(made, null)];
        },
      };
    const over = all.find((one) => {
      const at = rectOf(one.ref);
      return at !== undefined && (wide ? x < at.right + 22 : y <= at.bottom);
    });
    parent = (over ?? all.at(-1))?.ref ?? null;
  }
  const beside = parent !== null || !wide || full ? undefined : top.find((one) => {
    const rect = rectOf(one.ref);
    return rect !== undefined && y >= rect.top && y <= rect.bottom && x > rect.right - 70 && !holdsColumns(blocks, new Set(movingWith(blocks, one.ref).map((block) => block.ref)));
  });
  const edge = beside && rectOf(beside.ref);
  if (beside && edge)
    return {
      mark: right(edge),
      edits: (newRef) => {
        const [columns, left, made] = [newRef(), newRef(), newRef()];
        // The line beside it first: a heading takes the dragged one along when that is in its section.
        return [{ do: "insert", block: { ...COLUMNS, ref: columns }, words: {}, parent: null, before: beside.ref }, column(left, columns), column(made, columns), move(left, null, beside.ref), move(made, null)];
      },
    };

  const lines = under(parent);
  const found = lines.findIndex((one) => {
    const rect = rectOf(one.ref);
    return rect !== undefined && y < rect.top + rect.height / 2;
  });
  const at = found < 0 ? lines.length : found;
  const rectAt = (n: number) => {
    const line = lines[n];
    return line && rectOf(line.ref);
  };
  // Behind a folded heading, below that.
  const [next, last] = [rectAt(at), lines.slice(0, at).flatMap(({ ref: one }) => rectOf(one) ?? []).at(-1)];
  const around = (parent === null ? undefined : rectOf(parent)) ?? page;
  const { left, width } = next ?? last ?? around;
  const before = lines[at]?.ref ?? null;
  return {
    // Between the two, and by the next one where comments are open between them.
    mark: { left, top: next ? (last ? Math.max((last.bottom + next.top) / 2, next.top - 4) : next.top) - 1 : last ? last.bottom : around.top, width, height: 3 },
    edits: () => (stands(blocks, taken, parent, before) ? [] : [move(parent, before)]),
  };
}

/** Whether those of `taken`, which stand together, stand under `parent` right before `before` as it is. */
function stands(blocks: readonly SurfaceBlock[], taken: ReadonlySet<Ref>, parent: Ref | null, before: Ref | null): boolean {
  const siblings = blocks.filter((block) => block.parent === parent);
  const last = siblings.findLastIndex(({ ref }) => taken.has(ref));
  return last >= 0 && (siblings[last + 1]?.ref ?? null) === before;
}
/** Whether any of `refs` is, or holds, columns. */
function holdsColumns(blocks: readonly SurfaceBlock[], refs: ReadonlySet<Ref>): boolean {
  const inside = new Set<Ref | null>(refs);
  return blocks.some((block) => {
    if (inside.has(block.parent)) inside.add(block.ref);
    return inside.has(block.ref) && isColumns(block);
  });
}

export type Way = "up" | "down";
/**
 * One step up or down among the blocks beside it; null: there is none. A line goes past one block. A heading takes its section past
 * a whole section, so that it lands in none of the lines of another. One of a kept group takes the group along, and nothing steps into
 * another group: it would be kept in it.
 */
export function step(blocks: readonly SurfaceBlock[], ref: Ref, way: Way): Edit | null {
  const block = blocks.find((one) => one.ref === ref);
  if (block === undefined) return null;
  const { parent } = block;
  const siblings = blocks.filter((one) => one.parent === parent);
  const taken = movingWith(blocks, ref);
  const from = siblings.findIndex((one) => one.ref === taken[0]?.ref);
  let to = way === "up" ? above(siblings, from) : below(siblings, from, from + taken.length);
  if (to === undefined) return null;
  const isInside = (n: number) => groupAt(siblings[n]) !== undefined && groupAt(siblings[n]) === groupAt(siblings[n - 1]);
  while (isInside(to)) to += way === "up" ? -1 : 1;
  return { do: "move", ref, parent, before: siblings[to]?.ref ?? null };
}
const groupAt = (block: (SurfaceBlock & Pick<MenuBlock, "keep">) | undefined) => block?.keep?.group;
/** The place of the one that a step up goes before. */
function above(siblings: readonly SurfaceBlock[], at: number): number | undefined {
  if (at === 0) return undefined;
  const level = levelOf(siblings[at]);
  if (level === null) return at - 1;
  const before = siblings.slice(0, at).map(levelOf);
  const same = before.findLastIndex((one) => one !== null && one <= level);
  const any = same >= 0 ? same : before.findLastIndex((one) => one !== null);
  return any >= 0 ? any : at - 1;
}
/** The place of the one that a step down goes before, `next` being behind all that moves; past the last one: the end. */
function below(siblings: readonly SurfaceBlock[], at: number, next: number): number | undefined {
  if (next === siblings.length) return undefined;
  return levelOf(siblings[at]) === null ? next + 1 : sectionEndAt(siblings, next);
}
// Cast: the rules read no more of a block than its kind and value.
const levelOf = (block: SurfaceBlock | undefined) => (block === undefined ? null : headingLevel(block as unknown as Block));
