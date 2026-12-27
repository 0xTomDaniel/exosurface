// Runs in the demo's page: gives its script `finishedChanges`, the editor's module on the prototype's blocks, and tells of the
// refs it names what the prototype tells its agent: the words before and after. It goes when the page stands on the live
// document (#448).
import type { Ref } from "../editor/blocks.ts";
import { ASK, type Change, FinishedChanges, type Here, type Lines, type Said } from "../editor/finished-changes.ts";

interface PageBlock {
  readonly type: string;
}
type Blocks = Readonly<Record<Ref, PageBlock | null | undefined>>;

/** What the agent is told of one change, or of all lines cleared or put back at once. */
type Told =
  | { readonly block: Ref; readonly was: string | null; readonly now: string | null; readonly turned?: string }
  | { readonly block: Ref; readonly moved: string }
  | { readonly did: string; readonly lines: number };

interface PageReading {
  /** What a block says to the agent. */
  readonly words: (block: PageBlock | null | undefined) => string;
  readonly order: (blocks: Blocks) => readonly Ref[];
}
interface PageChange extends Omit<Change, "refs" | "before" | "after"> {
  readonly before: Blocks;
  /** Only the blocks it touched. */
  readonly after: Blocks;
}

class PageChanges {
  readonly #changes = new FinishedChanges();
  readonly #read: PageReading;
  /** What each changed block said before, until it is told. */
  readonly #was = new Map<Ref, Said | null>();
  readonly #cleared = new Set<Ref>();

  constructor(read: PageReading) {
    this.#read = read;
  }

  get due(): number | null {
    return this.#changes.due;
  }

  get waiting(): boolean {
    return this.#changes.waiting;
  }

  changed({ before, after, ...how }: PageChange): void {
    const [was, now] = [this.#lines(before), this.#lines(after)];
    const refs = Object.keys(after);
    for (const ref of refs) {
      if (!this.#was.has(ref)) this.#was.set(ref, was.said(ref));
      if (how.cleared) this.#cleared.add(ref);
    }
    this.#changes.changed({ ...how, refs, before: was, after: now });
  }

  typing(at: number): void {
    this.#changes.typing(at);
  }

  left(at: number, ref: Ref): void {
    this.#changes.left(at, ref);
  }

  asked(ref: Ref): void {
    this.#was.delete(ref);
    this.#changes.asked(ref);
  }

  pause(paused: boolean): void {
    this.#was.clear();
    this.#cleared.clear();
    this.#changes.pause(paused);
  }

  /** What to tell the agent now; null: not yet. */
  finished(at: number, blocks: Blocks, here: Here): readonly Told[] | null {
    // Such a line went out as a request already.
    for (const ref of this.#was.keys()) if (blocks[ref]?.type === "ask") this.asked(ref);
    const now = this.#lines(blocks);
    const refs = this.#changes.finished(at, now, here);
    if (!refs) return null;
    const told: Told[] = [];
    const moves: Told[] = [];
    let [cleared, restored] = [0, 0];
    // As the prototype told them, which the drives' pictures hold: in the order they were changed, then the moves.
    const inTurn = [...this.#was.keys()].filter((ref) => refs.includes(ref));
    for (const block of new Set([...inTurn, ...refs])) {
      const [was, is] = [this.#was.get(block), now.said(block)];
      const turned = was?.words && is?.words && was.kind !== is.kind ? { turned: is.kind } : {};
      const words = is?.words ?? "";
      if (was === undefined || (was?.words === words && !("turned" in turned))) moves.push({ block, moved: words });
      else if (this.#cleared.has(block) && !words) cleared++;
      else if (this.#cleared.has(block) && !was?.words) restored++;
      else told.push({ block, was: (was?.words ?? "") || null, now: words || null, ...turned });
      this.#was.delete(block);
    }
    told.push(...moves);
    if (cleared) told.push({ did: "cleared all but kept", lines: cleared });
    if (restored) told.push({ did: "put back what was cleared", lines: restored });
    this.#cleared.clear();
    // What is left and says something else is held; the rest came to nothing.
    for (const [ref, was] of this.#was) if ((was?.words ?? "") === (now.said(ref)?.words ?? "")) this.#was.delete(ref);
    return told;
  }

  #lines(blocks: Blocks): Lines {
    return {
      said: (ref) => {
        const block = blocks[ref];
        return block ? { kind: block.type, words: this.#read.words(block) } : null;
      },
      order: () => this.#read.order(blocks),
    };
  }
}

Object.assign(globalThis, { finishedChanges: { ASK, open: (read: PageReading) => new PageChanges(read) } });
