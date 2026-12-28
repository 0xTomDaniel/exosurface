// The blocks of two states of a surface as a person is told of them: by which words, and which are in one of them alone. For the list of
// the versions, on the server, and for looking at one, on the page.
import type { Ref } from "./blocks.ts";
import type { State } from "./exo-marks.ts";
import { withoutMarks } from "./word-marks.ts";

/** A block as a version has it. */
export type Standing = Pick<State, "type" | "value" | "words" | "parent"> & { readonly ref: Ref };
/** The surface at one moment, in reading order. */
export type Blocks = readonly Standing[];

/** The longest name of a block in one line. */
const LONGEST = 80;
/** Columns and what stands in them: only places for other blocks. */
const isLayout = ({ type, value }: Standing): boolean => type === "group" && (value["as"] === "columns" || value["as"] === "stack");

/** A block by its own words, else by the first there are inside it; null when there are none. */
export function nameOf(ref: Ref, blocks: Blocks): string | null {
  const inside = new Set([ref]);
  for (const { ref: one, parent, words } of blocks) {
    if (parent !== null && inside.has(parent)) inside.add(one);
    if (!inside.has(one)) continue;
    const said = [words[""] ?? "", ...Object.values(words)].map((text) => withoutMarks(text).replace(/\s+/gu, " ").trim()).find((text) => text !== "");
    if (said !== undefined) return said.length > LONGEST ? `${said.slice(0, LONGEST).trimEnd()}…` : said;
  }
  return null;
}

/** The blocks of `blocks` that `others` lacks, each with what it holds as one, and columns as the blocks in them. */
export function onlyIn(blocks: Blocks, others: Blocks): readonly Ref[] {
  const there = new Set(others.map(({ ref }) => ref));
  const spokenFor = new Set<Ref>();
  return blocks.flatMap((block) => {
    const { ref, parent } = block;
    if (there.has(ref)) return [];
    if (parent !== null && spokenFor.has(parent)) {
      spokenFor.add(ref);
      return [];
    }
    if (isLayout(block) && nameOf(ref, [block]) === null) return [];
    spokenFor.add(ref);
    return [ref];
  });
}
/** A line with nothing in it. */
export const isBlank = (ref: Ref, blocks: Blocks): boolean => blocks.some((block) => block.ref === ref && block.type === "text") && nameOf(ref, blocks) === null;
