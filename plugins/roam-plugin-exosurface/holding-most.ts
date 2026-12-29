// Of all that was said, what has the most of the words sought, the newest first: for the conversation on the session's worker (said.ts) and
// for Exo's comments on the server (acts.ts), which are then one list.
import { excerptOf, soughtIn } from "./excerpt.ts";

/** The words of `words`, each once, upper and lower case alike, the longest first: an excerpt is of the first that is there. Each is sought as it was written, as a letter made small may be another one ("\u0130"). */
export const wordsSought = (words: string): readonly RegExp[] =>
  [...new Map(words.split(/\s+/).filter((word) => word !== "").map((word) => [word.toLowerCase(), word])).values()].toSorted((a, b) => b.length - a.length).map(soughtIn);

/** Where something said stands among all of it: its time, then its entry, which a comment has none of (0). */
export interface Said { readonly at: number; readonly entry: number }
/** The newest first. No two places are the same: no two comments on a surface have one time (threads-store.ts). */
export const newestFirst = (one: Said, other: Said): number => other.at - one.at || other.entry - one.entry;
/** More than the letters of one part have room for (`SAID_LETTERS`), as each takes 70 at least. */
const MOST = 100;
/**
 * Of all it is shown, in any order, what has the most of the words `sought`, the newest `MOST` of them. `held`: how many words
 * something must have to count, which goes up with what is found.
 */
export class HoldingMost<One extends Said> {
  readonly #sought: readonly RegExp[];
  #found: (One & { readonly words: string })[] = [];
  held: number;
  constructor(sought: readonly RegExp[], held = 1) {
    [this.#sought, this.held] = [sought, held];
  }
  look(text: string, one: One): void {
    const there = this.#sought.flatMap((word) => word.exec(text) ?? []);
    const [first] = there;
    if (first === undefined || there.length < this.held) return;
    if (there.length > this.held) [this.held, this.#found] = [there.length, []];
    this.#found.push({ ...one, words: excerptOf(text, text.indexOf(first), first.length) });
    if (this.#found.length > MOST * 4) this.#found = [...this.found];
  }
  get found(): readonly (One & { readonly words: string })[] { return this.#found.toSorted(newestFirst).slice(0, MOST); }
}
