// Moves on a surface, and the surface as one line of refs: for the move test and demo/moves.
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";

const list = (show: "table" | "timeline"): BlockBody => ({ type: "items", text: true, value: { show, fields: [] } });
const KINDS = {
  line: plain,
  heading: { type: "text", text: true, value: { as: "heading", level: 1 } },
  bullet: { type: "text", text: true, value: { as: "bullet" } },
  columns: { type: "group", text: false, value: { as: "columns" } },
  stack: { type: "group", text: true, value: { as: "stack" } },
  timeline: list("timeline"),
  table: list("table"),
  item: { type: "item", text: true, value: { fields: {} } },
} as const satisfies Record<string, BlockBody>;

/** A new block with its main words; columns have none. */
export const put = (kind: keyof typeof KINDS, ref: Ref, words = "", parent: Ref | null = null, before: Ref | null = null) =>
  insert(ref, KINDS[kind], kind === "columns" ? {} : { "": words, ...(KINDS[kind].type === "items" && { names: "" }) }, parent, before);
export const move = (ref: Ref, parent: Ref | null, before: Ref | null) => ({ do: "move", ref, parent, before }) as const;
/** What a screen sends when `ref` is dropped at the right edge of `target`: columns `name`, with one stack for each. */
export const beside = (ref: Ref, target: Ref, name: Ref) =>
  [put("columns", name, "", null, target), put("stack", `${name}1`, "", name), put("stack", `${name}2`, "", name), move(target, `${name}1`, null), move(ref, `${name}2`, null)] as const;

/** `a k(k1(b) k2(c)) d`: every ref in reading order, what a block holds in brackets after it. */
export function outline(blocks: readonly { readonly ref: Ref; readonly parent: Ref | null }[], parent: Ref | null = null): string {
  return blocks
    .filter((block) => block.parent === parent)
    .map(({ ref }) => {
      const inside = outline(blocks, ref);
      return inside === "" ? ref : `${ref}(${inside})`;
    })
    .join(" ");
}
