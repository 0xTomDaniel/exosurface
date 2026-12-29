// BB's chats in a private folder: one of Pi's session files (JSON lines, version 3) for each thread, and chats.json, which says which
// file is whose: {"<BB's thread id>": "<file>"}, "Home" for the person's own. Of each comes the branch that its last whole entry ends.
// The folder is only ever read, and what of a chat does not come is counted by its kind;
// a note above its first turn says it in the chat too. Of the files only one is held at a time.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { PRESS_ENTRY } from "../../bb-plugin-exosurface/legacy/surface/src/press-line.ts";
import { PART, type Row } from "../earlier-chat/contract.ts";
import { digestOf } from "../earlier-chat/rows.ts";
import { notLive } from "./copy.ts";

/** What a chat's file holds, in numbers. `rows` and `left`: by kind, what comes and what does not. `branches`: how many ends it has. */
export interface ChatCount {
  readonly bytes: number;
  readonly rows: Readonly<Record<string, number>>;
  readonly left: Readonly<Record<string, number>>;
  readonly branches: number;
  readonly pictures: number;
}
export interface BbChat {
  readonly rows: readonly Row[];
  /** Of all rows: the same for the same chat. */
  readonly digest: string;
  readonly count: ChatCount;
}
/** `read` reads its file anew each time; an error of its says, without a word of the chat, why nothing of it comes. */
export interface ListedChat { readonly thread: string; readonly read: () => BbChat }
/** `unlisted`: how many other files lie there. */
export interface FoundChats {
  readonly chats: readonly ListedChat[];
  readonly unlisted: number;
}

const LIST = "chats.json";
/** The most bytes of one text that come, as JSON has it: a row of it alone is hardly larger than `PART`, and Pi Roam's link takes it. */
const LONGEST = PART;
const sizeOf = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const PICTURE = "[A picture stood here in BB.]";

export function chatsIn(folder: string): FoundChats {
  const { mode, uid } = lstatSync(notLive(folder));
  if ((mode & 0o077) !== 0 || uid !== process.getuid?.()) throw new Error("that folder is not private: chats are read only from a folder of your own that nobody else can open (chmod 700)");
  let list: Readonly<Record<string, string>>;
  try {
    list = z.record(z.string().min(1).max(200), z.string()).parse(JSON.parse(ownFile(folder, LIST).toString("utf8")));
  } catch (error) {
    // Not the error itself: it may show some of the file.
    throw new Error(`no ${LIST} in that folder that says, by BB's thread id, which file is whose chat`, { cause: error });
  }
  const chats = Object.entries(list).map(([thread, file]) => ({ thread, read: () => {
    try {
      return chatOf(ownFile(folder, file));
    } catch (error) {
      throw error instanceof Unreadable ? error : new Unreadable("its file is not there, or cannot be read", { cause: error });
    }
  } }));
  const listed = new Set([LIST, ...Object.values(list)]);
  return { chats, unlisted: readdirSync(folder).filter((name) => !listed.has(name)).length };
}

/** Why a chat does not come, in words that hold nothing of it. */
export class Unreadable extends Error {}

function ownFile(folder: string, name: string): Buffer {
  // A name alone leads nowhere else, and a link might.
  if (/[/\\]/.test(name) || name === ".." || !lstatSync(join(folder, name)).isFile()) throw new Unreadable("its file is a link, or is not in that folder itself");
  return readFileSync(join(folder, name));
}

const Line = z.object({ type: z.string(), id: z.string(), parentId: z.string().nullable(), timestamp: z.string() }).passthrough();
/** An entry's line in its file, by its first byte and the one after its last. */
interface Place { readonly id: string; readonly parentId: string | null; readonly from: number; readonly to: number }
const Part = z.object({ type: z.string() }).passthrough();
const Content = z.union([z.string().transform((text) => [{ type: "text", text }]), z.array(Part)]);
const Message = z.object({ role: z.string(), content: Content.optional(), timestamp: z.number().optional() }).passthrough();
const Name = z.string().max(1_000);
const Call = z.object({ id: Name, name: Name, arguments: z.unknown() });
/** An object as it stands: zod's own record leaves out a key named __proto__. */
const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);
const Result = z.object({ toolCallId: Name, toolName: Name, isError: z.boolean().catch(false) });
const Press = z.object({ line: z.string(), label: z.string().optional() });
/** What a page call of Exo's changed. BB drew a card for each of these (legacy/primary/host.ts there), and none of another shape. */
const PAGE_CALL = "update_exosurface";
const Changed = z.object({ cards: z.array(z.unknown()) });
const Card = z.object({ surface: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), revision: z.number().int(), action: z.unknown() });

const parsed = (line: string): unknown => {
  try { return JSON.parse(line); } catch { return undefined; }
};
/** A kind as the report names it: code's own names alone, as anything else might be somebody's words. */
const kindOf = (...names: readonly unknown[]) => names.map((name) => (typeof name === "string" && /^[\w.-]{1,40}$/.test(name) ? name : "other")).join(" ");

/** A kind of what did not come, in the words the chat's first note has for it. Others say it themselves. */
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/^part thinking$/, "Exo's thoughts"],
  [/^custom_message /, "notes to Exo that BB did not show"],
  [/^custom /, "records of Exosurface's own"],
  [/^message system$/, "instructions to Exo"],
  [/^(model|thinking_level)_change$/, "changes of the model"],
  [/^context_edit$/, "changes of what Exo was given"],
];
/** What nobody saw of an entry that comes: seals on a thought or a text, the model and its cost, how long it took, how much a summary replaced. Each field counts one. */
const MARKS = "technical marks nobody saw";
const KNOWN = {
  message: ["role", "content", "timestamp", "stopReason", "errorMessage", "toolCallId", "toolName", "isError", "details", "nestedCalls", "display"],
  part: ["type", "text", "data", "mimeType", "id", "name", "arguments"],
  entry: ["type", "id", "parentId", "timestamp", "message", "summary", "content", "details", "display"],
} as const;
const marksOf = (what: keyof typeof KNOWN, fields: object) => Object.keys(fields).filter((name) => !(KNOWN[what] as readonly string[]).includes(name)).length;
function noteOf(left: ChatCount["left"], pictures: number): string | undefined {
  const all = new Map<string, number>();
  for (const [kind, count] of [...Object.entries(left), ["pictures", pictures] as const]) {
    const words = WORDS.find(([its]) => its.test(kind))?.[1] ?? kind;
    if (count > 0) all.set(words, (all.get(words) ?? 0) + count);
  }
  return all.size === 0 ? undefined : `The turns below came from BB. What did not come along: ${[...all].map(([words, count]) => `${words} (${String(count)})`).join(", ")}.`;
}

/** The lines of a file, each only as long as it is looked at: a whole chat as one text takes twice its size and more. */
function* linesOf(file: Buffer): Generator<{ readonly from: number; readonly to: number; readonly text: string }> {
  for (let from = 0; from < file.length; ) {
    const end = file.indexOf(10, from);
    const to = end === -1 ? file.length : end;
    const text = file.toString("utf8", from, to);
    if (text.trim() !== "") yield { from, to, text };
    from = to + 1;
  }
}

function chatOf(file: Buffer): BbChat {
  const left: Record<string, number> = {};
  const leave = (kind: string, count = 1) => { if (count > 0) left[kind] = (left[kind] ?? 0) + count; };
  const lines = linesOf(file);
  const head = lines.next();
  if (!z.object({ type: z.literal("session"), version: z.literal(3) }).safeParse(head.done === true ? undefined : parsed(head.value.text)).success) throw new Unreadable("its file is none of Pi's session files of version 3");
  const entries = new Map<string, Place>();
  const parents = new Set<string>();
  let last: Place | undefined;
  let isTorn = false;
  for (const { from, to, text } of lines) {
    if (isTorn) throw new Unreadable("a line in the middle of its file cannot be read");
    const { data: entry } = Line.safeParse(parsed(text));
    if (entry === undefined) {
      isTorn = true;
      continue;
    }
    const { id, parentId } = entry;
    // As Pi reads it: the later one counts.
    if (entries.has(id)) leave("line with the id of a later one");
    last = { id, parentId, from, to };
    entries.set(id, last);
    if (parentId !== null) parents.add(parentId);
  }
  if (isTorn) leave("unfinished last line");
  const branch: Place[] = [];
  const seen = new Set<string>();
  for (let entry = last; entry !== undefined; ) {
    if (seen.has(entry.id)) throw new Unreadable("its entries go round in a circle");
    seen.add(entry.id);
    branch.push(entry);
    if (entry.parentId === null) break;
    const before = entries.get(entry.parentId);
    if (before === undefined) throw new Unreadable("an entry before its last one is missing");
    entry = before;
  }
  leave("on another branch", entries.size - branch.length);

  const rows: Row[] = [];
  let pictures = 0;
  const cut = (text: string) => {
    let kept = text;
    for (let size = sizeOf(kept); size > LONGEST; size = sizeOf(kept)) kept = kept.slice(0, Math.floor((kept.length * LONGEST) / size)).replace(/[\uD800-\uDBFF]$/, "");
    if (kept === text) return text;
    leave("end of a long text");
    return `${kept}\n[The rest of this text, ${String(text.length - kept.length)} letters, did not come from BB.]`;
  };
  const wordsOf = (content: readonly z.output<typeof Part>[]) => cut(content.flatMap((part) => {
    // A thought is counted whole, and so is a part of a kind that does not come.
    if (part.type === "text" || part.type === "image" || part.type === "toolCall") leave(MARKS, marksOf("part", part));
    if (part.type === "text" && typeof part["text"] === "string") return [part["text"]];
    if (part.type === "image") { pictures += 1; return [PICTURE]; }
    if (part.type !== "toolCall") leave(kindOf("part", part.type));
    return [];
  }).join("\n"));
  /** What Exo did to pages since the last words, as BB showed it: one note for all of it, where the next words stand. */
  let pages = { drew: 0, edited: 0, failed: [] as string[], at: 0 };
  const tellPages = () => {
    const { drew, edited, failed, at } = pages;
    const did = [drew > 0 && `drew ${drew === 1 ? "a page" : `${String(drew)} pages`}`, edited > 0 && (edited === 1 ? "edited a page" : `edited pages ${String(edited)} times`)].filter((one) => one !== false);
    const lines = [...(did.length > 0 ? [`Exo ${did.join(" and ")}.`] : []), ...failed.map((why) => `Page update failed: ${why}`)];
    if (lines.length > 0) rows.push({ who: "note", at, text: cut(lines.join("\n")) });
    pages = { drew: 0, edited: 0, failed: [], at: 0 };
  };
  let press: z.output<typeof Press> | undefined;
  /** A press whose message did not come next. BB drew the message alone. */
  const dropPress = () => {
    if (press !== undefined) leave("presses without their message");
    press = undefined;
  };
  for (const { from, to } of branch.toReversed()) {
    const entry = Line.parse(parsed(file.toString("utf8", from, to)));
    const { data: message } = Message.safeParse(entry["message"]);
    const at = Math.floor(message?.timestamp ?? Date.parse(entry.timestamp));
    if (!Number.isSafeInteger(at)) throw new Unreadable("an entry of its file has no date");
    if (entry.type === "message" && message?.content !== undefined) {
      const { role, content } = message;
      if (role === "user" || role === "assistant" || role === "toolResult") leave(MARKS, marksOf("entry", entry) + marksOf("message", message));
      if (role === "user") {
        tellPages();
        const words = wordsOf(content);
        // As BB's own page shows it: the entry before a press's message has the words on the button.
        const its = press?.line === words ? press : undefined;
        const label = its?.label;
        if (label !== undefined) leave("what a press sent to Exo beside its button's words");
        rows.push({ who: "person", at, text: label === undefined ? words : cut(label) });
        if (its === undefined) dropPress();
        press = undefined;
        continue;
      }
      if (role === "assistant") {
        const calls = content.flatMap((part) => {
          if (part.type !== "toolCall") return [];
          const { data: call } = Call.safeParse(part);
          if (call === undefined) leave("call without a name");
          if (call === undefined) return [];
          const args = isObject(call.arguments) ? call.arguments : {};
          if (args !== call.arguments) leave("arguments that are no object");
          return [{ id: call.id, name: call.name, args: sizeOf(args) <= LONGEST ? args : { cut: cut(JSON.stringify(args)) } }];
        });
        const { stopReason, errorMessage: why } = message;
        // BB showed why an answer ended, unless Exo went on with a tool.
        const failed = stopReason !== "toolUse" && typeof why === "string" && why !== "" ? why : stopReason === "error" ? "" : stopReason === "aborted" ? "[Stopped in BB.]" : undefined;
        if (failed === undefined && why !== undefined) leave("errors that BB did not show");
        const text = wordsOf(content);
        if (text !== "" || failed !== undefined) tellPages();
        if (text === "" && calls.length === 0 && failed === undefined) leave("message without words");
        else rows.push(...parted({ who: "exo", at, text, calls, ...(failed !== undefined && { failed: cut(failed) }) }));
        continue;
      }
      const { data: result } = Result.safeParse(message);
      if (role === "toolResult" && result !== undefined) {
        const text = wordsOf(content);
        rows.push({ who: "step", at, text, id: result.toolCallId, name: result.toolName, failed: result.isError });
        if (message["nestedCalls"] !== undefined) leave("calls inside a tool's call");
        const cards = result.toolName !== PAGE_CALL || result.isError ? [] : (Changed.safeParse(message["details"]).data?.cards ?? []).flatMap((card) => Card.safeParse(card).data ?? []);
        for (const { action } of cards) pages[action === "edited" ? "edited" : "drew"] += 1;
        if (result.toolName === PAGE_CALL) pages.at = at;
        if (result.toolName === PAGE_CALL && result.isError) pages.failed.push(text.slice(0, 300).replace(/[\uD800-\uDBFF]$/, ""));
        // Those of a page that was drawn or edited have their line.
        if (cards.length === 0 && message["details"] !== undefined && message["details"] !== null) leave("details of a tool's result");
        continue;
      }
    }
    // Pi has it as an entry, or as a message.
    const report = entry.type === "custom_message" ? entry : entry.type === "message" && message?.role === "custom" ? message : undefined;
    if ((entry.type === "compaction" || entry.type === "branch_summary") && typeof entry["summary"] === "string") {
      tellPages();
      rows.push({ who: "summary", at, text: cut(entry["summary"]) });
      if (entry["details"] !== undefined) leave("details of a summary");
      leave(MARKS, marksOf("entry", entry));
    } else if (report?.["display"] === true && Content.safeParse(report.content).success) {
      tellPages();
      rows.push({ who: "exo", at, text: `[OptChat report]\n${wordsOf(Content.parse(report.content))}`, calls: [] }); // As BB showed it.
      if (report["details"] !== undefined && report["details"] !== null) leave("details of a report");
      leave(MARKS, marksOf("entry", entry) + (report === entry ? 0 : marksOf("message", report)));
    } else if (entry.type === "custom" && entry["customType"] === PRESS_ENTRY) {
      dropPress();
      press = Press.safeParse(entry["data"]).data;
      if (press === undefined) leave(kindOf("custom", PRESS_ENTRY));
    }
    else leave(entry.type === "message" ? kindOf("message", message?.role) : "customType" in entry ? kindOf(entry.type, entry["customType"]) : kindOf(entry.type));
  }
  dropPress();
  tellPages();
  const [first] = rows;
  const note = noteOf(left, pictures);
  if (first !== undefined && note !== undefined) rows.unshift({ who: "note", at: first.at, text: note });
  const kinds: Record<string, number> = { person: 0, exo: 0, step: 0, summary: 0, note: 0 };
  for (const { who } of rows) kinds[who] = (kinds[who] ?? 0) + 1;
  return {
    rows, digest: digestOf(rows),
    count: { bytes: file.length, rows: kinds, left, branches: [...entries.keys()].filter((id) => !parents.has(id)).length, pictures },
  };
}

/** An answer whose calls are too many for one step, as several: the first has its words, the last why it failed. */
function parted({ calls, text, failed, ...own }: Extract<Row, { who: "exo" }>): Row[] {
  const parts: (typeof calls)[] = [[]];
  let used = text === "" ? 0 : sizeOf(text);
  const add = (size: number) => {
    if (used > 0 && used + size > PART) {
      parts.push([]);
      used = 0;
    }
    used += size;
  };
  for (const call of calls) {
    add(sizeOf(call));
    parts.at(-1)?.push(call);
  }
  if (failed !== undefined) add(sizeOf(failed));
  return parts.map((its, at) => ({ ...own, text: at === 0 ? text : "", calls: its, ...(failed !== undefined && at === parts.length - 1 && { failed }) }));
}
