// Where a block goes on a surface by one step up or down, from the blocks in order: the one act that puts it there. Pure.
import { headingLevel } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { Ref } from "./blocks.ts";
import { sectionEndAt } from "./moving-ahead.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

export type Way = "up" | "down";
/**
 * One step up or down among the blocks beside it; null: there is none. A line goes past one block. A heading takes its section past
 * a whole section, so that it lands in none of the lines of another.
 */
export function step(blocks: readonly SurfaceBlock[], ref: Ref, way: Way): Edit | null {
  const block = blocks.find((one) => one.ref === ref);
  if (block === undefined) return null;
  const { parent } = block;
  const siblings = blocks.filter((one) => one.parent === parent);
  const at = siblings.indexOf(block);
  const to = way === "up" ? above(siblings, at) : below(siblings, at);
  return to === undefined ? null : { do: "move", ref, parent, before: siblings[to]?.ref ?? null };
}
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
/** The place of the one that a step down goes before; past the last one: the end. */
function below(siblings: readonly SurfaceBlock[], at: number): number | undefined {
  const next = sectionEndAt(siblings, at);
  if (next === siblings.length) return undefined;
  return levelOf(siblings[at]) === null ? next + 1 : sectionEndAt(siblings, next);
}
// Cast: the rules read no more of a block than its kind and value.
const levelOf = (block: SurfaceBlock | undefined) => (block === undefined ? null : headingLevel(block as unknown as Block));
