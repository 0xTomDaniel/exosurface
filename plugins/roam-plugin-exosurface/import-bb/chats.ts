// BB's chats in a private folder: one of Pi's session files (JSON lines, version 3) for each thread, and chats.json, which says which
// file is whose: {"<BB's thread id>": "<file>"}, "Home" for the person's own. Of each comes the branch that its last whole entry ends.
// The folder is only ever read, and what of a chat does not come is counted by its kind.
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
  readonly thread: string;
  readonly rows: readonly Row[];
  /** Of all rows: the same for the same chat. */
  readonly digest: string;
  readonly count: ChatCount;
}
/** `unreadable`: chats of which nothing comes, and why. `unlisted`: how many other files lie there. */
export interface FoundChats {
  readonly chats: readonly BbChat[];
  readonly unreadable: readonly { readonly thread: string; readonly why: string }[];
  readonly unlisted: number;
}

const LIST = "chats.json";
/** The most bytes of one text that come, as JSON has it: a row of two texts and a call is then no larger than `PART`. */
const LONGEST = 100_000;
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
  const chats: BbChat[] = [];
  const unreadable: { thread: string; why: string }[] = [];
  for (const [thread, file] of Object.entries(list)) {
    try {
      chats.push({ thread, ...chatOf(ownFile(folder, file)) });
    } catch (error) {
      unreadable.push({ thread, why: error instanceof Unreadable ? error.message : "its file is not there, or cannot be read" });
    }
  }
  const listed = new Set([LIST, ...Object.values(list)]);
  return { chats, unreadable, unlisted: readdirSync(folder).filter((name) => !listed.has(name)).length };
}

/** Why a chat does not come, in words that hold nothing of it. */
class Unreadable extends Error {}

function ownFile(folder: string, name: string): Buffer {
  // A name alone leads nowhere else, and a link might.
  if (/[/\\]/.test(name) || name === ".." || !lstatSync(join(folder, name)).isFile()) throw new Unreadable("its file is a link, or is not in that folder itself");
  return readFileSync(join(folder, name));
}

const Line = z.object({ type: z.string(), id: z.string(), parentId: z.string().nullable(), timestamp: z.string() }).passthrough();
type Line = z.output<typeof Line>;
const Part = z.object({ type: z.string() }).passthrough();
const Content = z.union([z.string().transform((text) => [{ type: "text", text }]), z.array(Part)]);
const Message = z.object({ role: z.string(), content: Content.optional(), timestamp: z.number().optional() }).passthrough();
const Name = z.string().max(1_000);
const Call = z.object({ id: Name, name: Name, arguments: z.unknown() });
/** An object as it stands: zod's own record leaves out a key named __proto__. */
const isObject = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);
const Result = z.object({ toolCallId: Name, toolName: Name, isError: z.boolean().catch(false) });
const Press = z.object({ line: z.string(), label: z.string().optional() });

const parsed = (line: string): unknown => {
  try { return JSON.parse(line); } catch { return undefined; }
};
/** A kind as the report names it: code's own names alone, as anything else might be somebody's words. */
const kindOf = (...names: readonly unknown[]) => names.map((name) => (typeof name === "string" && /^[\w.-]{1,40}$/.test(name) ? name : "other")).join(" ");

function chatOf(file: Buffer): Omit<BbChat, "thread"> {
  const left: Record<string, number> = {};
  const leave = (kind: string, count = 1) => { if (count > 0) left[kind] = (left[kind] ?? 0) + count; };
  const [head = "", ...lines] = file.toString("utf8").split("\n").filter((line) => line.trim() !== "");
  if (!z.object({ type: z.literal("session"), version: z.literal(3) }).safeParse(parsed(head)).success) throw new Unreadable("its file is none of Pi's session files of version 3");
  const entries = new Map<string, Line>();
  const parents = new Set<string>();
  let last: Line | undefined;
  for (const [at, line] of lines.entries()) {
    const { data: entry } = Line.safeParse(parsed(line));
    if (entry === undefined) {
      if (at < lines.length - 1) throw new Unreadable("a line in the middle of its file cannot be read");
      leave("unfinished last line");
      continue;
    }
    // As Pi reads it: the later one counts.
    if (entries.has(entry.id)) leave("line with the id of a later one");
    entries.set(entry.id, entry);
    if (entry.parentId !== null) parents.add(entry.parentId);
    last = entry;
  }
  const branch: Line[] = [];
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
    if (part.type === "text" && typeof part["text"] === "string") return [part["text"]];
    if (part.type === "image") { pictures += 1; return [PICTURE]; }
    if (part.type !== "toolCall") leave(kindOf("part", part.type));
    return [];
  }).join("\n"));
  let press: z.output<typeof Press> | undefined;
  for (const entry of branch.toReversed()) {
    const { data: message } = Message.safeParse(entry["message"]);
    const at = Math.floor(message?.timestamp ?? Date.parse(entry.timestamp));
    if (!Number.isSafeInteger(at)) throw new Unreadable("an entry of its file has no date");
    if (entry.type === "message" && message?.content !== undefined) {
      const { role, content } = message;
      if (role === "user") {
        const words = wordsOf(content);
        // As BB's own page shows it: the entry before a press's message has the words on the button.
        rows.push({ who: "person", at, text: press?.line === words ? press.label ?? words : words });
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
        const failed = message["stopReason"] === "error" ? z.string().catch("").parse(message["errorMessage"]) : undefined;
        const text = wordsOf(content);
        if (text === "" && calls.length === 0 && failed === undefined) leave("message without words");
        else rows.push(...parted({ who: "exo", at, text, calls, ...(failed !== undefined && { failed: cut(failed) }) }));
        continue;
      }
      const { data: result } = Result.safeParse(message);
      if (role === "toolResult" && result !== undefined) {
        rows.push({ who: "step", at, text: wordsOf(content), id: result.toolCallId, name: result.toolName, failed: result.isError });
        continue;
      }
    }
    if ((entry.type === "compaction" || entry.type === "branch_summary") && typeof entry["summary"] === "string") rows.push({ who: "summary", at, text: cut(entry["summary"]) });
    else if (entry.type === "custom_message" && entry["display"] === true && Content.safeParse(entry["content"]).success) rows.push({ who: "exo", at, text: `[OptChat report]\n${wordsOf(Content.parse(entry["content"]))}`, calls: [] }); // As BB showed it.
    else if (entry.type === "custom" && entry["customType"] === PRESS_ENTRY) press = Press.safeParse(entry["data"]).data;
    else leave(entry.type === "message" ? kindOf("message", message?.role) : "customType" in entry ? kindOf(entry.type, entry["customType"]) : kindOf(entry.type));
  }
  const kinds: Record<string, number> = { person: 0, exo: 0, step: 0, summary: 0 };
  for (const { who } of rows) kinds[who] = (kinds[who] ?? 0) + 1;
  return {
    rows, digest: digestOf(rows),
    count: { bytes: file.length, rows: kinds, left, branches: [...entries.keys()].filter((id) => !parents.has(id)).length, pictures },
  };
}

/** An answer whose calls are too many for one step, as several: the first has its words, the last why it failed. */
function parted({ calls, text, failed, ...own }: Extract<Row, { who: "exo" }>): Row[] {
  const parts: (typeof calls)[] = [[]];
  // What a text and an error may take is kept free in each.
  let free = PART - 2 * LONGEST;
  for (const call of calls) {
    const size = sizeOf(call);
    if (size > free && parts.at(-1)?.length !== 0) {
      parts.push([]);
      free = PART - 2 * LONGEST;
    }
    parts.at(-1)?.push(call);
    free -= size;
  }
  return parts.map((its, at) => ({ ...own, text: at === 0 ? text : "", calls: its, ...(failed !== undefined && at === parts.length - 1 && { failed }) }));
}
