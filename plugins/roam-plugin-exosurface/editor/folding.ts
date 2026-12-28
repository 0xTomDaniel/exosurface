// The headings of a surface as its reader uses them: what the outline lists, and what a folded heading hides, which is the
// section it moves (moving-ahead.ts). Pure: what is folded is its caller's, and it draws nothing.
import { headingLevel } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { Ref } from "./blocks.ts";
import { isColumns, sectionEndAt } from "./moving-ahead.ts";
import type { SurfaceBlock } from "./surface-page.ts";

/** One heading in the outline. */
export interface OutlineEntry {
  readonly ref: Ref;
  readonly words: string;
  readonly isFolded: boolean;
  /** How many replies are new on it and on the lines right under it, not under a heading below it. */
  readonly fresh: number;
  readonly under: readonly OutlineEntry[];
}

/** The sections of a surface as it is shown now. `blocks` are in reading order. */
export class Folding {
  /** In reading order. A heading in an example is none. */
  readonly headings: readonly Ref[];
  /** The innermost heading whose section each block is in; of a heading the one it stands under. */
  readonly #home = new Map<Ref, Ref | null>();
  readonly #lines = new Map<Ref, number>();
  /** The headings with anything under them, a divider or a drawing too. */
  readonly #holding = new Set<Ref>();
  readonly #order: readonly Ref[];

  constructor(blocks: readonly SurfaceBlock[]) {
    this.#order = blocks.map(({ ref }) => ref);
    const under = Map.groupBy(blocks, ({ parent }) => parent);
    const place = (parent: Ref | null, home: Ref | null, inExample: boolean) => {
      const siblings = under.get(parent) ?? [];
      for (const { ref } of siblings) this.#home.set(ref, home);
      // An inner heading comes after the one it is under, so the last to claim a block is its innermost.
      if (!inExample) for (const [at, block] of siblings.entries()) {
        if (!isHeading(block)) continue;
        this.#lines.set(block.ref, 0);
        for (const { ref } of siblings.slice(at + 1, sectionEndAt(siblings, at))) this.#home.set(ref, block.ref);
      }
      for (const { ref, value } of siblings) place(ref, this.homeOf(ref), inExample || ("example" in value && value.example));
    };
    place(null, null, false);
    this.headings = this.#order.filter((ref) => this.#lines.has(ref));
    const columns = new Set<Ref | null>(blocks.filter(isColumns).map(({ ref }) => ref));
    for (const { ref, text, parent } of blocks)
      for (const heading of this.around(ref)) {
        this.#holding.add(heading);
        if (text && !columns.has(parent)) this.#lines.set(heading, this.lines(heading) + 1);
      }
  }

  /** The heading a block is right under, or for a heading the one around it. */
  homeOf(ref: Ref): Ref | null {
    return this.#home.get(ref) ?? null;
  }
  /** The headings that hide a block when they are folded, the innermost first. */
  around(ref: Ref): readonly Ref[] {
    const all: Ref[] = [];
    for (let at = this.homeOf(ref); at !== null; at = this.homeOf(at)) all.push(at);
    return all;
  }
  isHeading(ref: Ref): boolean {
    return this.#lines.has(ref);
  }
  /** Whether a heading has anything to hide. */
  holds(heading: Ref): boolean {
    return this.#holding.has(heading);
  }
  /** How many lines of text a heading hides when it is folded; 0 for what is no heading. */
  lines(heading: Ref): number {
    return this.#lines.get(heading) ?? 0;
  }
  /** The blocks that are not to be seen while these are folded, in reading order. */
  hidden(folded: ReadonlySet<Ref>): ReadonlySet<Ref> {
    return new Set(folded.size === 0 ? [] : this.#order.filter((ref) => this.around(ref).some((heading) => folded.has(heading))));
  }
}
// Cast: the rule reads no more of a block than its kind and value.
const isHeading = (block: SurfaceBlock) => headingLevel(block as unknown as Block) !== null;

/** Every heading in reading order, each under its parent. `fresh`: how many replies are new on each block. */
export function outlineOf(folding: Folding, { words, folded, fresh }: { readonly words: (ref: Ref) => string; readonly folded: ReadonlySet<Ref>; readonly fresh: ReadonlyMap<Ref, number> }): readonly OutlineEntry[] {
  const isOn = new Set(folding.headings);
  const news = new Map<Ref, number>();
  for (const [ref, count] of fresh) {
    const heading = isOn.has(ref) ? ref : folding.homeOf(ref);
    if (heading !== null) news.set(heading, (news.get(heading) ?? 0) + count);
  }
  const under = Map.groupBy(folding.headings, (ref) => folding.homeOf(ref));
  const listed = (parent: Ref | null): readonly OutlineEntry[] =>
    (under.get(parent) ?? []).map((ref) => ({ ref, words: words(ref), isFolded: folded.has(ref), fresh: news.get(ref) ?? 0, under: listed(ref) }));
  return listed(null);
}
