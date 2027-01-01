// What a key, a pick from the slash list or a paste does to the lines of a surface: the edits of one operation of the live
// document, and where the cursor is after it. Pure: it knows no page and no host, and changes nothing itself.
import type { Edit as DocumentEdit } from "../../roam-page-code/built/live-document.js";
import type { BlockBody, Ref } from "./blocks.ts";
import { inGroup } from "./keeping.ts";
import type { SurfaceBlock, Words } from "./surface-page.ts";
import { timeOf } from "./values.ts";

/** The blocks in reading order, and their words with everything typed so far. */
export interface Lines {
  readonly blocks: readonly (SurfaceBlock & { readonly keep?: object | null })[];
  readonly words: Words;
}
type Line = Lines["blocks"][number];

/** The cursor before letter `at` of a line's main words; with letters selected, `to` is where they end. */
export interface Selection {
  readonly ref: Ref;
  readonly at: number;
  readonly to: number;
}
export type Act =
  | { readonly do: "enter" }
  | { readonly do: "backspace" }
  | { readonly do: "pick"; readonly pick: Pick }
  /** A letter was typed right before the cursor: a marker at the line's start makes that block of it. */
  | { readonly do: "typed" }
  | { readonly do: "paste"; readonly text: string };

/** A kind of block in the slash list. */
export interface Pick {
  readonly kind: "text" | "h1" | "h2" | "bullet" | "todo" | "time" | "amount" | "callout" | "divider";
  readonly name: string;
  readonly block: BlockBody;
}

/** The line's words from letter `at` on become a new line `made` below it. The page gives the document its mark of that letter. */
interface Split {
  readonly do: "split";
  readonly ref: Ref;
  readonly at: number;
  readonly made: Ref;
}
export type Edit = Extract<DocumentEdit, { do: "insert" | "remove" | "text" | "join" | "turn" | "move" | "keep" | "priority" | "undo" }> | Split;
interface Written {
  /** All of one operation, in order. None: the act is taken and changes nothing. */
  readonly edits: readonly Edit[];
  /** Before letter `at` of the line's words, or in its value: the time of a new time. */
  readonly caret: { readonly ref: Ref; readonly part: "words"; readonly at: number } | { readonly ref: Ref; readonly part: "value" };
}

const PLAIN: BlockBody = { type: "text", text: true, value: { as: "plain" } };
const TIME: BlockBody = { type: "input", text: true, value: { holds: "time", value: "" } };
const DIVIDER: BlockBody = { type: "group", text: false, value: { as: "divider" } };
/** Every kind the slash list has, in its order. */
const PICKS: readonly Pick[] = [
  { kind: "text", name: "Text", block: PLAIN },
  { kind: "h1", name: "Big heading", block: { type: "text", text: true, value: { as: "heading", level: 1 } } },
  { kind: "h2", name: "Heading", block: { type: "text", text: true, value: { as: "heading", level: 2 } } },
  { kind: "bullet", name: "Bullet", block: { type: "text", text: true, value: { as: "bullet" } } },
  { kind: "todo", name: "To-do", block: { type: "input", text: true, value: { holds: "check", value: false } } },
  { kind: "time", name: "Time and plan", block: TIME },
  { kind: "amount", name: "Number or amount", block: { type: "input", text: true, value: { holds: "number", value: 0, unit: "$" } } },
  { kind: "callout", name: "Callout", block: { type: "text", text: true, value: { as: "callout" } } },
  { kind: "divider", name: "Divider", block: DIVIDER },
];
/** What a marker at a line's start makes; a time is one too, and three hyphens alone a divider. */
const MARKS: Readonly<Record<string, Pick["kind"]>> = { "#": "h1", "##": "h2", "-": "bullet", "*": "bullet", "[]": "todo", "[ ]": "todo" };

/** What the slash list offers for the words now in a line; nothing when they ask for no block. */
export function picksFor(lines: Lines, ref: Ref): readonly Pick[] {
  const line = lines.blocks.find((block) => block.ref === ref);
  const words = lines.words(ref, "");
  if (line === undefined || !words.startsWith("/") || words.length >= 16 || !isOneLine(lines, line)) return [];
  const asked = words.slice(1).toLowerCase();
  return PICKS.filter(({ kind, name }) => `${name} ${kind}`.toLowerCase().includes(asked));
}

/**
 * What the act does. null: nothing. Words pasted without a line break are typing, and with letters selected the page takes those out as typing before Enter or Backspace does more.
 * `newRef` makes a ref never used on the surface.
 */
export function write(lines: Lines, selection: Selection, act: Act, newRef: () => Ref): Written | null {
  const line = lines.blocks.find(({ ref }) => ref === selection.ref);
  if (line === undefined || !takesLinesBeside(lines, line)) return null;
  /** New lines beside one of a kept group are in it. */
  const beside = (written: Written | null) => written && { ...written, edits: inGroup(line, written.edits) };
  switch (act.do) {
    case "enter":
      return beside(enter(lines, line, selection, newRef));
    case "backspace":
      return backspace(lines, line, selection, newRef);
    case "pick":
      return picksFor(lines, line.ref).length > 0 ? beside(turned(lines, line, act.pick.block, lines.words(line.ref, "").length, newRef)) : null;
    case "typed":
      return beside(marked(lines, line, selection, newRef));
    case "paste":
      return beside(paste(lines, line, selection, act.text, newRef));
  }
}

function enter(lines: Lines, line: Line, { ref, at, to }: Selection, newRef: () => Ref): Written | null {
  if (to !== at) return null;
  const words = lines.words(ref, "");
  if (words === "" && !isPlain(line) && mayGo(lines, line)) return turned(lines, line, PLAIN, 0, newRef);
  const above = at === 0 && words !== "";
  if (!above && at !== words.length) {
    if (!isWritten(line)) return null;
    const made = newRef();
    return { edits: [{ do: "split", ref, at, made }], caret: { ref: made, part: "words", at: 0 } };
  }
  const { edits, last } = inserted(line, above ? ref : nextOf(lines, line), [[goesOn(line), ""]], newRef);
  return { edits, caret: above ? { ref, part: "words", at: 0 } : last };
}

function backspace(lines: Lines, line: Line, { ref, at, to }: Selection, newRef: () => Ref): Written | null {
  if (at !== 0 || to !== 0 || !isOneLine(lines, line)) return null;
  const caret = { ref, part: "words", at: 0 } as const;
  const before = beforeOf(lines, line);
  if (lines.words(ref, "") !== "") {
    if (!isPlain(line)) return isKept(line) ? null : turned(lines, line, PLAIN, 0, newRef);
    // One that is kept too: the document refuses it, and says why.
    if (before && isWritten(before)) return { edits: [{ do: "join", ref, into: before.ref }], caret: { ref: before.ref, part: "words", at: lines.words(before.ref, "").length } };
    if (isKept(line)) return null;
  } else {
    if (isKept(line)) return { edits: [{ do: "remove", ref }], caret };
    if (!isPlain(line)) return turned(lines, line, PLAIN, 0, newRef);
  }
  if (before && isDivider(before)) return { edits: [{ do: "remove", ref: before.ref }], caret };
  const above = lines.words(ref, "") === "" ? lineAbove(lines, line) : undefined;
  return above ? { edits: [{ do: "remove", ref }], caret: { ref: above.ref, part: "words", at: lines.words(above.ref, "").length } } : null;
}

function paste(lines: Lines, line: Line, { ref, at, to }: Selection, text: string, newRef: () => Ref): Written | null {
  const all = text.replaceAll("\r", "");
  if (!all.includes("\n")) return null;
  const pasted = all.split("\n").filter((one) => one.trim() !== "");
  const [first, ...rest] = pasted;
  if (first === undefined) return { edits: [], caret: { ref, part: "words", at } };
  const words = lines.words(ref, "");
  const next = nextOf(lines, line);
  const kind = goesOn(line);
  if (words === "") {
    // The document changes no empty words, so the pasted line comes in its place, or below one that must stay.
    const goes = mayGo(lines, line);
    const { edits, last } = inserted(line, next, pasted.map((one, n) => [goes && n === 0 ? bodyOf(line) : kind, one]), newRef);
    return { edits: goes ? [{ do: "remove", ref }, ...edits] : edits, caret: last };
  }
  const start = words.slice(0, at) + first;
  const tail = words.slice(to);
  const now = rest.length === 0 ? start + tail : start;
  const joined: Written["edits"] = now === words ? [] : [{ do: "text", ref, old: words, new: now }];
  if (rest.length === 0) return { edits: joined, caret: { ref, part: "words", at: start.length } };
  const { edits, last } = inserted(line, next, rest.map((one, n) => [kind, n === rest.length - 1 ? one + tail : one]), newRef);
  return { edits: [...joined, ...edits], caret: { ...last, part: "words", at: rest.at(-1)?.length ?? 0 } };
}

/** A marker typed at the start of a line of text, the cursor right behind it, makes that block of the line. */
function marked(lines: Lines, line: Line, { ref, at, to }: Selection, newRef: () => Ref): Written | null {
  const words = lines.words(ref, "");
  if (!isPlain(line) || at !== to) return null;
  if (words === "---" && at === 3) return turned(lines, line, DIVIDER, 3, newRef);
  const mark = /^(#|##|-|\*|\[ ?\]|\d{1,2}:\d{2}) $/.exec(words.slice(0, at))?.[1];
  const time = mark?.includes(":") ? timeOf(mark) : null;
  const block = mark === undefined ? undefined : time !== null ? { ...TIME, value: { holds: "time", value: time } } as BlockBody : PICKS.find(({ kind }) => kind === MARKS[mark])?.block;
  return block ? turned(lines, line, block, at, newRef) : null;
}

/** The line as a block of another kind, under its own ref, without its first `cut` letters. */
function turned(lines: Lines, line: Line, block: BlockBody, cut: number, newRef: () => Ref): Written {
  const { ref } = line;
  const words = lines.words(ref, "");
  // Words that the text has once, and no more of them: another person may be typing further on.
  let end = cut;
  while (cut > 0 && words.includes(words.slice(0, end), 1)) end++;
  const edits: Edit[] = cut > 0 ? [{ do: "text", ref, old: words.slice(0, end), new: words.slice(cut, end) }] : [];
  if (block !== PLAIN || !isPlain(line)) edits.push({ do: "turn", ref, block });
  if (block.text) return { edits, caret: block === TIME ? { ref, part: "value" } : { ref, part: "words", at: 0 } };
  // A divider has no words, so the cursor needs a line below it.
  const { edits: below, last } = inserted(line, nextOf(lines, line), [[PLAIN, ""]], newRef);
  return { edits: [...edits, ...below], caret: last };
}

/** New blocks beside `line`, all before `before`, and the cursor in the last of them: after its words, or in an empty time. */
function inserted({ parent }: Line, before: Ref | null, made: readonly (readonly [BlockBody, string])[], newRef: () => Ref) {
  let last: Written["caret"] = { ref: "", part: "words", at: 0 };
  const edits = made.map(([block, words]) => {
    const ref = newRef();
    last = block === TIME && words === "" ? { ref, part: "value" } : { ref, part: "words", at: words.length };
    return { do: "insert", block: { ...block, ref }, words: block.text ? { "": words } : {}, parent, before } as const;
  });
  return { edits, last };
}

/** What a new line beside this one is: a list goes on, an amount in its unit. */
function goesOn(line: Line): BlockBody {
  if (line.type === "text" && line.value.as === "bullet") return { type: "text", text: true, value: { as: "bullet" } };
  if (line.type !== "input") return PLAIN;
  switch (line.value.holds) {
    case "check":
      return { type: "input", text: true, value: { holds: "check", value: false } };
    case "time":
      return TIME;
    case "number":
      return { type: "input", text: true, value: { holds: "number", value: 0, unit: line.value.unit } };
    default:
      return PLAIN;
  }
}
/** The line's own kind and value, for a block in its place. */
const bodyOf = ({ type, text, value }: Line) => ({ type, text, value }) as BlockBody;

/** A line a person writes, whose words can be split and joined; a caption or a title is not one. */
const isWritten = (line: Line) => line.type === "text" || line.type === "input";
const isPlain = (line: Line) => line.type === "text" && line.value.as === "plain";
const isKept = ({ keep }: Line) => keep !== undefined && keep !== null;
const isDivider = (line: Line) => line.type === "group" && line.value.as === "divider";
/** Whether its main words are all that a person wrote in it, so that without them nothing is lost with it. */
function isOneLine({ blocks }: Lines, line: Line): boolean {
  if (blocks.some(({ parent }) => parent === line.ref)) return false;
  if (line.type === "text") return !(line.value.as === "callout" && line.value.titled);
  return line.type === "input" && line.value.holds !== "words" && line.value.holds !== "choice";
}
const mayGo = (lines: Lines, line: Line) => isOneLine(lines, line) && !isKept(line);

/** Columns, tabs, items and choices hold only their own parts. */
function takesLinesBeside(lines: Lines, line: Line): boolean {
  const holder = holderOf(lines, line);
  if (holder?.type === "group") return holder.value.as !== "columns" && holder.value.as !== "tabs";
  return holder?.type !== "items" && holder?.type !== "input";
}

const beside = ({ blocks }: Lines, { parent }: Line) => blocks.filter((block) => block.parent === parent);
function nextOf(lines: Lines, line: Line): Ref | null {
  const all = beside(lines, line);
  return all[all.indexOf(line) + 1]?.ref ?? null;
}
function beforeOf(lines: Lines, line: Line): Line | undefined {
  const all = beside(lines, line);
  return all[all.indexOf(line) - 1];
}
const holderOf = ({ blocks }: Lines, { parent }: Line) => blocks.find(({ ref }) => ref === parent);
/** Columns, a column and tabs have no line of their own on the page, but for a column's title. */
function isLayout(lines: Lines, line: Line): boolean {
  if (line.type !== "group") return false;
  const holder = holderOf(lines, line);
  return line.value.as === "columns" || line.value.as === "tabs" || (line.value.as === "stack" && holder?.type === "group" && holder.value.as === "columns");
}
/** The nearest line above with words, on the page as a person sees it. */
function lineAbove(lines: Lines, line: Line): Line | undefined {
  const before = beforeOf(lines, line);
  if (before === undefined) {
    const holder = holderOf(lines, line);
    if (holder && isLayout(lines, holder)) return holder.text && holder.type === "group" && holder.value.as === "stack" && lines.words(holder.ref, "") !== "" ? holder : lineAbove(lines, holder);
    return holder?.type === "group" && ["card", "toggle", "tab"].includes(holder.value.as) ? undefined : holder; // Their titles take no cursor.
  }
  let above = before;
  while (isLayout(lines, above)) {
    const inside = lines.blocks.findLast(({ parent }) => parent === above.ref);
    if (inside === undefined) return lineAbove(lines, above);
    above = inside;
  }
  return above.text ? above : lineAbove(lines, above);
}
