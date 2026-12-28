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
      all.push(said.trim() !== "" && isWeb(address) ? { as: "link", open: "[", inside: readMarks(said), close: `](${address})`, address } : whole);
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
      if (closes) pair(all, run);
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
const isStars = (one: Piece | Stars): one is Stars => typeof one !== "string" && "left" in one;
/** Joins the last stars with those before them that they close: two with two, one with one. */
function pair(all: (Piece | Stars)[], last: Stars): void {
  while (last.left > 0) {
    const from = all.findLastIndex((one) => isStars(one) && one !== last && one.opens && (Math.min(one.left, last.left) >= 2 || one.left * last.left % 2 === 1));
    const first = all[from];
    if (first === undefined || !isStars(first)) return;
    const many = Math.min(2, first.left, last.left);
    const mark = "*".repeat(many);
    const inside = all.slice(from + 1, -1).flatMap((one) => (isStars(one) ? (one.left > 0 ? ["*".repeat(one.left)] : []) : [one]));
    first.left -= many;
    last.left -= many;
    all.splice(from + 1, all.length, { as: many === 2 ? "bold" : "italics", open: mark, inside, close: mark }, last);
  }
}
const isWeb = (address: string) => /^https?:\/\//i.test(address) && URL.canParse(address);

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
