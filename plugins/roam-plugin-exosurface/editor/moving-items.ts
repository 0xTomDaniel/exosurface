// What the handle's menu offers of a block's place on the surface, each one act of the live document. Pure.
import type { MenuBlock, MenuItem, MenuPage, MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { step, type Way } from "./moving.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

const WAYS = [["Move up", "up"], ["Move down", "down"]] as const satisfies readonly (readonly [string, Way])[];
/** One step of these blocks, each way there is a place, which `go` does. */
const steps = (refs: readonly Ref[], blocks: MenuPage["blocks"], go: (edits: readonly Edit[]) => void): readonly MenuItem[] =>
  WAYS.flatMap(([name, way]) => (step(blocks(), refs, way).length === 0 ? [] : [{ name, run: () => {
    const edits = step(blocks(), refs, way);
    if (edits.length > 0) go(edits);
  } }]));

// Columns and drawings have no line for the cursor.
export const moveItems: MenuPart = ({ ref, type }, { blocks, move }) => steps([ref], blocks, (edits) => { move([ref], edits, type === "text" || type === "input" ? ref : undefined); });

/** They are selected again after it, so that a second step follows. */
export const moveSeveral = (chosen: readonly MenuBlock[], { blocks, move, select }: MenuPage): readonly MenuItem[] => {
  const refs = chosen.map(({ ref }) => ref);
  return steps(refs, blocks, (edits) => {
    move(refs, edits);
    select(refs[0] ?? "", refs.at(-1) ?? "");
  });
};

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

/** The blocks an act of the handles changes, for those who follow the person's changes. Not those it moves: `MenuPage.move` tells them. */
export const toldOf = (blocks: readonly SurfaceBlock[], edits: readonly (Edit | ValueEdit)[]): readonly Ref[] =>
  edits.flatMap((edit) => (edit.do === "move" || edit.do === "undo" ? [] : edit.do === "insert" ? [edit.block.ref] : edit.do === "remove" ? wholeOf(blocks, edit.ref).map(({ ref }) => ref) : [edit.ref]));
