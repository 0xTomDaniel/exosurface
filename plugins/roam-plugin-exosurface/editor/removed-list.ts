// What the Removed list shows: the blocks either side removed, each with its comments and what this person wrote there and
// did not send. The blocks are the document's own list of them; nothing is kept here. No comment and no unsent words on a line
// that is gone are left out, whatever became of the line.
import type { Ref } from "./blocks.ts";
import { lineOf, type State } from "./exo-marks.ts";
import { withoutMarks } from "./word-marks.ts";
import { draftKey, type Drafts, type Replies, type Thread, type Threads, threadsOn } from "./threads.ts";

/** A removed block as the document tells it: `held` is all that went inside it, in reading order. */
export interface Removed {
  readonly ref: Ref;
  readonly block: Pick<State, "type" | "value">;
  readonly words: State["words"];
  readonly held: readonly { readonly ref: Ref; readonly type: string; readonly parent: Ref | null; readonly words: State["words"] }[];
  readonly when: string;
}
export interface RemovedEntry {
  /** What Put back brings back; null: lines that nothing brings back, such as one that was joined to another. */
  readonly ref: Ref | null;
  readonly words: string;
  readonly when: string | null;
  readonly threads: readonly Thread[];
  /** What this person wrote there and did not send. */
  readonly unsent: readonly string[];
}

/** So many without comments are listed; those with comments all are. */
const WITHOUT = 50;

/** `removed` is newest first, and so is what this gives. `standing`: the blocks on the surface. */
export function removedEntries({ removed, standing, threads, drafts, replies = new Map() }: { readonly removed: readonly Removed[]; readonly standing: ReadonlySet<Ref>; readonly threads: Threads; readonly drafts: Drafts; readonly replies?: Replies }): readonly RemovedEntry[] {
  const listed = new Set<Ref>();
  const saidOn = (refs: readonly Ref[]) => {
    const its = refs.flatMap((ref) => threadsOn(threads, ref));
    const gone = [...replies].flatMap(([thread, line]) => (line !== null && refs.includes(line) ? [thread] : []));
    const places = new Set([...refs.map((ref) => draftKey({ newOn: ref })), ...[...its.map(({ id }) => id), ...gone].map((id) => draftKey({ replyTo: id }))]);
    return { threads: its, unsent: [...places].flatMap((place) => drafts.get(place) ?? []).filter((words) => words.trim() !== "") };
  };
  let without = 0;
  const entries = removed.flatMap(({ ref, block, words, held, when }): RemovedEntry[] => {
    if (standing.has(ref)) return [];
    const refs = [ref, ...held.map((one) => one.ref)];
    for (const one of refs) listed.add(one);
    const said = saidOn(refs);
    const line = lineOf({ ...block, words }).trim() || (held.map((one) => withoutMarks(one.words[""] ?? "").trim()).find(Boolean) ?? "");
    if (said.threads.length + said.unsent.length === 0 && ((line === "" && block.type === "text") || ++without > WITHOUT)) return [];
    return [{ ref, words: line || "Empty block", when, ...said }];
  });
  const newOn = [...drafts.keys()].flatMap((key) => (JSON.parse(key) as { readonly newOn?: Ref }).newOn ?? []);
  const lost = new Set([...threads.messages.map(({ block }) => block), ...newOn, ...[...replies.values()].flatMap((line) => line ?? [])].filter((ref) => !standing.has(ref) && !listed.has(ref)));
  const said = saidOn([...lost]);
  // No line leads to these any more, standing or gone.
  const nowhere = [...replies].filter(([thread, line]) => line === null && !threads.messages.some((one) => one.thread === thread));
  said.unsent.push(...nowhere.flatMap(([thread]) => drafts.get(draftKey({ replyTo: thread })) ?? []));
  return said.threads.length + said.unsent.length === 0 ? entries : [...entries, { ref: null, words: "Lines that are gone", when: null, ...said }];
}
