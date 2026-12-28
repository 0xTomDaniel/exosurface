// Which buttons stand in Exo's bar, and which wait under its three dots. How they look and what each does is not known here.

/** Needed now, the first of them first. */
const NEEDED = ["undo", "resume", "news", "find"] as const;
/** Under the dots, in this order. */
const REST = ["versions", "removed", "clear", "pause"] as const;
type Needed = (typeof NEEDED)[number];
export type BarButtonId = "outline" | Needed | (typeof REST)[number];

/** Pixels a bar has at least to hold every button there can be in one row, and some of its words. */
const WIDE = 840;

interface NarrowBar {
  /** The one that stands beside the outline. */
  readonly needed: Needed | null;
  /** The other needed ones, first under the dots, which say so. */
  readonly waiting: readonly Needed[];
  readonly rest: readonly BarButtonId[];
}

/** What a bar of this `width` does with the buttons that are `there`; null: each stands in its own place. The width alone decides that, so that no button moves to the dots because another came. One of `gone` only keeps its place: it has that until a needed one is there, and none under the dots. */
export function barOf(there: readonly BarButtonId[], width: number, gone: readonly BarButtonId[] = []): NarrowBar | null {
  if (width >= WIDE) return null;
  const all = NEEDED.filter((one) => there.includes(one));
  const [needed = all[0] ?? null, ...waiting] = all.filter((one) => !gone.includes(one));
  return { needed, waiting, rest: REST.filter((one) => there.includes(one)) };
}
