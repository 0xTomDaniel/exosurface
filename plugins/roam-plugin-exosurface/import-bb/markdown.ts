// The Markdown of a BB page as the lines a surface has. Read by the very parser BB draws it with, so that what BB shows as a star or
// an underscore stays one ("2*3", "a_b"); what it shows as bold, italics, code or a link is written with the marks a surface reads.
import { createRequire } from "node:module";
import { readMarks } from "../editor/word-marks.ts";

interface Token {
  readonly type: string;
  readonly tag: string;
  readonly info: string;
  readonly markup: string;
  readonly content: string;
  readonly children: readonly Token[] | null;
  attrGet(name: string): string | null;
}
interface Parser {
  parse(text: string, env: object): readonly Token[];
  parseInline(text: string, env: object): readonly Token[];
}
// BB's own copy: this package has none, and another version could read a page otherwise.
const bb = createRequire(new URL("../../bb-plugin-exosurface/legacy/surface/src/markdown.ts", import.meta.url));
const grammar = new (bb("markdown-it") as new () => Parser)();

/** Letters, or a part with a look as BB shows it. A surface's own reader of marks (editor/word-marks.ts) gives the same form. */
export type Look = string | Styled;
interface Styled { readonly as: "bold" | "italics" | "code" | "link"; readonly inside: readonly Look[]; readonly address?: string }
/** One line of Markdown. `words`: its letters without marks, a link's address after its words. */
export interface Said { readonly words: string; readonly look: readonly Look[] }

export type Line =
  | ({ readonly as: "plain" } & Said)
  | ({ readonly as: "bullet"; readonly under: readonly Line[] } & Said)
  | ({ readonly as: "heading"; readonly level: 1 | 2 | 3 | 4 | 5 } & Said)
  | { readonly as: "divider" }
  | { readonly as: "table"; readonly rows: readonly (readonly Said[])[] };

/** The letters alone. The address of a link stands after its words, unless they are the same. */
export const lettersOf = (look: readonly Look[]): string => look.map((one) => {
  if (typeof one === "string") return one;
  const words = lettersOf(one.inside);
  return one.address === undefined || one.address === words ? words : `${words} (${one.address})`;
}).join("");
const saidOf = (look: readonly Look[]): Said => ({ words: lettersOf(look), look });
/** Several as one, with `between` between them. */
export const joined = (all: readonly Said[], between: string): Said => saidOf(all.flatMap(({ look }, at) => (at === 0 ? look : [between, ...look])));
const letters = (words: string): Said => ({ words, look: words === "" ? [] : [words] });

const LOOKS: Readonly<Record<string, Styled["as"]>> = { strong_open: "bold", em_open: "italics", link_open: "link" };
/** What BB shows of inline tokens. A hard break is a new line. */
function lookOf(tokens: readonly Token[]): Look[] {
  const open: { readonly as?: Styled["as"]; readonly address?: string; readonly inside: Look[] }[] = [{ inside: [] }];
  const put = (one: Look) => open.at(-1)?.inside.push(one);
  for (const token of tokens) {
    const { [token.type]: as } = LOOKS;
    if (as !== undefined) open.push({ as, inside: [], ...(as === "link" && { address: token.attrGet("href") ?? "" }) });
    else if (["strong_close", "em_close", "link_close"].includes(token.type)) {
      const { as: ended, ...rest } = open.pop() ?? { inside: [] };
      if (ended !== undefined && rest.inside.length > 0) put({ as: ended, ...rest });
    } else if (token.type === "code_inline") put({ as: "code", inside: [token.content] });
    else if (token.type === "text") put(token.content);
    else if (token.type === "softbreak") put(" ");
    else if (token.type === "hardbreak") put("\n");
    else if (token.type === "image") put(`${lettersOf(lookOf(token.children ?? []))} (${token.attrGet("src") ?? ""})`);
  }
  return open.flatMap(({ inside }) => inside);
}

/** One line of a block, such as a cell or a label. */
export const inline = (text: string): Said => saidOf(lookOf(grammar.parseInline(text, {}).flatMap(({ children }) => children ?? [])));
export const inlineWords = (text: string): string => inline(text).words;

/** The same line by line; a look that goes over a break is one on each side of it. */
function linesIn(look: readonly Look[]): Look[][] {
  const lines: Look[][] = [[]];
  for (const one of look) {
    const parts: Look[][] = typeof one === "string" ? one.split("\n").map((part) => (part === "" ? [] : [part])) : linesIn(one.inside).map((inside) => (inside.length === 0 ? [] : [{ ...one, inside }]));
    for (const [at, part] of parts.entries()) {
      if (at > 0) lines.push([]);
      lines.at(-1)?.push(...part);
    }
  }
  return lines;
}
const plain = (look: readonly Look[]): Line[] => linesIn(look).map(saidOf).filter(({ words }) => words.trim() !== "").map((said) => ({ as: "plain", ...said }));

/** A look in a line. `said`: its kind, its letters and where it leads. `place`: that, which of the same letters in the line it is, and the line. */
export interface Placed { readonly said: string; readonly place: string }
/** Each part of a line with a look. */
export function looksIn(line: readonly Look[]): Placed[] {
  const all = lettersOf(line);
  // Stars and the like may be letters in BB and marks to a surface: the line is the same one without them.
  const own = all.replace(/[*`[\]\s]/g, "");
  const walk = (look: readonly Look[], from: number): Placed[] => {
    let at = from;
    return look.flatMap((one) => {
      const start = at;
      at += lettersOf([one]).length;
      if (typeof one === "string") return [];
      const words = lettersOf(one.inside);
      let before = 0;
      for (let next = all.indexOf(words); next >= 0 && next < start; next = all.indexOf(words, next + 1)) before += 1;
      const said = `${one.as} ${words}${one.address === undefined ? "" : ` (${one.address})`}`;
      return [{ said, place: JSON.stringify([said, before, own]) }, ...walk(one.inside, start)];
    });
  };
  return walk(line, 0);
}
const placesIn = (line: readonly Look[]): string[] => looksIn(line).map(({ place }) => place);
/** Those of `all` that are not in `others`, each of which stands for one. */
function without(all: readonly string[], others: readonly string[]): string[] {
  const left = [...others];
  return all.filter((one) => {
    const at = left.indexOf(one);
    if (at >= 0) left.splice(at, 1);
    return at < 0;
  });
}

const MARKS = { bold: "**", italics: "*", code: "`" } as const;
/**
 * The words with marks, for a line of a surface that draws them: every look that the surface's reader finds again just as BB shows it. One
 * that it would not, such as bold inside a word, leaves its letters without a mark, and so does one that would give other letters a look.
 */
export function marked({ look }: Said): string {
  const wanted = placesIn(look);
  const write = (all: readonly Look[], on: ReadonlySet<Look>): string => all.map((one) => {
    if (typeof one === "string") return one;
    const inside = write(one.inside, on);
    if (one.as === "link") return on.has(one) ? `[${inside}](${one.address ?? ""})` : lettersOf([{ ...one, inside: [inside] }]);
    return on.has(one) ? MARKS[one.as] + inside + MARKS[one.as] : inside;
  }).join("");
  const parts = (all: readonly Look[]): Look[] => all.flatMap((one) => (typeof one === "string" ? [] : [one, ...parts(one.inside)]));
  /** How many looks are not found again, and how many are found that BB does not show. */
  const wrong = (on: ReadonlySet<Look>) => {
    const read = placesIn(readMarks(write(look, on)));
    return { missing: without(wanted, read).length, more: without(read, wanted).length };
  };
  const every = new Set(parts(look));
  const { missing, more } = wrong(every);
  if (missing + more === 0) return write(look, every);
  const on = new Set<Look>();
  let best = wrong(on);
  for (const one of every) {
    const now = wrong(on.add(one));
    if (now.missing < best.missing && now.more <= best.more) best = now;
    else on.delete(one);
  }
  return write(look, on);
}

/** Text that may hold paragraphs, lists, headings and tables. */
export function linesOf(text: string): readonly Line[] {
  const tokens = grammar.parse(text, {})[Symbol.iterator]();
  const until = (end?: string): Line[] => {
    const lines: Line[] = [];
    for (let next = tokens.next(); next.done !== true && next.value.type !== end; next = tokens.next()) {
      const token = next.value;
      switch (token.type) {
        case "inline":
          lines.push(...plain(lookOf(token.children ?? [])));
          break;
        case "fence":
        case "code_block":
          lines.push(...plain([token.content]));
          break;
        case "hr":
          lines.push({ as: "divider" });
          break;
        case "heading_open": {
          const level = Math.min(5, Number(token.tag.slice(1))) as 1 | 2 | 3 | 4 | 5;
          lines.push({ as: "heading", level, ...joined(until("heading_close").flatMap((line) => ("words" in line ? [line] : [])), " ") });
          break;
        }
        case "list_item_open": {
          const under = until("list_item_close");
          const first = under[0]?.as === "plain" ? under.shift() : undefined;
          const number = token.info === "" ? "" : `${token.info}${token.markup} `;
          lines.push({ as: "bullet", ...joined([letters(number), ...(first?.as === "plain" ? [first] : [])], ""), under });
          break;
        }
        case "table_open":
          lines.push({ as: "table", rows: tableRows() });
          break;
        default: // Paragraphs, quotes and lists: what they hold comes by itself.
      }
    }
    return lines;
  };
  const tableRows = (): Said[][] => {
    const rows: Said[][] = [];
    for (let next = tokens.next(); next.done !== true && next.value.type !== "table_close"; next = tokens.next()) {
      if (next.value.type === "tr_open") rows.push([]);
      else if (next.value.type === "inline") rows.at(-1)?.push(saidOf(lookOf(next.value.children ?? [])));
    }
    return rows;
  };
  return until();
}
