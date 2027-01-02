// When a person's change is finished, and which blocks Exo is asked to look at for it. It hands out refs, never words, and
// has no clock: every call says what time it is, and `due` says when to ask again.
import type { Ref } from "./blocks.ts";

/** Milliseconds since the epoch. */
type Time = number;

/** A request to Exo in a line. */
export const ASK = /(^|\s)@(pi|exo)\b[:,]?/i;

/** What a block says to Exo. No words: a blank line. */
export interface Said {
  readonly kind: string;
  readonly words: string;
}

/** The surface at one moment. */
export interface Lines {
  /** null: the block is not there. */
  readonly said: (ref: Ref) => Said | null;
  /** All its blocks in reading order. */
  readonly order: () => readonly Ref[];
}

/** One act of the person's, an undo or redo too, and never one of Exo's. */
export interface Change {
  readonly at: Time;
  /** Every block it touched. One that says the same before and after, as in a sort, is no change of its own. */
  readonly refs: readonly Ref[];
  readonly before: Lines;
  readonly after: Pick<Lines, "said">;
  /** The person is still typing. */
  readonly typing?: boolean;
  /** The blocks the person moved, as one. Of a section, its heading. */
  readonly moved?: readonly Ref[] | undefined;
  /** Many lines cleared at once, or put back: none of them is one the person is still writing. */
  readonly cleared?: boolean | undefined;
}

/** Where the person is. */
export interface Here {
  /** The line the cursor is in, with its words. */
  readonly line: { readonly ref: Ref; readonly words: string } | null;
  /** The block menu that "/" opened in that line is open. */
  readonly slash: boolean;
  /** Another menu is open, a block is dragged, or an input method is still composing a word. */
  readonly busy: boolean;
  /** A look is on its way. */
  readonly looking: boolean;
}

/** After a finished change; after a letter: on a finished sentence, on another whole thought, in the middle of a sentence. */
const DONE = 2500;
const SAID = 4000;
const MID = 6000;
export const CUT = 15_000;
/** Asked again after this long: with a menu, a drag or a word open; with a look on its way. */
const BUSY = 1500;
const LOOKING = 4000;
/** What a block said that an act was to tell and did not: unlike anything it says now. */
const NOT_TOLD: Said = { kind: "not told", words: "?" };
/** A sentence that goes on. */
const OPEN = /([\s,:;(\u2013\u2014-]|\b(a|an|the|and|or|but|to|of|for|with|in|on|at|from|by|is|are|that|if|when|because|my|your|our))$/i;
/** A sentence that is over, in any script, also with a space behind it. One that ends in dots may still go on. */
const OVER = /(?<!\.)\p{Sentence_Terminal}["'\p{Pi}\p{Pf}\p{Pe}]*\s*$/u;
/** A stop that may end none: behind a single letter, as in "e.g.", or a number alone in its line, as a list begins. Behind a longer word it counts as an end, also in "etc.". */
const SHORT = /(?:(?<![\p{L}\p{M}\p{N}]|\p{L}['’])\p{L}\p{M}*|(?<=^|\n)[^\S\n]*["'\p{Pi}\p{Ps}]*\p{N}+(?:\.\p{N}+)*)\.["'\p{Pi}\p{Pf}\p{Pe}]*\s*$/u;
/** The start of a request. */
const ASKING = /(^|\s)@(p|e|ex)?$/i;

export class FinishedChanges {
  /** What each block changed since the last look said before its first change. */
  readonly #before = new Map<Ref, Said | null>();
  readonly #moved = new Set<Ref>();
  readonly #cleared = new Set<Ref>();
  /** The reading order with the changed blocks that are gone, where they stood. */
  #order: readonly Ref[] = [];
  #due: Time | null = null;
  #last: Time = 0;
  #typing = false;
  #paused = false;

  /** When to call `finished` next. null: there is nothing to wait for. */
  get due(): Time | null {
    return this.#due;
  }

  /** When what still stands open, as an unsent request or a line beside an open menu, is waited for no more, unless the person goes on. What is `due` is looked at all the same. */
  get rests(): Time {
    return this.#last + CUT;
  }

  /** Whether anything the person changed is still to be looked at. What says again what it said before is not. */
  waits(at: Time, now: Pick<Lines, "said">): boolean {
    if (at >= this.rests) return false;
    return this.#moved.size > 0 || [...this.#before].some(([ref, before]) => !sameSaid(before, now.said(ref)));
  }

  changed({ at, refs, before, after, typing = false, moved = [], cleared = false }: Change): void {
    if (this.#paused) return;
    const changed = refs.filter((ref) => !sameSaid(before.said(ref), after.said(ref)));
    if (changed.some((ref) => !this.#before.has(ref))) this.#order = this.#withGone(before.order());
    for (const ref of changed) {
      if (!this.#before.has(ref)) this.#before.set(ref, before.said(ref));
      if (cleared) this.#cleared.add(ref);
    }
    for (const ref of moved) this.#moved.add(ref);
    this.#wait(at, typing);
  }

  /** The person types where nothing is changed yet, as in a number's field, or gave up a pick from the block menu. */
  typing(at: Time): void {
    this.#wait(at, true);
  }

  /** The person left this line. */
  left(at: Time, ref: Ref): void {
    if (this.#typing || this.#before.has(ref)) this.#wait(at, false);
  }

  /** The line went to Exo as a request, so it needs no look. */
  asked(ref: Ref): void {
    this.#settle(ref);
  }

  /** Whether Exo is paused. Either way, nothing from before is named any more. */
  pause(paused: boolean): void {
    this.#paused = paused;
    this.#before.clear();
    this.#moved.clear();
    this.#cleared.clear();
    this.#due = null;
  }

  /** The blocks to look at now, in reading order. Empty: none. null: not yet, ask again at `due`. */
  finished(at: Time, now: Lines, here: Here): readonly Ref[] | null {
    if (this.#due === null || at < this.#due) return null;
    const until = this.#notBefore(at, here);
    this.#due = until;
    return until === null ? this.takeAlong(now, here) : null;
  }

  /** What is finished now, without waiting: for an act that Exo hears of anyway, so that no look is asked for it later. */
  takeAlong(now: Lines, here: Here): readonly Ref[] {
    const named = new Set<Ref>();
    for (const [ref, before] of this.#before) {
      if (!this.#cleared.has(ref) && isOpen(ref, here)) continue;
      if (!sameSaid(before, now.said(ref))) named.add(ref);
      this.#settle(ref);
    }
    for (const ref of this.#moved) {
      if (isOpen(ref, here)) continue;
      if (now.said(ref)?.words) named.add(ref);
      this.#moved.delete(ref);
    }
    return named.size === 0 ? [] : this.#withGone(now.order(), named).filter((ref) => named.has(ref));
  }

  /** The act that took these along did not reach Exo: they go with the next look. */
  notTold(at: Time, refs: readonly Ref[], now: Lines): void {
    if (this.#paused || refs.length === 0) return;
    const order = this.#withGone(now.order());
    this.#order = [...order, ...refs.filter((ref) => !order.includes(ref))];
    for (const ref of refs) this.#before.set(ref, NOT_TOLD);
    this.#wait(at, false);
  }

  #wait(at: Time, typing: boolean): void {
    if (this.#paused) return;
    this.#last = at;
    this.#typing = typing;
    this.#due = at + (typing ? SAID : DONE);
  }

  /** Until when no look may start. null: it may now. */
  #notBefore(at: Time, { line, busy, looking }: Here): Time | null {
    const words = line?.words ?? "";
    // Early only for a finished sentence; else it asks when it always did, so nothing waits longer.
    const isEarly = this.#typing && at < this.#last + MID;
    if (isEarly && (busy || looking || !OVER.test(words) || SHORT.test(words))) return this.#last + MID;
    if (busy) return at + BUSY;
    if (this.#typing && words.trim() !== "" && OPEN.test(words) && !OVER.test(words) && at < this.#last + CUT)
      return this.#last + CUT;
    return looking ? at + LOOKING : null;
  }

  #settle(ref: Ref): void {
    this.#before.delete(ref);
    this.#cleared.delete(ref);
  }

  /** `order` with each changed block that is not in it, or each of `wanted`, behind the one it stood behind. */
  #withGone(order: readonly Ref[], wanted: { readonly has: (ref: Ref) => boolean } = this.#before): readonly Ref[] {
    const there = new Set(order);
    const gone = new Map<Ref | null, Ref[]>([[null, []]]);
    let last: Ref | null = null;
    for (const ref of this.#order) {
      if (there.has(ref)) last = ref;
      else if (wanted.has(ref)) gone.set(last, [...(gone.get(last) ?? []), ref]);
    }
    return [...(gone.get(null) ?? []), ...order.flatMap((ref) => [ref, ...(gone.get(ref) ?? [])])];
  }
}

/** A blank line says as little as none. */
function sameSaid(a: Said | null, b: Said | null): boolean {
  const words = a?.words ?? "";
  return words === (b?.words ?? "") && (words === "" || a?.kind === b?.kind);
}

/** The person is in the line, and a request or a pick from the block menu may still come of it. */
function isOpen(ref: Ref, { line, slash }: Here): boolean {
  return line?.ref === ref && (slash || ASK.test(line.words) || ASKING.test(line.words));
}
