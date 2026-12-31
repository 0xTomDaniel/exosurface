// The comments on a surface's blocks: which threads there are, which are resolved, what each person has read, and where a
// person's unsent words belong. It knows a block only by its ref and never looks at it. It saves nothing and has no clock:
// `propose` answers an act with the writes to save, and ids and times come in with the act.
import type { Ref } from "./blocks.ts";
import type { Author } from "./exo-on-surface.ts";

export type ThreadId = string;
type MessageId = string;
/** A person's id, as in Author. */
export type PersonId = string;
/** Milliseconds since the epoch. */
export type Time = number;

export interface Message {
  readonly id: MessageId;
  readonly thread: ThreadId;
  /** The block, item, bullet or option the thread hangs on. */
  readonly block: Ref;
  readonly author: Author;
  readonly text: string;
  readonly at: Time;
}

/** Everything saved about the threads of one surface. */
export interface Threads {
  readonly messages: readonly Message[];
  /** When a thread was last resolved. A later message opens it again. */
  readonly resolved: ReadonlyMap<ThreadId, Time>;
  /** Who resolved a thread, where that is known. */
  readonly resolvers?: ReadonlyMap<ThreadId, Author>;
  readonly readers: ReadonlyMap<PersonId, Reader>;
  /** What each act did, by `actKey`: how a repeated act is known. */
  readonly acts: ReadonlyMap<string, Done>;
}

interface Reader {
  /** When the person first opened the surface: nothing older is new to them. */
  readonly since: Time;
  /** Per thread, the time of the newest message they have read. */
  readonly upTo: ReadonlyMap<ThreadId, Time>;
}

/** What an act did: the thread it was about, and the message it made. */
interface Done {
  readonly thread: ThreadId;
  readonly message: MessageId | null;
}

/** `id` is reused on every retry: the same author and id again gives the same result and writes nothing. */
export type Act = { readonly id: string; readonly at: Time } & (
  | {
      readonly do: "add";
      readonly author: Author;
      readonly block: Ref;
      readonly thread: ThreadId;
      readonly message: MessageId;
      readonly text: string;
    }
  | {
      /** To a resolved thread too: that opens it again. */
      readonly do: "reply";
      readonly author: Author;
      readonly thread: ThreadId;
      readonly message: MessageId;
      readonly text: string;
    }
  | { readonly do: "resolve" | "reopen"; readonly author: Author; readonly thread: ThreadId }
  /** Everything up to this message was on the person's screen. */
  | {
      readonly do: "read";
      readonly author: Author & { readonly kind: "person" };
      readonly thread: ThreadId;
      readonly message: MessageId;
    }
);

export type Write =
  | { readonly write: "message"; readonly message: Message }
  /** null: open. */
  | { readonly write: "resolved"; readonly thread: ThreadId; readonly at: Time | null }
  | {
      readonly write: "read";
      readonly person: PersonId;
      readonly thread: ThreadId;
      readonly upTo: Time;
    }
  | { readonly write: "act"; readonly key: string; readonly done: Done };

type Answer =
  /** Save all the writes or none. Empty: there is nothing to change. */
  | {
      readonly ok: true;
      readonly repeated: boolean;
      readonly done: Done;
      readonly writes: readonly Write[];
    }
  /** `say` is what the author is told. */
  | { readonly ok: false; readonly code: "blank" | "gone" | "taken"; readonly say: string };

export interface Thread {
  readonly id: ThreadId;
  readonly block: Ref;
  /** Oldest first, never empty. */
  readonly messages: readonly [Message, ...Message[]];
  readonly resolved: boolean;
  /** Who resolved it; undefined on an open one, and where nobody knows. */
  readonly resolvedBy?: Author;
}

/** Decides an act on the threads as they are now. Changes nothing. */
export function propose(threads: Threads, act: Act): Answer {
  const key = actKey(act.author, act.id);
  const before = threads.acts.get(key);
  if (before) return { ok: true, repeated: true, done: before, writes: [] };
  if (act.do === "add") return post(threads, act, key, act.block);
  const thread = threadById(threads, act.thread);
  if (!thread) return { ok: false, code: "gone", say: "That thread is no longer there." };
  if (act.do === "reply") return post(threads, act, key, thread.block);
  const done: Done = { thread: thread.id, message: null };
  if (act.do === "read") return read(threads, act, thread, done);
  const writes: Write[] = [{ write: "act", key, done }];
  if (thread.resolved !== (act.do === "resolve"))
    writes.unshift({
      write: "resolved",
      thread: thread.id,
      at: act.do === "resolve" ? Math.max(act.at, newest(thread).at) : null,
    });
  return { ok: true, repeated: false, done, writes };
}

/** The threads on a block, the oldest first. */
export function threadsOn(threads: Threads, block: Ref): readonly Thread[] {
  return group(
    threads,
    threads.messages.filter((message) => message.block === block),
  );
}

/** How many messages of an open thread are new to a person: others' messages, later than what they have read. */
export function unreadIn(threads: Threads, thread: Thread, person: PersonId): number {
  if (thread.resolved) return 0;
  const reader = threads.readers.get(person);
  const upTo = Math.max(reader?.since ?? 0, reader?.upTo.get(thread.id) ?? 0);
  return thread.messages.filter((message) => !isBy(message, person) && message.at > upTo).length;
}

/** The thread a block's comments open at: the first with something new, else the latest open one. null: a new comment. */
export function threadToOpen(threads: Threads, block: Ref, person: PersonId): ThreadId | null {
  const open = threadsOn(threads, block).filter((thread) => !thread.resolved);
  return (open.find((thread) => unreadIn(threads, thread, person) > 0) ?? open.at(-1))?.id ?? null;
}

/** Where one person's unsent words belong: a new comment on a block, or a reply in a thread. */
type DraftPlace = { readonly newOn: Ref } | { readonly replyTo: ThreadId };

/** One person's unsent words, by `draftKey`. Never saved with the threads, never among the writes. */
export type Drafts = ReadonlyMap<string, string>;

/** The line of each thread that one person has an unsent reply to, also of one that is gone; null: not known. */
export type Replies = ReadonlyMap<ThreadId, Ref | null>;

export function draftKey(place: DraftPlace): string {
  return JSON.stringify(place);
}

/** Where a block holds unsent words: its new comment first, then its oldest thread that has some, then one of `replies` whose thread is gone. */
export function draftOn(threads: Threads, drafts: Drafts, block: Ref, replies: Replies = new Map()): DraftPlace | null {
  const places: DraftPlace[] = [
    { newOn: block },
    ...threadsOn(threads, block).map((thread) => ({ replyTo: thread.id })),
    ...[...replies].flatMap(([thread, line]) => (line === block ? [{ replyTo: thread }] : [])),
  ];
  return places.find((place) => (drafts.get(draftKey(place)) ?? "").trim() !== "") ?? null;
}

export function isBy(message: Pick<Message, "author">, person: PersonId): boolean {
  return message.author.kind === "person" && message.author.person === person;
}

function post(
  threads: Threads,
  act: Act & { readonly do: "add" | "reply" },
  key: string,
  block: Ref,
): Answer {
  const text = act.text.trim();
  if (text === "") return { ok: false, code: "blank", say: "Write something first." };
  if (
    threads.messages.some(
      (message) =>
        message.id === act.message || (act.do === "add" && message.thread === act.thread),
    )
  )
    return { ok: false, code: "taken", say: "That comment could not be added. Send it again." };
  const done: Done = { thread: act.thread, message: act.message };
  const { author, at } = act;
  const writes: Write[] = [
    { write: "message", message: { id: act.message, thread: act.thread, block, author, text, at } },
  ];
  if (threads.resolved.has(act.thread))
    writes.push({ write: "resolved", thread: act.thread, at: null });
  // Whoever replies has read what they reply to.
  const last = threads.messages
    .filter((message) => message.thread === act.thread)
    .reduce((latest, message) => Math.max(latest, message.at), 0);
  if (author.kind === "person" && last > 0)
    writes.push({ write: "read", person: author.person, thread: act.thread, upTo: last });
  writes.push({ write: "act", key, done });
  return { ok: true, repeated: false, done, writes };
}

/** Reading only ever moves forward, so a repeat finds nothing to write and needs no record of the act. */
function read(
  threads: Threads,
  act: Act & { readonly do: "read" },
  thread: Thread,
  done: Done,
): Answer {
  const message = thread.messages.find(({ id }) => id === act.message);
  if (!message) return { ok: false, code: "gone", say: "That comment is no longer there." };
  const { person } = act.author;
  const already = threads.readers.get(person)?.upTo.get(thread.id) ?? 0;
  const writes: Write[] =
    message.at > already
      ? [{ write: "read", person, thread: thread.id, upTo: message.at }]
      : [];
  return { ok: true, repeated: false, done, writes };
}

function threadById(threads: Threads, id: ThreadId): Thread | undefined {
  return group(
    threads,
    threads.messages.filter((message) => message.thread === id),
  )[0];
}

function group(threads: Threads, messages: readonly Message[]): readonly Thread[] {
  const byThread = new Map<ThreadId, [Message, ...Message[]]>();
  for (const message of messages.toSorted((a, b) => a.at - b.at)) {
    const there = byThread.get(message.thread);
    if (there) there.push(message);
    else byThread.set(message.thread, [message]);
  }
  return [...byThread].map(([id, inThread]) => {
    const resolved = (threads.resolved.get(id) ?? -Infinity) >= newest({ messages: inThread }).at;
    const by = resolved ? threads.resolvers?.get(id) : undefined;
    return { id, block: inThread[0].block, messages: inThread, resolved, ...(by && { resolvedBy: by }) };
  });
}

function newest({ messages }: Pick<Thread, "messages">): Message {
  return messages.at(-1) ?? messages[0];
}

/** Names an act among those already done. */
export function actKey(author: Author, id: string): string {
  return JSON.stringify([author.kind, author.kind === "person" ? author.person : author.session, id]);
}
