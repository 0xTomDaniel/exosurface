// A move and closing columns as the page shows them before the document has answered: worked out by the document's own rules
// (live-moves.ts), so that both come to the same places.
import { closeColumns, move, Places, Refused, sectionEnd } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { Ref } from "./blocks.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

/** Moves the block in `all` as the document will. Where it would refuse, nothing moves: its answer says why. */
export function moved(all: SurfaceBlock[], edit: Extract<Edit, { do: "move" }>): void {
  work(all, (places) => { move(places, edit.ref, edit); });
}
/** Closes the columns in `all` that the document closes at the end of every act. */
export function columnsClosed(all: SurfaceBlock[]): void {
  if (all.some(isColumns)) work(all, closeColumns);
}
export const isColumns = ({ type, value }: SurfaceBlock) => type === "group" && value.as === "columns";

/** The blocks that stand in a place of the page's own: on the surface itself or in a column. Not those a card, a toggle or a choice holds. */
export function onPage(blocks: readonly SurfaceBlock[]): ReadonlySet<Ref> {
  const sets = new Set<Ref | null>(blocks.filter(isColumns).map(({ ref }) => ref));
  const places = new Set<Ref | null>([null, ...sets, ...blocks.filter(({ parent }) => sets.has(parent)).map(({ ref }) => ref)]);
  return new Set(blocks.filter(({ parent }) => places.has(parent)).map(({ ref }) => ref));
}

/** The blocks beside each other that move with `ref`, itself first: a heading takes its section. */
export function movingWith(blocks: readonly SurfaceBlock[], ref: Ref): readonly SurfaceBlock[] {
  const block = blocks.find((one) => one.ref === ref);
  if (block === undefined) return [];
  const siblings = blocks.filter(({ parent }) => parent === block.parent);
  const at = siblings.indexOf(block);
  return siblings.slice(at, sectionEndAt(siblings, at));
}
/** Where among `siblings` the section of the one at `at` ends; right behind it when it is no heading. */
export const sectionEndAt = (siblings: readonly SurfaceBlock[], at: number): number => sectionEnd(siblings as unknown as readonly Block[], at);

/** A person's act on what they see now, so nobody has moved a block since. */
const ACTING = { by: { kind: "person", person: "", name: "" }, seen: Infinity, revision: 0 } as const;
function work(all: SurfaceBlock[], act: (places: Places) => void): void {
  const were = new Map(all.map((block) => [block.ref, block]));
  // Cast: a block that is only here yet has no more than this, and the rules of places read no more.
  const blocks = new Map(all.map((block) => [block.ref, { keep: null, moves: [], ...block } as unknown as Block]));
  const words = (ref: Ref, slot: string) => (were.get(ref) as { readonly words?: Readonly<Record<string, string>> } | undefined)?.words?.[slot] ?? "";
  const places = new Places([...were.keys()], blocks, { ...ACTING, words });
  try {
    act(places);
  } catch (error) {
    if (error instanceof Refused) return;
    throw error;
  }
  const now = places.order.flatMap((ref) => {
    const was = were.get(ref);
    const { parent } = places.block(ref);
    return was === undefined ? [] : [was.parent === parent ? was : { ...was, parent }];
  });
  all.splice(0, all.length, ...now);
}
