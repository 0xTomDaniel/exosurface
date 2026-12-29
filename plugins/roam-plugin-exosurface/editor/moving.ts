// Where a block, or several beside each other, may go on a surface: from the blocks in order, what is drawn where and the pointer's
// place, the one act that puts what is dragged there and the mark that shows the place; and one step up or down. Pure. No place is
// offered that the document would refuse.
import { headingLevel } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { MenuBlock } from "./block-menu.ts";
import type { BlockBody, Ref } from "./blocks.ts";
import { isColumns, movingWith, sectionEndAt, staysIn } from "./moving-ahead.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

type Here = SurfaceBlock & Pick<MenuBlock, "keep">;
export type Rect = Pick<DOMRect, "left" | "top" | "right" | "bottom" | "width" | "height">;
export interface Dragged {
  /** The surface as shown, in reading order. */
  readonly blocks: readonly Here[];
  /** The one dragged, or all that are selected. */
  readonly refs: readonly Ref[];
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

/**
 * What moves when these blocks do, as the document's rules have it: `move` of a heading takes its section along, and one of a kept
 * group all of it, so one of them for each block would take some twice. undefined: they are gone, or stand together no more.
 */
function together(blocks: readonly Here[], refs: readonly Ref[]) {
  const each = blocks.filter(({ ref }) => refs.includes(ref)).map((block) => ({ block, its: movingWith(blocks, block.ref) }));
  const [first, last] = [each[0], each.at(-1)];
  if (first === undefined || last === undefined) return undefined;
  const { parent } = first.block;
  const taken = new Set(each.flatMap(({ its }) => its));
  const siblings = blocks.filter((block) => block.parent === parent);
  if (!siblings.slice(siblings.indexOf(first.block), siblings.indexOf(last.block) + 1).every((one) => taken.has(one)) || each.some(({ block }) => block.parent !== parent)) return undefined;
  const heads = each.filter(({ block }) => !each.some((other) => other.block !== block && groupAt(other.block) === undefined && other.its.includes(block)));
  const move = (ref: Ref, to: Ref | null, before: Ref | null): Edit => ({ do: "move", ref, parent: to, before });
  return {
    /** In reading order. */
    taken: blocks.filter((block) => taken.has(block)),
    /** Those of the chosen ones that go with no other's section. */
    heads,
    /** Each that goes with a section, put where it stands: the document then refuses all of it when someone else moved that one since. */
    still: each.filter((one) => !heads.includes(one)).map(({ block, its }) => move(block.ref, parent, siblings[siblings.findLastIndex((one) => its.includes(one)) + 1]?.ref ?? null)),
    to: (into: Ref | null, before: Ref | null) => heads.filter(({ block }, n) => !heads.slice(0, n).some(({ its }) => its.includes(block))).map(({ block }) => move(block.ref, into, before)),
  };
}

/** What moves with the dragged blocks; empty: they are gone. */
export const dragging = ({ blocks, refs }: Dragged): readonly SurfaceBlock[] => together(blocks, refs)?.taken ?? [];
/** What Exo hears of when these blocks move: of a section its heading alone. */
export const headsOf = (blocks: readonly Here[], refs: readonly Ref[]): readonly Ref[] => together(blocks, refs)?.heads.map(({ block }) => block.ref) ?? [];

/** Where the blocks go when they are let go at `x`, `y`; undefined: they are gone. */
export function dropAt({ blocks, refs }: Dragged, { rectOf, page, wide }: Drawn, { x, y }: { readonly x: number; readonly y: number }): Drop | undefined {
  const moving = together(blocks, refs);
  const [first] = moving?.taken ?? [];
  if (moving === undefined || first === undefined) return undefined;
  const taken = new Set(moving.taken.map(({ ref }) => ref));
  const under = (parent: Ref | null) => blocks.filter((block) => block.parent === parent && !taken.has(block.ref));
  const own = staysIn(blocks, first.ref);
  /** Columns stand at the full width alone, and what never leaves its drawing or card goes into none. */
  const full = own !== null || holdsColumns(blocks, taken);
  const right = (rect: Rect) => ({ left: rect.right + 4, top: rect.top, width: 3, height: rect.height });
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
          return [...moving.still, column(made, columns.ref), ...moving.to(made, null)];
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
        // The columns above both: right behind a dragged heading's section they would be in it, and it cannot go into itself.
        const [highest = beside] = movingWith(blocks, beside.ref);
        const before = stands(blocks, taken, null, highest.ref) ? first.ref : highest.ref;
        return [...moving.still, { do: "insert", block: { ...COLUMNS, ref: columns }, words: {}, parent: null, before }, column(left, columns), column(made, columns), { do: "move", ref: beside.ref, parent: left, before: null }, ...moving.to(made, null)];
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
    edits: () => (stands(blocks, taken, parent, before) ? [] : [...moving.still, ...moving.to(parent, before)]),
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
 * One step up or down among the blocks beside them; none: there is no place. A line goes past one block. A heading takes its section past
 * a whole section, so that it lands in none of the lines of another. One of a kept group takes the group along, and nothing steps into
 * another group: it would be kept in it. Several go as one, and with a heading among them as the highest one does.
 */
export function step(blocks: readonly Here[], refs: readonly Ref[], way: Way): readonly Edit[] {
  const moving = together(blocks, refs);
  const [first] = moving?.taken ?? [];
  if (moving === undefined || first === undefined) return [];
  const { parent } = first;
  const siblings = blocks.filter((one) => one.parent === parent);
  const from = siblings.indexOf(first);
  const levels = moving.heads.flatMap(({ its }) => levelOf(its[0]) ?? []);
  const level = levels.length === 0 ? null : Math.min(...levels);
  let to = way === "up" ? above(siblings, from, level) : below(siblings, level, from + moving.taken.length);
  if (to === undefined) return [];
  const isInside = (n: number) => groupAt(siblings[n]) !== undefined && groupAt(siblings[n]) === groupAt(siblings[n - 1]);
  while (isInside(to)) to += way === "up" ? -1 : 1;
  return [...moving.still, ...moving.to(parent, siblings[to]?.ref ?? null)];
}
const groupAt = (block: Here | undefined) => block?.keep?.group;
/** The place of the one that a step up goes before. */
function above(siblings: readonly SurfaceBlock[], at: number, level: number | null): number | undefined {
  if (at === 0) return undefined;
  if (level === null) return at - 1;
  const before = siblings.slice(0, at).map(levelOf);
  const same = before.findLastIndex((one) => one !== null && one <= level);
  const any = same >= 0 ? same : before.findLastIndex((one) => one !== null);
  return any >= 0 ? any : at - 1;
}
/** The place of the one that a step down goes before, `next` being behind all that moves; past the last one: the end. */
function below(siblings: readonly SurfaceBlock[], level: number | null, next: number): number | undefined {
  if (next === siblings.length) return undefined;
  return level === null ? next + 1 : sectionEndAt(siblings, next);
}
// Cast: the rules read no more of a block than its kind and value.
const levelOf = (block: SurfaceBlock | undefined) => (block === undefined ? null : headingLevel(block as unknown as Block));
