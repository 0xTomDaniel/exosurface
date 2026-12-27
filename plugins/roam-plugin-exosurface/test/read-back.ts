// A version of a surface read back to the blocks it holds, for the tests and the demo of versions.
import type { Shown } from "../../roam-page-code/built/live-document.js";
import { blocksOf, type SurfacePage } from "../editor/surface-page.ts";

/** Blocks in reading order, what each is, and every text they have by ref and slot. */
export interface Held {
  readonly blocks: readonly { readonly ref: string; readonly parent: string | null; readonly type: string; readonly value: object }[];
  readonly words: Readonly<Record<string, string>>;
}
/** As a server that never made it would read it: plain JSON, whose objects have no names but their own. */
const saved = (value: unknown): unknown =>
  JSON.parse(JSON.stringify(value), (_, one: unknown) => (typeof one === "object" && one !== null && !Array.isArray(one) ? Object.assign(Object.create(null) as object, one) : one));
/** What a button sends has no order in A2UI, nor to who reads it (page-messages M8): which inputs, not which first. */
const unordered = (value: object) => ("sends" in value && Array.isArray(value.sends) ? { ...value, sends: [...(value.sends as string[])].sort() } : value);
const held = (blocks: Held["blocks"], words: Iterable<readonly [string, string]>): Held =>
  JSON.parse(JSON.stringify({ blocks: blocks.map(({ ref, parent, type, value }) => ({ ref, parent, type, value: unordered(value) })), words: Object.fromEntries([...words].sort(([one], [two]) => (one < two ? -1 : 1))) })) as Held;

/** What a surface holds, as it was read. */
export const inOrder = (blocks: readonly (Pick<Shown, "ref" | "parent" | "type" | "words"> & { readonly value: object })[]): Held =>
  held(blocks, blocks.flatMap(({ ref, words }) => Object.entries(words).map(([slot, text]) => [`${ref} ${slot}`, text] as const)));

/** What a version holds. */
export function readBack({ messages }: { readonly messages: readonly unknown[] }): Held {
  const [, components, data] = saved(messages) as [unknown, { updateComponents: Pick<SurfacePage, "components"> }, { updateDataModel: { value: SurfacePage["data"] } }];
  const { blocks, words } = blocksOf({ components: components.updateComponents.components, data: data.updateDataModel.value });
  return held(blocks, words);
}
