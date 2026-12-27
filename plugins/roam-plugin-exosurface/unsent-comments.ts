// A person's comments that Roam does not have yet, on their device alone: the words they are writing, and those sent whose
// answer is not in. A sent one stays here until it is seen among the comments, so its words are never only in a call.
import { plugin } from "@earendil-works/pi-roam/v1/web";
import { draftKey, type Message, type PersonId, type Threads } from "./editor/threads.ts";

/** A comment on its way. */
export type SentComment = Readonly<{
  /** The act's own id, the same when it is sent again. */
  cause: string;
  message: string;
  thread: string;
  block: string;
  /** It begins its thread. */
  first: boolean;
  text: string;
  /** What the person finished before it, which goes along. */
  finished?: readonly string[];
}>;
export type Unsent = Readonly<{
  /** The words being written, by `draftKey`. */
  words: Readonly<Record<string, string>>;
  /** In the order they were sent. */
  sent: readonly SentComment[];
}>;

const isUnsent = (value: unknown): value is Unsent =>
  typeof value === "object" && value !== null && "words" in value && typeof value.words === "object" && "sent" in value && Array.isArray(value.sent);

/** One for each surface: only one page of a browser has it open. */
export const UnsentSlot = plugin("exosurface.surfaces").pageSlot<Unsent>("unsent-comments", {
  initial: { words: {}, sent: [] },
  stored: { version: 1, parse: (value) => (isUnsent(value) ? value : undefined), evict: "last" },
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
  if (!unsent.sent.includes(comment)) return unsent;
  const key = draftKey(isThere(comment.thread) ? { replyTo: comment.thread } : { newOn: comment.block });
  const since = unsent.words[key] ?? "";
  const back = written(unsent, key, since.trim() === "" ? comment.text : `${comment.text}\n${since}`);
  return { ...back, sent: unsent.sent.filter((one) => one !== comment) };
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
