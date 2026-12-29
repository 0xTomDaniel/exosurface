// What was said in the conversation a surface's Exo works in, and in Exo's comments there, found by words, on the session's worker. The
// comments come from their own rows, as the conversation has only the scripts that wrote them. Pi Roam's own history search leaves out what a person said on the surface, as its index takes only Pi Roam's own kinds of entries, and gives no date (#709). This
// keeps no index: each search reads the transcript, 28,000 entries in less than half a second.
import { createHash } from "node:crypto";
import { agentTool, arr, checkValue, type Context, int, lit, obj, type RequestId, type Schema, type Static, str, Workspace } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type EntryId, type EntryRecord, LiveDoc, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { sentWith, wordsIn } from "./act-data.ts";
import { ASKED_AGAIN_ENTRY } from "./asked-again.ts";
import { ActEntry, type Answerer, type SaidAsked, type SaidByExo } from "./contract.ts";
import { entriesOf } from "./ending.ts";
import { excerptOf } from "./excerpt.ts";
import { HoldingMost, newestFirst, type Said as Place, wordsSought } from "./holding-most.ts";
import type { Said } from "./exo-form.ts";
import { whenOf } from "./when.ts";

type Turn = Static<typeof Said>["found"][number];
/** Where a search goes on: after what was said at this place, with what has `held` of its words. */
interface Cursor extends Place { readonly held: number }
const nameOf = (words: string): string => createHash("sha256").update(words).digest("base64url").slice(0, 16);
/** The `next` of a part of what was said with these `words`; undefined for any other, which is the surface's to go on with or to refuse. */
export function cursorIn(after: string | undefined, words: string): Cursor | undefined {
  const [, name, held, at, entry] = /^said (\S+) (\d+) (\d+) (\d+)$/.exec(after ?? "") ?? [];
  return name === nameOf(words) ? { held: Number(held), at: Number(at), entry: Number(entry) } : undefined;
}

/** Who said an entry, and their bare words: a person, on the surface or in Pi Roam's own chat, or Exo. Undefined for all else, as tools' results, notes and summaries. */
function saidIn(entry: EntryRecord): { readonly who: string; readonly text: string; readonly at: number } | undefined {
  const message = entry.model?.[0];
  if (message?.role === "assistant" && entry.kind === "pi.assistant")
    return { who: "Exo", text: message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n"), at: message.timestamp };
  if (message?.role !== "user" || (entry.kind !== ActEntry.kind && entry.kind !== INPUT_ENTRY)) return undefined;
  const author = inputAuthor(entry);
  // A finished change is an act too, but the plugin tells of it.
  if (author?.kind !== "person") return undefined;
  const text = sentWith(entry, message.content);
  return { who: author.name, text: entry.kind === ActEntry.kind ? wordsIn(text) : text, at: message.timestamp };
}

/** What Pi Roam keeps of an answer in the sheet of a question: neither who gave it nor the question, only the call that asked. */
const Reply = obj({ request: str<RequestId>(), status: lit("resolved"), answer: obj({ text: str() }, { open: true }), toolCall: str() }, { open: true });
/** The calls a script made, their arguments as JSON, which Pi Roam cuts at 200 letters, "..." in the place of the rest. */
const ScriptCalls = obj({ calls: arr(obj({ id: int(), name: str(), args: str() }, { open: true })) }, { open: true });
const Question = obj({ question: str() }, { open: true });
/** `value` when it has the shape of `schema`. */
const readAs = <Value>(schema: Schema<Value>, value: unknown): Value | undefined => (checkValue(schema, value) === undefined ? value as Value : undefined); // Cast: it was just checked.
const ASK = agentTool(Workspace.name, "ask");
/** The question in the arguments of a call that asked, as far as they are kept; "…" stands where it was cut. */
function questionIn(args: string): string | undefined {
  const read = (json: string) => { try { return readAs(Question, JSON.parse(json))?.question; } catch { return undefined; } };
  // Whole letters alone: one that is written with a "\\" may be cut too.
  const [, kept, end] = /^\{"question":"((?:[^"\\]|\\u[0-9a-f]{4}|\\[^u])*)("?)/.exec(args.slice(0, -"...".length)) ?? [];
  return read(args) ?? (kept === undefined ? undefined : read(`{"question":"${kept}${end === "" ? "…" : ""}"}`));
}
/** The questions Exo asked in an entry, by the call that did, as a reply names it. */
function askedIn({ kind, model = [] }: EntryRecord): (readonly [string, string | undefined])[] {
  return model.flatMap((message) => {
    if (message.role === "assistant" && kind === "pi.assistant")
      return message.content.flatMap((part) => (part.type === "toolCall" && part.name === ASK ? [[part.id, readAs(Question, part.arguments)?.question] as const] : []));
    if (message.role !== "toolResult") return [];
    return (readAs(ScriptCalls, message.details)?.calls ?? []).flatMap(({ id, name, args }) => (name === ASK ? [[`${message.toolCallId}/c${String(id)}`, questionIn(args)] as const] : []));
  });
}

/** What the server says of what was said: what Exo wrote in comments with the words, and who answered its questions (`said` and `whoAnswered` of `SurfaceActs`). */
interface Asks {
  readonly comments: (asked: SaidAsked) => Promise<SaidByExo>;
  readonly whoAnswered: (requests: RequestId[]) => Promise<readonly (Static<typeof Answerer> | null)[]>;
}
/** An answer in a question's sheet. */
interface Answered { readonly request: RequestId; readonly answer: string; readonly question: string | undefined }
/**
 * One part, in `room` letters, of the turns before the one under way and of Exo's comments before it that have all of `words`, each word
 * anywhere, the newest first; when none has them all, `some` says so and it is those that have the most of them. An act that was asked again
 * is there once, as it was asked last. `comments` asks whether Exo may read here, so nothing is given that it does not answer to.
 */
export async function saidWith(words: string, room: number, { comments, whoAnswered }: Asks, api: Pick<ToolExecutionApi, "conversationId" | "commit" | "snapshot">, context: Context, cursor?: Cursor): Promise<{ readonly revision: number; readonly said: Static<typeof Said> }> {
  const { conversationId } = api;
  const sought = wordsSought(words);
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first ?? Infinity;
  const turns = new HoldingMost<Place & { readonly who?: string; readonly answered?: Answered }>(sought, cursor?.held);
  /** The answers whose question is still to come, as it was asked before; and the questions seen, for one that was answered while its script ran on. */
  const [open, questions] = [new Map<string, Omit<Answered, "question"> & Place>(), new Map<string, string | undefined>()];
  const answer = ({ at, entry, ...one }: Omit<Answered, "question"> & Place, question: string | undefined) => { turns.look([question ?? "", one.answer].join("\n"), { at, entry, answered: { ...one, question } }); };
  const again = new Set<EntryId>();
  let began = Infinity;
  for await (const entry of entriesOf((next) => api.commit((tx) => tx.scanEntries({ conversationId, order: "descending" }, 100, next), context))) {
    // It stands after the acts whose words it took back.
    if (entry.kind === ASKED_AGAIN_ENTRY) for (const { target } of entry.edits ?? []) again.add(target);
    if (entry.id >= round) began = entry.model?.[0]?.timestamp ?? began;
    for (const [call, question] of askedIn(entry)) {
      const its = open.get(call);
      if (its !== undefined) answer(its, question);
      open.delete(call);
      questions.set(call, question);
    }
    const reply = entry.id < round && entry.kind === "pi.things.reply" ? readAs(Reply, entry.data) : undefined;
    if (reply !== undefined) {
      const place = { at: entry.model?.[0]?.timestamp ?? 0, entry: entry.id };
      if (cursor === undefined || newestFirst(cursor, place) < 0) open.set(reply.toolCall, { ...place, request: reply.request, answer: reply.answer.text });
      continue;
    }
    const said = entry.id < round && !again.has(entry.id) ? saidIn(entry) : undefined;
    if (said === undefined) continue;
    const place = { at: said.at, entry: entry.id };
    if (cursor === undefined || newestFirst(cursor, place) < 0) turns.look(said.text, { ...place, who: said.who });
  }
  for (const [call, its] of open) answer(its, questions.get(call));
  // An entry of the same time stands before a comment.
  const before = cursor === undefined ? began : cursor.at + (cursor.entry > 0 ? 1 : 0);
  const { revision, held, found } = await comments({ words, held: turns.held, ...(before !== Infinity && { before }) });
  const all: readonly (Place & Pick<Turn, "who" | "thread" | "blockGone" | "words"> & { readonly answered?: Answered })[] = [...(held > turns.held ? [] : turns.found), ...found.map((one) => ({ ...one, entry: 0, who: "Exo" }))].toSorted(newestFirst);
  const shown = (text: string) => { const there = sought.map((word) => word.exec(text)).find((one) => one !== null); return excerptOf(text, there?.index ?? 0, there?.[0].length ?? 0); };
  const partOf = (known: ReadonlyMap<RequestId, Static<typeof Answerer> | null>): Turn[] => {
    const part: Turn[] = [];
    let left = room;
    for (const one of all) {
      const { entry, at, words: excerpt, answered, ...rest } = one;
      const its = answered && known.get(answered.request);
      const turn = {
        ...(entry > 0 && { entry }), ...rest,
        ...(answered === undefined ? { at: whenOf(at), words: excerpt } : {
          ...(its ? { ...(its.who !== undefined && { who: its.who }), at: whenOf(its.at) } : { by: whenOf(at) }),
          ...(answered.question !== undefined && { question: shown(answered.question) }), words: shown(answered.answer),
        }),
      };
      left -= JSON.stringify(turn).length + 1;
      if (left < 0) break;
      part.push(turn);
    }
    return part;
  };
  // Only of those there is room for, which with a name are no more.
  const requests = all.slice(0, partOf(new Map()).length).flatMap((one) => (one.answered ? [one.answered.request] : []));
  const names = requests.length === 0 ? [] : await whoAnswered(requests);
  const part = partOf(new Map(requests.map((request, at) => [request, names[at] ?? null])));
  const last = part.length < all.length ? all[part.length - 1] : undefined;
  return { revision, said: { found: part, ...(all.length > 0 && held < sought.length && { some: true as const }), next: last === undefined ? null : `said ${nameOf(words)} ${String(held)} ${String(last.at)} ${String(last.entry)}` } };
}
