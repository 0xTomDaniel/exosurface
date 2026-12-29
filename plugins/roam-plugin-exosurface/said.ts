// What was said in the conversation a surface's Exo works in, found by words, on the session's worker. Pi Roam's own history search
// leaves out what a person said on the surface, as its index takes only Pi Roam's own kinds of entries, and gives no date (#709). This
// keeps no index: each search reads the transcript, 28,000 entries in a third of a second.
import type { Context, Static } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { type EntryId, type EntryRecord, LiveDoc, type ToolExecutionApi } from "@earendil-works/pi-roam/v1/worker";
import { sentWith, wordsIn } from "./act-data.ts";
import { ASKED_AGAIN_ENTRY } from "./asked-again.ts";
import { ActEntry } from "./contract.ts";
import { entriesOf } from "./ending.ts";
import { excerptOf, soughtIn } from "./excerpt.ts";
import type { Said } from "./exo-form.ts";

type Turn = Static<typeof Said>["found"][number];
/** Where a search goes on: below the entry `before`, with the turns that have `held` of its words. */
interface Cursor { readonly held: number; readonly before: number }
/** The `next` of a part of what was said, told apart from that of the surface; undefined for any other. */
export function cursorIn(after: string | undefined): Cursor | undefined {
  const [, held, before] = /^said (\d+) (\d+)$/.exec(after ?? "") ?? [];
  return held === undefined ? undefined : { held: Number(held), before: Number(before) };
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

/**
 * One part, in `room` letters, of the turns before the one under way that have all of `words`, each word anywhere, the newest first; when none
 * has them all, `some` says so and it is those that have the most of them. An act that was asked again is there once, as it was asked last.
 */
export async function saidWith(words: string, room: number, api: Pick<ToolExecutionApi, "conversationId" | "commit" | "snapshot">, context: Context, cursor?: Cursor): Promise<Static<typeof Said>> {
  const { conversationId } = api;
  // The longest first: an excerpt is of the first that is there.
  const sought = [...new Set(words.toLowerCase().split(/\s+/).filter((word) => word !== ""))].toSorted((a, b) => b.length - a.length).map(soughtIn);
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first;
  const end = Math.min(round ?? Infinity, cursor?.before ?? Infinity);
  const again = new Set<EntryId>();
  let [held, found, left, isFull]: [number, Turn[], number, boolean] = [cursor?.held ?? 1, [], room, false];
  for await (const entry of entriesOf((next) => api.commit((tx) => tx.scanEntries({ conversationId, order: "descending" }, 100, next), context))) {
    // It stands after the acts whose words it took back.
    if (entry.kind === ASKED_AGAIN_ENTRY) for (const { target } of entry.edits ?? []) again.add(target);
    const said = entry.id < end && !again.has(entry.id) ? saidIn(entry) : undefined;
    if (said === undefined) continue;
    const there = sought.flatMap((one) => one.exec(said.text) ?? []);
    const [first] = there;
    if (first === undefined || there.length < held || (cursor !== undefined && there.length !== held)) continue;
    if (there.length > held) [held, found, left, isFull] = [there.length, [], room, false];
    if (isFull) continue;
    const at = said.text.indexOf(first);
    const turn = { entry: entry.id, who: said.who, at: `${new Date(said.at).toISOString().slice(0, 16).replace("T", " ")} UTC`, words: excerptOf(said.text, at, first.length) };
    left -= JSON.stringify(turn).length + 1;
    isFull = left < 0;
    if (!isFull) found.push(turn);
    else if (held === sought.length) break;
  }
  const last = found.at(-1);
  return { found, ...(last !== undefined && held < sought.length && { some: true as const }), next: isFull && last !== undefined ? `said ${String(held)} ${String(last.entry)}` : null };
}
