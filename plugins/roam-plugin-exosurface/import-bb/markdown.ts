// The Markdown of a BB page as the lines a surface has: letters without marks. Read by the very parser BB draws it with, so
// that what BB shows as a star or an underscore stays one ("2*3", "a_b") and what it reads as a mark leaves none.
import { createRequire } from "node:module";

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

export type Line =
  | { readonly as: "plain"; readonly words: string }
  | { readonly as: "bullet"; readonly words: string; readonly under: readonly Line[] }
  | { readonly as: "heading"; readonly level: 1 | 2 | 3 | 4 | 5; readonly words: string }
  | { readonly as: "divider" }
  | { readonly as: "table"; readonly rows: readonly (readonly string[])[] };

/** The words of inline tokens. A link's address follows its words, as a surface has no links yet; a hard break is a new line. */
function wordsOf(tokens: readonly Token[]): string {
  let said = "";
  const open: { readonly from: number; readonly address: string }[] = [];
  for (const token of tokens) {
    if (token.type === "text" || token.type === "code_inline") said += token.content;
    else if (token.type === "softbreak") said += " ";
    else if (token.type === "hardbreak") said += "\n";
    else if (token.type === "image") said += `${wordsOf(token.children ?? [])} (${token.attrGet("src") ?? ""})`;
    else if (token.type === "link_open") open.push({ from: said.length, address: token.attrGet("href") ?? "" });
    else if (token.type === "link_close") {
      const { from = 0, address = "" } = open.pop() ?? {};
      if (address !== said.slice(from)) said += ` (${address})`;
    }
  }
  return said;
}

/** One line of a block, such as a cell or a label. */
export const inlineWords = (text: string): string => wordsOf(grammar.parseInline(text, {}).flatMap(({ children }) => children ?? []));

const plain = (words: string): Line[] => words.split("\n").filter((line) => line.trim() !== "").map((line) => ({ as: "plain", words: line }));

/** Text that may hold paragraphs, lists, headings and tables. */
export function linesOf(text: string): readonly Line[] {
  const tokens = grammar.parse(text, {})[Symbol.iterator]();
  const until = (end?: string): Line[] => {
    const lines: Line[] = [];
    for (let next = tokens.next(); next.done !== true && next.value.type !== end; next = tokens.next()) {
      const token = next.value;
      switch (token.type) {
        case "inline":
          lines.push(...plain(wordsOf(token.children ?? [])));
          break;
        case "fence":
        case "code_block":
          lines.push(...plain(token.content));
          break;
        case "hr":
          lines.push({ as: "divider" });
          break;
        case "heading_open": {
          const level = Math.min(5, Number(token.tag.slice(1))) as 1 | 2 | 3 | 4 | 5;
          lines.push({ as: "heading", level, words: until("heading_close").map((line) => ("words" in line ? line.words : "")).join(" ") });
          break;
        }
        case "list_item_open": {
          const under = until("list_item_close");
          const first = under[0]?.as === "plain" ? under.shift() : undefined;
          const number = token.info === "" ? "" : `${token.info}${token.markup} `;
          lines.push({ as: "bullet", words: number + (first?.as === "plain" ? first.words : ""), under });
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
  const tableRows = (): string[][] => {
    const rows: string[][] = [];
    for (let next = tokens.next(); next.done !== true && next.value.type !== "table_close"; next = tokens.next()) {
      if (next.value.type === "tr_open") rows.push([]);
      else if (next.value.type === "inline") rows.at(-1)?.push(wordsOf(next.value.children ?? []));
    }
    return rows;
  };
  return until();
}

/** How many places of a text are bold or italic in BB. */
export function styledIn(text: string): number {
  const count = (tokens: readonly Token[]): number => tokens.reduce((sum, { type, children }) => sum + (type === "strong_open" || type === "em_open" ? 1 : 0) + count(children ?? []), 0);
  return count(grammar.parse(text, {}));
}
