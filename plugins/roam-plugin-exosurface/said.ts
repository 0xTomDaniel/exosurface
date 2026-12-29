// What was said in the conversation a surface's Exo works in, and in Exo's comments there, found by words, on the session's worker. The
// comments come from their own rows, as the conversation has only the scripts that wrote them. Pi Roam's own history search leaves out what a person said on the surface, as its index takes only Pi Roam's own kinds of entries, and gives no date (#709). This
// keeps no index: each search reads the transcript, 28,000 entries in less than half a second.
import { createHash } from "node:crypto";
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type EntryId, type EntryRecord, LiveDoc, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { sentWith, wordsIn } from "./act-data.ts";
import { ASKED_AGAIN_ENTRY } from "./asked-again.ts";
import { ActEntry, type SaidAsked, type SaidByExo } from "./contract.ts";
import { entriesOf } from "./ending.ts";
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

/** What Exo wrote in comments with the words, as the server finds it (`said` of `SurfaceActs`). */
type AskComments = (asked: SaidAsked) => Promise<SaidByExo>;
/**
 * One part, in `room` letters, of the turns before the one under way and of Exo's comments before it that have all of `words`, each word
 * anywhere, the newest first; when none has them all, `some` says so and it is those that have the most of them. An act that was asked again
 * is there once, as it was asked last. `comments` asks whether Exo may read here, so nothing is given that it does not answer to.
 */
export async function saidWith(words: string, room: number, comments: AskComments, api: Pick<ToolExecutionApi, "conversationId" | "commit" | "snapshot">, context: Context, cursor?: Cursor): Promise<{ readonly revision: number; readonly said: Static<typeof Said> }> {
  const { conversationId } = api;
  const sought = wordsSought(words);
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first ?? Infinity;
  const turns = new HoldingMost<Place & { readonly who: string }>(sought, cursor?.held);
  const again = new Set<EntryId>();
  let began = Infinity;
  for await (const entry of entriesOf((next) => api.commit((tx) => tx.scanEntries({ conversationId, order: "descending" }, 100, next), context))) {
    // It stands after the acts whose words it took back.
    if (entry.kind === ASKED_AGAIN_ENTRY) for (const { target } of entry.edits ?? []) again.add(target);
    if (entry.id >= round) began = entry.model?.[0]?.timestamp ?? began;
    const said = entry.id < round && !again.has(entry.id) ? saidIn(entry) : undefined;
    if (said === undefined) continue;
    const place = { at: said.at, entry: entry.id };
    if (cursor === undefined || newestFirst(cursor, place) < 0) turns.look(said.text, { ...place, who: said.who });
  }
  // An entry of the same time stands before a comment.
  const before = cursor === undefined ? began : cursor.at + (cursor.entry > 0 ? 1 : 0);
  const { revision, held, found } = await comments({ words, held: turns.held, ...(before !== Infinity && { before }) });
  const all = [...(held > turns.held ? [] : turns.found), ...found.map((one) => ({ ...one, entry: 0, who: "Exo" }))].toSorted(newestFirst);
  const part: Turn[] = [];
  let left = room;
  for (const { entry, at, words: excerpt, ...one } of all) {
    const turn = { ...(entry > 0 && { entry }), ...one, at: whenOf(at), words: excerpt };
    left -= JSON.stringify(turn).length + 1;
    if (left < 0) break;
    part.push(turn);
  }
  const last = part.length < all.length ? all[part.length - 1] : undefined;
  return { revision, said: { found: part, ...(all.length > 0 && held < sought.length && { some: true as const }), next: last === undefined ? null : `said ${nameOf(words)} ${String(held)} ${String(last.at)} ${String(last.entry)}` } };
}
