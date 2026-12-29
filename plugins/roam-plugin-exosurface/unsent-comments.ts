// A person's comments that Roam does not have yet, on their device alone: the words they are writing, and those sent whose
// answer is not in. A sent one stays here until it is seen among the comments, so its words are never only in a call.
import { arr, bool, map, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import type { CommentTarget } from "./editor/asking.tsx";
import type { Ref } from "./editor/blocks.ts";
import { type Joined, linesOf } from "./editor/live-threads.ts";
import { draftKey, type Drafts, type Message, type PersonId, type Replies, type ThreadId, type Threads } from "./editor/threads.ts";

/** The stored form, version 1: fields are only added, each `opt`, or a browser's older record is refused and its words are lost. */
const Unsent = obj({
  /** The words being written, by `draftKey`. */
  words: map(str()),
  /** The line of each thread with words of a reply: its thread may go, and then nothing else tells where they were. */
  on: opt(map(str())),
  /** The comments on their way, in the order they were sent. */
  sent: arr(obj({
    /** The act's own id, the same when it is sent again. */
    cause: str(),
    message: str(),
    thread: str(),
    block: str(),
    /** It begins its thread. */
    first: bool(),
    text: str(),
    /** What the person finished before it, which goes along. */
    finished: opt(arr(str())),
  })),
});
export type Unsent = Readonly<Static<typeof Unsent>>;
export type SentComment = Readonly<Unsent["sent"][number]>;

/** One for each surface: only one page of a browser has it open. */
export const UnsentSlot = plugin("exosurface.surfaces").pageSlot<Unsent>("unsent-comments", {
  initial: { words: {}, sent: [] },
  stored: { version: 1, schema: Unsent, evict: "last" },
});

/** Where the unsent words of a comment or reply are kept. */
export const keyOf = (target: CommentTarget): string => draftKey(target.to === "comment" ? { newOn: target.block } : { replyTo: target.thread });
export function written({ words, ...was }: Unsent, key: string, now: string): Unsent {
  const others = Object.entries(words).filter(([one]) => one !== key);
  return { ...was, words: Object.fromEntries(now === "" ? others : [...others, [key, now]]) };
}
export function sending(unsent: Unsent, from: string, comment: SentComment): Unsent {
  const left = written(unsent, from, "");
  return { ...left, sent: [...left.sent, comment] };
}
/** The threads that the words of replies are for, whether they are there or not. */
const repliesIn = (words: Unsent["words"]): readonly ThreadId[] =>
  Object.entries(words).flatMap(([key, said]) => (said.trim() === "" ? [] : (JSON.parse(key) as { readonly replyTo?: ThreadId }).replyTo ?? []));
/** Notes the line of each thread with words of a reply while the thread is there, and forgets those without words. */
export function placed(unsent: Unsent, there: readonly Pick<Message, "thread" | "block">[]): Unsent {
  const { on = {}, words } = unsent;
  const now = Object.fromEntries(repliesIn(words).flatMap((thread) => {
    const block = on[thread] ?? there.find((one) => one.thread === thread)?.block;
    return block === undefined ? [] : [[thread, block] as const];
  }));
  const isSame = Object.keys(now).length === Object.keys(on).length && Object.keys(now).every((thread) => thread in on);
  return isSame ? unsent : { ...unsent, on: now };
}
/** The line on which the words of each reply show; null: an older page kept them, and their thread went before a newer one saw it. */
export function repliesOn({ words, on = {} }: Unsent, joined: readonly Joined[]): Replies {
  const lineOf = linesOf(joined);
  return new Map(repliesIn(words).map((thread) => {
    const block = on[thread];
    return [thread, block === undefined ? null : lineOf(block)];
  }));
}
/** `words` that come to where others may stand already go in front of those: neither are lost. */
export const inFrontOf = (there: string, words: string): string => (there.trim() === "" ? words : words.trim() === "" ? there : `${words}\n${there}`);
export const brought = (unsent: Unsent, key: string, words: string): Unsent => written(unsent, key, inFrontOf(unsent.words[key] ?? "", words));
const newOn = (words: Unsent["words"], ref: Ref): string => words[draftKey({ newOn: ref })] ?? "";
/** The line on which the new comment that shows on `line` was begun: that line, or one joined to it that has words when it has none. Its words stay under that one, so they go back with it. */
export function begunOn({ words }: Unsent, line: Ref, joined: readonly Joined[]): Ref {
  const lineOf = linesOf(joined);
  return [line, ...joined.map(({ ref }) => ref).filter((ref) => lineOf(ref) === line)].find((ref) => newOn(words, ref).trim() !== "") ?? line;
}
/** The words by the line they show on. */
export function shownWords(unsent: Unsent, joined: readonly Joined[]): Drafts {
  const shown = new Map(Object.entries(unsent.words));
  const lineOf = linesOf(joined);
  for (const { ref } of joined) shown.delete(draftKey({ newOn: ref }));
  for (const line of new Set(joined.map(({ ref }) => lineOf(ref)))) shown.set(draftKey({ newOn: line }), newOn(unsent.words, begunOn(unsent, line, joined)));
  return shown;
}
/** The comment will not arrive: its words go back in front of what was written there since. A reply stays one, also when its thread is gone. */
export function takenBack(unsent: Unsent, comment: SentComment): Unsent {
  // By its id: read from the browser again, it is another object.
  if (!unsent.sent.some(({ cause }) => cause === comment.cause)) return unsent;
  const key = draftKey(comment.first ? { newOn: comment.block } : { replyTo: comment.thread });
  const on = comment.first ? unsent.on : { ...unsent.on, [comment.thread]: comment.block };
  return { ...brought(unsent, key, comment.text), ...(on && { on }), sent: unsent.sent.filter(({ cause }) => cause !== comment.cause) };
}
export function arrived(unsent: Unsent, messages: readonly Message[]): Unsent {
  const there = new Set(messages.map(({ id }) => id));
  const sent = unsent.sent.filter(({ message }) => !there.has(message));
  return sent.length === unsent.sent.length ? unsent : { ...unsent, sent };
}
/** The comments with those on their way after them, whatever this device's clock says. */
export function withSent(threads: Threads, sent: readonly SentComment[], me: { readonly person: PersonId; readonly name: string }): Threads {
  const there = new Set(threads.messages.map(({ id }) => id));
  const last = [...threads.messages.map(({ at }) => at), ...threads.resolved.values()].reduce((latest, at) => Math.max(latest, at), 0);
  const late = sent.filter(({ message }) => !there.has(message)).map(({ message, thread, block, text }, n): Message => ({ id: message, thread, block, text, at: last + n + 1, author: { kind: "person", ...me } }));
  return late.length === 0 ? threads : { ...threads, messages: [...threads.messages, ...late] };
}
