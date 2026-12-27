// What the handle's menu offers of a block's place on the surface, each one act of the live document. Pure.
import type { MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

/** A kept block stays, and so does what holds one: the document refuses its removal. */
export const deleteItems: MenuPart = ({ ref }, { blocks, act }) =>
  wholeOf(blocks(), ref).some(({ keep }) => keep != null) ? [] : [{ name: "Delete", run: () => { act([{ do: "remove", ref }]); } }];

/** The block and all it holds. */
function wholeOf<Block extends SurfaceBlock>(blocks: readonly Block[], ref: Ref): readonly Block[] {
  const inside = new Set<Ref | null>();
  return blocks.filter((block) => {
    if (block.ref !== ref && !inside.has(block.parent)) return false;
    inside.add(block.ref);
    return true;
  });
}

/** The blocks an act of the menu touches, for those who follow the person's changes. */
export function toldOf(blocks: readonly SurfaceBlock[], edits: readonly (Edit | ValueEdit)[]): readonly Ref[] {
  return edits.flatMap((edit) => (edit.do === "insert" ? [] : edit.do === "remove" ? wholeOf(blocks, edit.ref).map(({ ref }) => ref) : [edit.ref]));
}
