// What the handle's menu offers of a block's place on the surface, each one act of the live document. Pure.
import type { MenuBlock, MenuItem, MenuPage, MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { step } from "./moving.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

export const moveItems: MenuPart = ({ ref, type }, { blocks, act }) =>
  ([["Move up", "up"], ["Move down", "down"]] as const).flatMap(([name, way]) =>
    step(blocks(), ref, way) === null ? [] : [{
      name,
      run: () => {
        const edit = step(blocks(), ref, way);
        // Columns and drawings have no line for the cursor.
        if (edit) act([edit], type === "text" || type === "input" ? ref : undefined);
      },
    }]);

/** A kept block stays, and so does what holds one: the document refuses its removal. */
export const deleteItems: MenuPart = ({ ref }, { blocks, act }) =>
  wholeOf(blocks(), ref).some(({ keep }) => keep != null) ? [] : [{ name: "Delete", run: () => { act([{ do: "remove", ref }]); } }];

/** All of them go or none: with a kept block among them, or in one of them, the person is told why. */
export const deleteSeveral = (chosen: readonly MenuBlock[], { blocks, act, notDone }: MenuPage): readonly MenuItem[] => [{ name: "Delete", run: () => {
  if (chosen.some(({ ref }) => wholeOf(blocks(), ref).some(({ keep }) => keep != null))) notDone("keptStays");
  else act(chosen.map(({ ref }) => ({ do: "remove", ref })));
} }];

/** The block and all it holds. */
function wholeOf<Block extends SurfaceBlock>(blocks: readonly Block[], ref: Ref): readonly Block[] {
  const inside = new Set<Ref | null>();
  return blocks.filter((block) => {
    if (block.ref !== ref && !inside.has(block.parent)) return false;
    inside.add(block.ref);
    return true;
  });
}

/** What an act of the handles is to those who follow the person's changes: the blocks it touches, and the one they moved. Of a section that is its heading alone, and beside another line not that line. */
export function toldOf(blocks: readonly SurfaceBlock[], edits: readonly (Edit | ValueEdit)[]): { readonly refs: readonly Ref[]; readonly moved: Ref | undefined } {
  return {
    refs: edits.flatMap((edit) => (edit.do === "move" || edit.do === "undo" ? [] : edit.do === "insert" ? [edit.block.ref] : edit.do === "remove" ? wholeOf(blocks, edit.ref).map(({ ref }) => ref) : [edit.ref])),
    // Several moves and nothing else are a sort, which alone asks no look of Exo's (shared-page T5); it moves two lines at least.
    moved: edits.length > 1 && edits.every((edit) => edit.do === "move") ? undefined : edits.findLast((edit) => edit.do === "move")?.ref,
  };
}
