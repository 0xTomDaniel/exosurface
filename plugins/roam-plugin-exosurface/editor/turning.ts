// What the handle's menu makes of a block: another kind of the same line, or a copy right below it. Each is one act of the live
// document, whose rules say what stays. Pure.
import type { MenuBlock, MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { copied } from "./keeping.ts";
import { picksFor } from "./writing.ts";

/** The kinds of the slash list, for a line that loses nothing by it; not the kind it is. */
export const turnItems: MenuPart = (block, { blocks, act }) => {
  const { ref } = block;
  const picks = picksFor({ blocks: blocks(), words: () => "/" }, ref).filter((pick) => pick.kind !== "divider" && !isSameKind(block, pick.block));
  const items = picks.map((pick) => ({ name: pick.name, run: () => { act([{ do: "turn", ref, block: pick.block }], ref, Infinity); } }));
  return items.length === 0 ? [] : [{ name: "Turn into…", menu: () => ({ title: "Turn into", items }) }];
};
export function isSameKind(block: MenuBlock, body: Pick<MenuBlock, "type" | "value">): boolean {
  const [is, other]: readonly Readonly<Record<string, unknown>>[] = [{ ...block.value }, { ...body.value }];
  return block.type === body.type && ["as", "level", "holds"].every((what) => is?.[what] === other?.[what]);
}

/** The block and all it holds once more, with their priorities, not kept. Of a heading, its line alone. */
export const duplicateItems: MenuPart = ({ ref }, page) => [{ name: "Duplicate", run: () => {
  const blocks = page.blocks();
  const inside = new Set<Ref | null>([ref]);
  // In reading order: what holds a block comes before it.
  for (const one of blocks) if (inside.has(one.parent)) inside.add(one.ref);
  const its = blocks.filter((one) => inside.has(one.ref));
  const copy = copied(blocks, its, page);
  if (copy !== undefined) page.act([...copy.inserts, ...its.flatMap(({ ref: one, priority }) => (priority ? [{ do: "priority", ref: copy.refs.get(one) ?? "", priority } as const] : []))]);
} }];
