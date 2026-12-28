// An old version read whole, by the call that gives it in parts.
import type { Static } from "@earendil-works/pi-roam/v1";
import type { Look, Reading } from "../exo-form.ts";
import type { Blocks, Standing } from "./version-blocks.ts";

/** One long block comes in pieces, whose texts are joined; its value, when that is long, as pieces of its JSON. */
export async function readVersion(read: (asked: Static<typeof Look>) => Promise<Static<typeof Reading>>, version: string): Promise<Blocks> {
  const blocks: (Standing & { readonly json: string })[] = [];
  let after: string | null = null;
  do {
    const part: Static<typeof Reading> = await read({ version, ...(after !== null && { after }) });
    for (const { ref, type, value, valueText = "", parent, words, cut } of part.section.blocks) {
      const open = cut !== undefined && cut.from > 0 ? blocks.pop() : undefined;
      const all = new Map(Object.entries(open?.words ?? {}));
      for (const [slot, text] of Object.entries(words)) all.set(slot, (all.get(slot) ?? "") + text);
      blocks.push({ ref, type, parent, value: value ?? open?.value ?? {}, json: (open?.json ?? "") + valueText, words: Object.fromEntries(all) });
    }
    after = part.next;
  } while (after !== null);
  return blocks.map(({ json, ...block }) => (json === "" ? block : { ...block, value: JSON.parse(json) as Standing["value"] }));
}
