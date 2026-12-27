// Our entry in the text of a `pi.json`: JSON with `//` comments and commas before a closing bracket, as Pi Roam reads it.
// Everything else in the text stays, byte for byte.
// Its own reader: of two equal keys jsonc-parser 3.3.1 edits the first, where JSON, and so Pi Roam, reads the last.
import { isDeepStrictEqual } from "node:util";
import { ENTRY_TEXT, HomesStayKind, KIND_TEXT } from "./contract.ts";

const ENTRY: unknown = JSON.parse(ENTRY_TEXT);
const KINDS_TEXT = `"kinds": { ${KIND_TEXT} }`;

/** `text` with our entry in it, `text` itself when it is there already; undefined when it is no `pi.json` to add it to. */
export function withEntry(text: string): string | undefined {
  // Pi Roam takes an empty file for `{}`.
  if (text.trim() === "") return `${text}{\n  ${KINDS_TEXT}\n}\n`;
  const plain = blanked(text);
  const before = parsed(plain);
  if (!isObject(before)) return undefined;
  const { kinds = {} } = before;
  if (!isObject(kinds)) return undefined;
  if (isDeepStrictEqual(kinds[HomesStayKind.name], ENTRY)) return text;

  const top = plain.indexOf("{");
  const kindsAt = valueOf(plain, top, "kinds");
  const ours = kindsAt && valueOf(plain, kindsAt.from, HomesStayKind.name);
  let after: string;
  if (ours !== undefined) after = text.slice(0, ours.from) + ENTRY_TEXT + text.slice(ours.to);
  else if (kindsAt !== undefined) after = withMember(text, plain, kindsAt.from, KIND_TEXT);
  else after = withMember(text, plain, top, KINDS_TEXT);
  // What is written is what was there and our entry, or nothing is written.
  const wanted = { ...before, kinds: { ...kinds, [HomesStayKind.name]: ENTRY } };
  return isDeepStrictEqual(parsed(blanked(after)), wanted) ? after : undefined;
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function parsed(plain: string): unknown {
  try {
    return JSON.parse(plain.replace(/^\uFEFF/u, " ")) as unknown;
  } catch {
    return undefined;
  }
}

/** `text` with its comments, then the commas before a closing bracket, as spaces: every position stays the text's. */
function blanked(text: string): string {
  const blank = (part: string) => (part.startsWith('"') ? part : " ".repeat(part.length));
  return text.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*/gu, blank).replace(/"(?:\\.|[^"\\])*"|,(?=\s*[}\]])/gu, blank);
}

/** Where the value of member `name` of the object that opens at `open` stands; of two, the last, as JSON reads it. */
function valueOf(plain: string, open: number, name: string): { readonly from: number; readonly to: number } | undefined {
  let found: { from: number; to: number } | undefined;
  let depth = 0;
  let key: string | undefined;
  let from = open + 1;
  // Strings whole, so that no bracket in one counts.
  for (const { 0: token, index } of plain.slice(open).matchAll(/"(?:\\.|[^"\\])*"|[{}[\],:]/gu)) {
    const at = open + index;
    if (depth === 1 && (token === "," || token === "}")) {
      if (key === name) found = { from, to: from + plain.slice(from, at).trimEnd().length };
      key = undefined;
    }
    if (token === "{" || token === "[") depth++;
    else if (token === "}" || token === "]") depth--;
    else if (depth === 1 && key === undefined && token.startsWith('"')) key = JSON.parse(token) as string;
    else if (depth === 1 && token === ":") from = at + 1 + (/^\s*/u.exec(plain.slice(at + 1))?.[0].length ?? 0);
    if (depth === 0) break;
  }
  return found;
}

/** `text` with `member` put first in the object that opens at `open`: on a line of its own when the brace ends its line. */
function withMember(text: string, plain: string, open: number, member: string): string {
  const rest = plain.slice(open + 1);
  const comma = rest.trimStart().startsWith("}") ? "" : ",";
  const lineEnd = /^[^\S\n]*\n/u.exec(rest);
  if (lineEnd === null) return `${text.slice(0, open + 1)} ${member}${comma}${comma === "" && !rest.startsWith(" ") ? " " : ""}${text.slice(open + 1)}`;
  const at = open + 1 + lineEnd[0].length;
  const lineStart = plain.lastIndexOf("\n", open) + 1;
  // A byte order mark is white space to a pattern, and no indent.
  const outer = /^[^\S\n\uFEFF]*/u.exec(plain.slice(lineStart))?.[0] ?? "";
  const indent = comma === "" ? `${outer}  ` : (/(?:^|\n)([^\S\n]*)\S/u.exec(plain.slice(at))?.[1] ?? "");
  return `${text.slice(0, at)}${indent}${member}${comma}${text[at - 2] === "\r" ? "\r\n" : "\n"}${text.slice(at)}`;
}
