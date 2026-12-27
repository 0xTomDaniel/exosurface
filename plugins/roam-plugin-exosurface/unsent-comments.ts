// A person's comments that Roam does not have yet, on their device alone: the words they are writing, and those sent whose
// answer is not in. A sent one stays here until it is seen among the comments, so its words are never only in a call.
import { arr, bool, map, obj, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { draftKey, type Message, type PersonId, type Threads } from "./editor/threads.ts";

/** The stored form, version 1: fields are only added, each `opt`, or a browser's older record is refused and its words are lost. */
const Unsent = obj({
  /** The words being written, by `draftKey`. */
  words: map(str()),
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

export function written({ words, sent }: Unsent, key: string, now: string): Unsent {
  const others = Object.entries(words).filter(([one]) => one !== key);
  return { sent, words: Object.fromEntries(now === "" ? others : [...others, [key, now]]) };
}
export function sending(unsent: Unsent, from: string, comment: SentComment): Unsent {
  const { words, sent } = written(unsent, from, "");
  return { words, sent: [...sent, comment] };
}
/** The comment will not arrive: its words go back in front of what was written there since. A reply to a thread that is not there becomes a new comment. */
export function takenBack(unsent: Unsent, comment: SentComment, isThere: (thread: string) => boolean): Unsent {
  // By its id: read from the browser again, it is another object.
  if (!unsent.sent.some(({ cause }) => cause === comment.cause)) return unsent;
  const key = draftKey(isThere(comment.thread) ? { replyTo: comment.thread } : { newOn: comment.block });
  const since = unsent.words[key] ?? "";
  const back = written(unsent, key, since.trim() === "" ? comment.text : `${comment.text}\n${since}`);
  return { ...back, sent: unsent.sent.filter(({ cause }) => cause !== comment.cause) };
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
