// A move and closing columns as the page shows them before the document has answered: worked out by the document's own rules
// (live-moves.ts), so that both come to the same places.
import { closeColumns, move, moving, Places, Refused, sectionEnd } from "../../roam-page-code/built/live-moves.js";
import type { Block } from "../../roam-page-code/built/live-document.js";
import type { Ref } from "./blocks.ts";
import type { SurfaceBlock } from "./surface-page.ts";
import type { Edit } from "./writing.ts";

/** Moves the block in `all` as the document will. Where it would refuse, nothing moves: its answer says why. */
export function moved(all: SurfaceBlock[], edit: Extract<Edit, { do: "move" }>): void {
  work(all, (places) => { move(places, edit.ref, edit); });
}
/** Closes the columns in `all` that the document closes at the end of every act, where their titles are `title`. */
export function columnsClosed(all: SurfaceBlock[], title: (ref: Ref) => string): void {
  if (all.some(isColumns)) work(all, closeColumns, title);
}
export const isColumns = ({ type, value }: SurfaceBlock) => type === "group" && value.as === "columns";

/** The blocks that stand in a place of the page's own: on the surface itself or in a column. Not those a card, a toggle or a choice holds. */
export function onPage(blocks: readonly SurfaceBlock[]): ReadonlySet<Ref> {
  const sets = new Set<Ref | null>(blocks.filter(isColumns).map(({ ref }) => ref));
  const places = new Set<Ref | null>([null, ...sets, ...blocks.filter(({ parent }) => sets.has(parent)).map(({ ref }) => ref)]);
  return new Set(blocks.filter(({ parent }) => places.has(parent)).map(({ ref }) => ref));
}

/** The blocks that have a handle: those of the page's own places, the lines in a card, and the steps and rows of a drawing. A line chart is one block. */
export function movable(blocks: readonly SurfaceBlock[]): ReadonlySet<Ref> {
  const page = onPage(blocks);
  const holders = new Set<Ref | null>(blocks.filter(({ type, value }) => (type === "group" && value.as === "card") || (type === "items" && value.show !== "line")).map(({ ref }) => ref));
  return new Set(blocks.filter(({ ref, parent }) => page.has(ref) || holders.has(parent)).map(({ ref }) => ref));
}
/** What the block never leaves when it moves: a step its drawing, a line in a card that card. null: it goes anywhere on the page. */
export function staysIn(blocks: readonly SurfaceBlock[], ref: Ref): Ref | null {
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  const above = (block: SurfaceBlock | undefined) => (block?.parent == null ? undefined : byRef.get(block.parent));
  const own = above(byRef.get(ref));
  for (let holder = own; holder !== undefined; holder = above(holder)) {
    const around = above(holder);
    if (!isColumns(holder) && !(around && isColumns(around))) return own?.ref ?? null;
  }
  return null;
}

/** The blocks beside each other that move with `ref`, in order: a heading takes its section, and one of a kept group all of it. */
export function movingWith(blocks: readonly SurfaceBlock[], ref: Ref): readonly SurfaceBlock[] {
  if (!blocks.some((one) => one.ref === ref)) return [];
  const refs = new Set(moving(placesOf(blocks), ref));
  return blocks.filter((one) => refs.has(one.ref));
}
/** Where among `siblings` the section of the one at `at` ends; right behind it when it is no heading. */
export const sectionEndAt = (siblings: readonly SurfaceBlock[], at: number): number => sectionEnd(siblings as unknown as readonly Block[], at);

/** A person's act on what they see now, so nobody has moved a block since. */
const ACTING = { by: { kind: "person", person: "", name: "" }, seen: Infinity, revision: 0 } as const;
function placesOf(all: readonly SurfaceBlock[], title?: (ref: Ref) => string): Places {
  const were = new Map(all.map((block) => [block.ref, block]));
  // Cast: a block that is only here yet has no more than this, and the rules of places read no more.
  const blocks = new Map(all.map((block) => [block.ref, { keep: null, moves: [], ...block } as unknown as Block]));
  const words = (ref: Ref, slot: string) => (slot === "" ? title?.(ref) : undefined) ?? (were.get(ref) as { readonly words?: Readonly<Record<string, string>> } | undefined)?.words?.[slot] ?? "";
  return new Places([...were.keys()], blocks, { ...ACTING, words });
}
function work(all: SurfaceBlock[], act: (places: Places) => void, title?: (ref: Ref) => string): void {
  const were = new Map(all.map((block) => [block.ref, block]));
  const places = placesOf(all, title);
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
