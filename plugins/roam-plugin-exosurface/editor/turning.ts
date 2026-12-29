// What the handle's menu makes of a block: another kind of the same line, or a copy right below it. Each is one act of the live
// document, whose rules say what stays. Pure.
import type { MenuBlock, MenuItem, MenuPage, MenuPart, SeveralPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { copied } from "./keeping.ts";
import { picksFor } from "./writing.ts";

/** The kinds of the slash list, for a line that loses nothing by it; not the kind it is. */
export const turnItems: MenuPart = (block, page) => turns([block], page, block.ref);
/** Of several blocks, the kinds that every one of them can be; not the kind they all are. */
export const turnSeveral: SeveralPart = (chosen, page) => turns(chosen, page);
/** `caret`: the line that the cursor is in then. */
function turns(chosen: readonly MenuBlock[], { blocks, act }: MenuPage, caret?: Ref): readonly MenuItem[] {
  const [first = [], ...others] = chosen.map(({ ref }) => picksFor({ blocks: blocks(), words: () => "/" }, ref));
  const picks = first.filter((pick) => pick.kind !== "divider" && others.every((its) => its.includes(pick)) && !chosen.every((block) => isSameKind(block, pick.block)));
  const items = picks.map((pick) => ({ name: pick.name, run: () => {
    // One that is of that kind by now keeps its value, such as a tick.
    const are = new Set(blocks().flatMap((block) => (isSameKind(block, pick.block) ? [block.ref] : [])));
    const edits = chosen.flatMap(({ ref }) => (are.has(ref) ? [] : [{ do: "turn", ref, block: pick.block } as const]));
    if (edits.length > 0) act(edits, caret, Infinity);
  } }));
  return items.length === 0 ? [] : [{ name: "Turn into…", menu: () => ({ title: "Turn into", items }) }];
}
export function isSameKind(block: MenuBlock, body: Pick<MenuBlock, "type" | "value">): boolean {
  const [is, other]: readonly Readonly<Record<string, unknown>>[] = [{ ...block.value }, { ...body.value }];
  return block.type === body.type && ["as", "level", "holds"].every((what) => is?.[what] === other?.[what]);
}

/** The block and all it holds once more, with their priorities, not kept. Of a heading, its line alone. */
export const duplicateItems: MenuPart = (block, page) => duplicateSeveral([block], page);
/** Of several blocks, all of them right below the last, in their order. */
export const duplicateSeveral: SeveralPart = (chosen, page) => [{ name: "Duplicate", run: () => {
  const blocks = page.blocks();
  const inside = new Set<Ref | null>(chosen.map(({ ref }) => ref));
  // In reading order: what holds a block comes before it.
  for (const one of blocks) if (inside.has(one.parent)) inside.add(one.ref);
  const its = blocks.filter((one) => inside.has(one.ref));
  const copy = copied(blocks, its, page);
  if (copy !== undefined) page.act([...copy.inserts, ...its.flatMap(({ ref: one, priority }) => (priority ? [{ do: "priority", ref: copy.refs.get(one) ?? "", priority } as const] : []))]);
} }];
