// What a page holds of a surface: all of it from one read, then only what changed. It says what to ask the server next. Pure:
// it calls nothing and draws nothing.
//
// The words of a text the page has open are that text's, always. What a read says of them is only shown while it is not.
import type { Held } from "@earendil-works/pi-roam/v1/web";
import type { SurfaceDocument } from "../document-contract.ts";
import type { Ref } from "./blocks.ts";
import type { SurfaceBlock } from "./surface-page.ts";

type Document = Held<typeof SurfaceDocument, ["live"]>;
export type Live = Document["data"]["live"];
type Changes = Extract<Awaited<ReturnType<Document["plain"]["changes"]>>, { readonly ok: true }>;
/** A block with the words of all its texts, as the server gives it. */
export type Shown = Changes["blocks"][number];
/** What the server answered: `order` null when it did not change. */
export type News = Pick<Changes, "revision" | "order" | "blocks"> & Partial<Pick<Changes, "gone">>;

export class SurfaceCopy {
  /** Everything up to here is held, or is words of open texts. */
  revision = 0;
  #order: readonly Ref[] = [];
  readonly #blocks = new Map<Ref, Shown>();
  /** The blocks whose texts the page has open, all of a block's together, and how to read each now. */
  readonly #open = new Map<Ref, (slot: string) => string | undefined>();
  /** Open blocks that changed and were not asked for, each with a revision its words here are at least as new as. */
  readonly #unasked = new Map<Ref, number>();
  /** From where to ask again, for blocks closed since. */
  #again: number | undefined;

  /** The blocks in reading order. */
  get blocks(): readonly SurfaceBlock[] {
    return this.#order.flatMap((ref) => {
      const block = this.#blocks.get(ref);
      // Cast: the server lets no block in that does not fit its kind.
      return block === undefined ? [] : [{ ...block, text: block.slots.includes("") } as unknown as SurfaceBlock];
    });
  }
  block(ref: Ref): Shown | undefined {
    return this.#blocks.get(ref);
  }
  words(ref: Ref, slot: string): string {
    return this.#open.get(ref)?.(slot) ?? this.#blocks.get(ref)?.words[slot] ?? "";
  }

  /** The revision after which to ask for changes, now that the server tells `live`; undefined: nothing is missing. */
  missing(live: Live): number | undefined {
    if (this.#again !== undefined) return Math.min(this.#again, this.revision);
    if (live.revision <= this.revision) return undefined;
    const changed = live.recent.filter(({ typed, other }) => Math.max(typed, other) > this.revision);
    // Typing also makes a block theirs that Exo added, which the server says: asked for once.
    const isTexts = (ref: Ref) => this.#open.has(ref) && this.#blocks.get(ref)?.added === undefined;
    if (live.other > this.revision || live.since > this.revision || !changed.every(({ ref }) => isTexts(ref))) return this.revision;
    for (const { ref } of changed) if (!this.#unasked.has(ref)) this.#unasked.set(ref, this.revision);
    this.revision = live.revision;
    return undefined;
  }
  /** Takes what the server answered: what changed after `since`, or without it the whole surface. */
  take({ revision, order, blocks, gone }: News, since?: number): void {
    if (since === undefined) this.#blocks.clear();
    for (const ref of gone ?? []) this.#blocks.delete(ref);
    for (const block of blocks) this.#blocks.set(block.ref, block);
    this.#order = order ?? (since === undefined ? blocks.map(({ ref }) => ref) : this.#order);
    this.revision = Math.max(this.revision, revision);
    for (const [ref, from] of this.#unasked) if (since === undefined || from >= since) this.#unasked.delete(ref);
    if (since === undefined || (this.#again !== undefined && this.#again >= since)) this.#again = undefined;
  }

  /** The page has every text of the block open. */
  open(ref: Ref, words: (slot: string) => string | undefined): void {
    this.#open.set(ref, words);
  }
  /** It has them no more: their last words stay until the block is read again, which `missing` then asks for. */
  close(ref: Ref): void {
    const words = this.#open.get(ref);
    const block = this.#blocks.get(ref);
    if (words === undefined) return;
    this.#open.delete(ref);
    if (block !== undefined)
      this.#blocks.set(ref, { ...block, words: Object.fromEntries(block.slots.map((slot) => [slot, words(slot) ?? block.words[slot] ?? ""])) });
    const from = this.#unasked.get(ref);
    this.#unasked.delete(ref);
    if (from !== undefined) this.#again = Math.min(this.#again ?? from, from);
  }
}
