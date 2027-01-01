// What a key, a pick from the slash list or a paste does to the lines of a surface: the edits of one operation of the live
// document, and where the cursor is after it. Pure: it knows no page and no host, and changes nothing itself.
import type { Edit as DocumentEdit } from "../../roam-page-code/built/live-document.js";
import { type BlockBody, hasNoLine, type Ref } from "./blocks.ts";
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

/** The words selected in one text: from which letter to which. */
export interface SelectedPart {
  readonly ref: Ref;
  readonly slot: string;
  readonly from: number;
  readonly to: number;
}
/** What takes selected words out: its edits, all of one operation, and the cursor before letter `at` of that text. `isLast`: that goes too with nothing below, so the cursor is in a new last line. */
export interface TakenOut {
  readonly edits: readonly Edit[];
  readonly caret: { readonly ref: Ref; readonly slot: string; readonly at: number; readonly isLast?: true };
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
  if (line === undefined) return null;
  if (act.do === "enter" && isColumn(lines, line)) {
    const { edits, last } = inserted({ ...line, parent: line.ref }, lines.blocks.find(({ parent }) => parent === line.ref)?.ref ?? null, [[PLAIN, ""]], newRef);
    return { edits, caret: last };
  }
  if (!takesLinesBeside(lines, line)) return null;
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
  const holder = holderOf(lines, line);
  // As in a card: a title alone would be left.
  if (holder && isColumn(lines, holder) && !isLayout(lines, holder) && beside(lines, line).length === 1) return null;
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

/**
 * Takes out words selected over several texts, `selected` in reading order. The blocks that stand whole between the first and the last go too,
 * and the rest of the last line joins the first wherever Backspace at its start would join them; else each stays a line of its own.
 * "kept": an end or a block between is kept, or holds a kept one, and nothing goes. `takesCursor`: whether the page has a line for the cursor there.
 */
export function takeOut(lines: Lines, selected: readonly SelectedPart[], takesCursor: (ref: Ref) => boolean): TakenOut | "kept" | null {
  const { blocks } = lines;
  const [first, last] = [selected[0], selected.at(-1)];
  const [start, end] = [first, last].map((part) => blocks.findIndex(({ ref }) => ref === part?.ref));
  if (!first || !last || start === undefined || end === undefined || start < 0 || end < 0) return null;
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  /** The two ends, and all that they stand in. */
  const stays = new Set<Ref | null>();
  for (const { ref } of [first, last]) for (let one = byRef.get(ref); one; one = byRef.get(one.parent ?? "")) stays.add(one.ref);
  const goes = new Set<Ref | null>(blocks.slice(start + 1, Math.max(start, end)).flatMap(({ ref }) => (stays.has(ref) ? [] : [ref])));
  const held = new Set<Ref | null>([...goes, first.ref, last.ref]);
  // In reading order: what holds a block comes before it.
  for (const { ref, parent } of blocks) if (held.has(parent)) held.add(ref);
  if (blocks.some((block) => held.has(block.ref) && isKept(block))) return "kept";

  /** Before what is left of the last one, or the next line that takes the cursor, where the first is the title of a column that goes with all it holds. */
  const caretAfter = (): TakenOut["caret"] | undefined => {
    const line = byRef.get(first.ref);
    if (!line || !isColumn(lines, line) || left(first.ref, "").trim() !== "" || blocks.some(({ ref, parent }) => parent === first.ref && !goes.has(ref))) return undefined;
    const now: Lines = { blocks, words: left };
    const next = blocks.slice(end).find((block) => block.ref !== first.ref && (block.ref === last.ref && last.slot !== "" ? true : takesCursor(block.ref) && !isLayout(now, block)));
    if (!next) return { ref: first.ref, slot: "", at: 0, isLast: true };
    return next.ref === last.ref ? { ref: last.ref, slot: last.slot, at: last.from } : { ref: next.ref, slot: "", at: 0 };
  };
  const between = blocks.flatMap(({ ref, parent }) => (goes.has(ref) && !goes.has(parent) ? [ref] : []));
  const parts = selected.filter(({ ref, from, to }) => !goes.has(ref) && to > from);
  const left = (ref: Ref, slot: string) => parts.filter((part) => part.ref === ref && part.slot === slot).reduceRight((words, { from, to }) => words.slice(0, from) + words.slice(to), lines.words(ref, slot));
  const caret = caretAfter() ?? { ref: first.ref, slot: first.slot, at: first.from };
  const how = first.slot === "" && last.slot === "" ? joining({ blocks: blocks.filter(({ ref }) => !goes.has(ref)), words: left }, first.ref, last.ref) : undefined;
  const removed = between.map((ref): Edit => ({ do: "remove", ref }));
  const cut = (those: readonly SelectedPart[]) => those.map((part) => cutEdit(lines.words(part.ref, part.slot), part));
  if (how !== "join") return { edits: [...removed, ...cut(how === "remove" ? parts.filter(({ ref }) => ref !== last.ref) : parts), ...(how === "remove" ? [{ do: "remove", ref: last.ref } as const] : [])], caret };
  const without = { into: lines.words(first.ref, "").slice(first.from), ref: lines.words(last.ref, "").slice(0, last.to) };
  return { edits: [{ do: "join", ref: last.ref, into: first.ref, ...(without.into + without.ref !== "" && { without }), ...(between.length > 0 && { between }) }], caret };
}
/** What Backspace at the start of the line `ref`, once made plain, does with it and the line `into` right above it: "remove" when it has no words. Undefined: they stay two. */
function joining(lines: Lines, into: Ref, ref: Ref): "join" | "remove" | undefined {
  const line = lines.blocks.find((block) => block.ref === ref);
  if (line === undefined || beforeOf(lines, line)?.ref !== into) return undefined;
  // A tick that is set, a time and an amount would be lost with it.
  if (line.type === "input" && !(line.value.holds === "check" && !line.value.value)) return undefined;
  if (!isOneLine(lines, line)) return undefined;
  const plain = { blocks: lines.blocks.map((block) => (block === line ? { ...block, ...PLAIN } : block)), words: lines.words };
  const [edit] = write(plain, { ref, at: 0, to: 0 }, { do: "backspace" }, () => "")?.edits ?? [];
  return (edit?.do === "join" || edit?.do === "remove") && edit.ref === ref ? edit.do : undefined;
}
/** Takes those letters out of the text, named by words that it has once. */
function cutEdit(words: string, { ref, slot, from, to }: SelectedPart): Edit {
  let [start, end] = [from, to];
  const old = () => words.slice(start, end);
  while (words.indexOf(old()) !== words.lastIndexOf(old()) || !old().isWellFormed()) {
    if (end < words.length) end++;
    else start--;
  }
  return { do: "text", ref, ...(slot !== "" && { slot }), old: old(), new: words.slice(start, from) + words.slice(to, end) };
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
/** Whether it is one of some columns. */
const isColumn = (lines: Lines, line: Line): boolean => {
  const holder = holderOf(lines, line);
  return holder?.type === "group" && holder.value.as === "columns";
};
/** Columns, a column without a title and tabs have no line of their own on the page. */
const isLayout = (lines: Lines, line: Line): boolean => (isColumn(lines, line) ? hasNoLine(line, lines.words(line.ref, "")) : line.type === "group" && (line.value.as === "columns" || line.value.as === "tabs"));
/** The nearest line above with words, on the page as a person sees it. */
function lineAbove(lines: Lines, line: Line): Line | undefined {
  const before = beforeOf(lines, line);
  if (before === undefined) {
    const holder = holderOf(lines, line);
    if (holder && isLayout(lines, holder)) return lineAbove(lines, holder);
    return holder?.type === "group" && ["card", "toggle", "tab"].includes(holder.value.as) ? undefined : holder; // Their titles take no cursor.
  }
  let above = before;
  while (isLayout(lines, above) || isColumn(lines, above)) {
    const inside = lines.blocks.findLast(({ parent }) => parent === above.ref);
    if (inside === undefined && !isLayout(lines, above)) return above;
    if (inside === undefined) return lineAbove(lines, above);
    above = inside;
  }
  return above.text ? above : lineAbove(lines, above);
}
