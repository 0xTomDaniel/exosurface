// The marks in a line's words: **bold**, *italics*, `code` and [words](address). They stay in the words as letters; this says which
// letters they are. Pure. Written here, not taken from the Markdown parser the page has for Exo's own texts: that one tells no places
// of its marks, takes more marks than these, and would read 2*3 and 4*5 as italics.

/** Letters as they are, or marked ones: the marks and what is `inside` are, one after the other, the letters of the words. */
export type Piece = string | Marked;
interface Marked {
  readonly as: "bold" | "italics" | "code" | "link";
  readonly open: string;
  readonly inside: readonly Piece[];
  readonly close: string;
  /** A link's: http or https. */
  readonly address?: string;
}
/** Stars that may be marks: how many are not used yet. */
interface Stars {
  left: number;
  readonly opens: boolean;
  readonly closes: boolean;
}

const CODE = /`([^\s`](?:[^`]*[^\s`])?)`/y;
/** An address may hold a pair of brackets, as those of an encyclopedia do. */
const LINK = /\[([^[\]]+)\]\(((?:[^\s()]|\([^\s()]*\))*)\)/y;
const STARS = /\*+/y;
const PLAIN = /[^*`[]+|[`[]/y;

/** The words in pieces. */
export function readMarks(words: string): readonly Piece[] {
  if (!/[*`[]/.test(words)) return words === "" ? [] : [words];
  const all: (Piece | Stars)[] = [];
  const open = new Open();
  let at = 0;
  const take = (what: RegExp) => {
    what.lastIndex = at;
    const found = what.exec(words);
    if (found) at += found[0].length;
    return found;
  };
  while (at < words.length) {
    const start = at;
    const code = take(CODE);
    if (code?.[1] !== undefined) {
      all.push({ as: "code", open: "`", inside: [code[1]], close: "`" });
      continue;
    }
    const link = take(LINK);
    if (link) {
      const [whole, said = "", address = ""] = link;
      // The letters of one that leads nowhere are all to be seen.
      all.push(said.trim() !== "" && isWeb(address, withoutMarks(said)) ? { as: "link", open: "[", inside: readMarks(said), close: `](${address})`, address } : whole);
      continue;
    }
    const [stars] = take(STARS) ?? [];
    if (stars === undefined) {
      all.push(take(PLAIN)?.[0] ?? "");
      continue;
    }
    const [before, after] = [words.slice(Math.max(0, start - 2), start), words.slice(at, at + 1)];
    // Not after a letter or a digit: 2*3 is no mark. Nor is a star with a space on its inner side, as that of a list.
    const [opens, closes] = [/\S/.test(after) && !/[\p{L}\p{N}]$/u.test(before), /\S$/.test(before)];
    if (stars.length > 3 || !(opens || closes)) all.push(stars);
    else {
      const run: Stars = { left: stars.length, opens, closes };
      all.push(run);
      if (closes) pair(all, open, run);
      if (opens && run.left > 0) open.add(all.length - 1, run);
    }
  }
  const pieces: Piece[] = [];
  for (const one of all) {
    const piece = typeof one === "string" || "as" in one ? one : "*".repeat(one.left);
    const last = pieces.at(-1);
    if (typeof piece === "string" && typeof last === "string") pieces[pieces.length - 1] = last + piece;
    else if (piece !== "") pieces.push(piece);
  }
  return pieces;
}
/** Marks go no deeper in each other than this: whoever draws them goes as deep. */
const DEEPEST = 20;
const isStars = (one: Piece | Stars): one is Stars => typeof one !== "string" && "left" in one;
const depthOf = (pieces: readonly (Piece | Stars)[]): number => pieces.reduce((most, one) => Math.max(most, typeof one === "string" || isStars(one) ? 0 : 1 + depthOf(one.inside)), 0);
/** The stars that a later one may close, by how many are left of them, each list in the order of the words: the last is found without a look at the others. */
class Open {
  readonly #by: readonly (readonly [readonly number[], number[]])[] = [[[1, 3], []], [[2, 3], []], [[1, 2, 3], []]];
  add(at: number, { left }: Stars): void {
    this.#by[left - 1]?.[1].push(at);
  }
  /** Where the last is that so many stars may close: two with two, one with one. */
  last(many: number): number {
    return Math.max(-1, ...(this.#by[many - 1]?.[0] ?? []).map((left) => this.#by[left - 1]?.[1].at(-1) ?? -1));
  }
  /** What is from there on can be closed no more. */
  dropFrom(at: number): void {
    for (const [, all] of this.#by) while ((all.at(-1) ?? -1) >= at) all.pop();
  }
}
/** Joins the last stars with those before them that they close. */
function pair(all: (Piece | Stars)[], open: Open, last: Stars): void {
  while (last.left > 0) {
    const from = open.last(last.left);
    const first = all[from];
    if (first === undefined || !isStars(first)) return;
    const many = Math.min(2, first.left, last.left);
    const mark = "*".repeat(many);
    const inside = all.slice(from + 1, -1).flatMap((one) => (isStars(one) ? (one.left > 0 ? ["*".repeat(one.left)] : []) : [one]));
    if (depthOf(inside) >= DEEPEST) {
      open.dropFrom(0);
      return;
    }
    open.dropFrom(from);
    first.left -= many;
    last.left -= many;
    if (first.left > 0) open.add(from, first);
    all.splice(from + 1, all.length, { as: many === 2 ? "bold" : "italics", open: mark, inside, close: mark }, last);
  }
}
/** An address of the web that shows whom it leads to: no name and password in it, and words that are an address themselves are of the same place. */
function isWeb(address: string, said: string): boolean {
  const to = /^https?:\/\//i.test(address) ? read(address) : null;
  if (to?.username !== "" || to.password !== "") return false;
  const words = said.replace(/\p{Cf}/gu, "").trim();
  if (!/^(?:https?:\/\/|www\.)\S*$/i.test(words)) return true;
  const shown = read(/^www/i.test(words) ? `https://${words}` : words);
  return placeOf(shown) === placeOf(to);
}
/** Not URL.parse: Safari has that only since 18. */
const read = (address: string) => (URL.canParse(address) ? new URL(address) : null);
const placeOf = (one: URL | null) => one?.host.replace(/^www\./, "");

/** The words as they are read where they stand elsewhere: in a list, in a name. */
export const withoutMarks = (words: string): string => partsOf(readMarks(words)).map(({ said, isMark }) => (isMark ? "" : said)).join("");
const partsOf = (pieces: readonly Piece[]): readonly { readonly said: string; readonly isMark: boolean }[] =>
  pieces.flatMap((one) => (typeof one === "string" ? [{ said: one, isMark: false }] : [{ said: one.open, isMark: true }, ...partsOf(one.inside), { said: one.close, isMark: true }]));

/** The place `at` in the words; for one between the letters of a mark, or of marks side by side, their nearer end. */
export function besideMarks(words: string, at: number): number {
  const all = partsOf(readMarks(words)).map(({ said, isMark }) => (isMark ? "*" : " ").repeat(said.length)).join("");
  if (all[at - 1] !== "*" || all[at] !== "*") return at;
  const [from, to] = [all.lastIndexOf(" ", at) + 1, all.indexOf(" ", at)];
  const end = to < 0 ? all.length : to;
  return at - from < end - at ? from : end;
}
