// The rows of the comments on a surface, for the store that keeps the surface: a comment is saved in the save of whoever
// posts it, with what else that save keeps, or not at all. What an act does to the threads is editor/threads.ts's to say.
import { and, bool, eq, evolveTable, int, json, obj, opt, PersonId, queries, query, SessionId, str } from "@earendil-works/pi-roam/v1";
import type { Surface } from "../roam-page-code/built/live-document.js";
import type { Author } from "./editor/exo-on-surface.ts";
import { type Act, actKey, type Message, propose, type Thread, type Threads, threadsOn, type Write } from "./editor/threads.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { RowsSelf } from "./surface-store.ts";
import { ThreadAuthor, ThreadMessage, ThreadTime } from "./threads-contract.ts";

const MessagesV1 = surfacesPlugin.table("thread-messages", {
  version: 1,
  columns: { session: SessionId, id: str(), thread: str(), block: str(), author: json(ThreadAuthor, { version: 1 }), text: str(), at: int() },
  key: ["session", "id"],
  indexes: { by_time: ["session", "at"], by_thread: ["session", "thread", "at"], by_block: ["session", "block", "at"] },
});
const Messages = evolveTable(MessagesV1, (table) =>
  table
    /** The act of a person's Exo wrote it for; none on a person's, nor on one of Exo's from before this version. */
    .add("cause", opt(str()))
    /** Exo's round that wrote it, as in its operations; none where there is no cause. */
    .add("round", opt(int()))
    /** The revision of the operation that took it back, which is that one's alone: also once that was undone, so that a redo finds it. */
    .add("takenBack", opt(int()))
    /** It is taken back now: nobody is shown it, and its words are kept for an undo. */
    .add("gone", bool({ default: false })));
/** The threads that are resolved. */
const Resolved = surfacesPlugin.table("thread-resolved", { version: 1, columns: { session: SessionId, thread: str(), at: int() }, key: ["session", "thread"] });
/**
 * Who resolved a thread, beside `Resolved` and not in it: a build from before this table goes on with a store that has it, and
 * writes the other alone. So a row counts only while its time is the one there.
 */
const Resolvers = surfacesPlugin.table("thread-resolvers", { version: 1, columns: { session: SessionId, thread: str(), at: int(), by: json(ThreadAuthor, { version: 1 }) }, key: ["session", "thread"] });
/** How far each person has read each thread. */
const Reads = surfacesPlugin.table("thread-reads", { version: 1, columns: { session: SessionId, person: PersonId, thread: str(), at: int() }, key: ["session", "person", "thread"] });
/** Who has opened the comments, and the time of the newest message there was then: up to it nothing is new to them. */
const Readers = surfacesPlugin.table("thread-readers", { version: 1, columns: { session: SessionId, person: PersonId, since: int() }, key: ["session", "person"] });
/** What each act did, so that one sent again does nothing more. */
const Acts = surfacesPlugin.table("thread-acts", { version: 1, columns: { session: SessionId, key: str(), thread: str(), message: opt(str()) }, key: ["session", "key"] });

const ofSession = { of: obj({ session: SessionId }) };
const ofPerson = { of: obj({ session: SessionId, person: PersonId }) };
/** What the plugin's other objects read live: the comments, oldest first, and what one person has read. */
export const THREADS = {
  threadMessages: queries(ThreadMessage, ofSession),
  threadsResolved: queries(ThreadTime, ofSession),
  threadResolvers: queries(obj({ thread: str(), at: int(), by: ThreadAuthor }), ofSession),
  threadReads: queries(ThreadTime, ofPerson),
  threadReaders: queries(obj({ since: int() }), ofPerson),
};

/** What Exo writes a comment for: the act, and the round it does so in. */
interface MadeFor {
  readonly cause: string;
  readonly round: number;
}
/** A comment that is part of what Exo did for an act. */
export interface MadeComment {
  readonly id: string;
  readonly thread: string;
  readonly block: string;
  readonly text: string;
  /** A person wrote in its thread after it: it is not taken back any more. */
  readonly answered: boolean;
}

interface In {
  readonly session: SessionId;
}
interface Of extends In {
  readonly person: PersonId;
}
const messageOf = ({ id, thread, block, author, text, at }: Message): Message => ({ id, thread, block, author, text, at });

/** The comments, for the store that keeps the surface. */
export function threadsOf(self: RowsSelf) {
  const messages = self.table(Messages);
  const resolved = self.table(Resolved);
  const resolvers = self.table(Resolvers);
  const reads = self.table(Reads);
  const readers = self.table(Readers);
  const acts = self.table(Acts);
  const inThread = (session: SessionId, thread: string) => query(Messages).where((row) => and(eq(row.session, session), eq(row.thread, thread), eq(row.gone, false)));
  /** The time of the newest message on the surface, 0 with none. */
  const newestAt = async (tx: ServerTx, session: SessionId): Promise<number> =>
    (await tx.page(messages, query(Messages).where((row) => eq(row.session, session)).orderBy((row) => row.at, "desc"), 1)).items[0]?.at ?? 0;
  /** As much of the surface's threads as `act` depends on: its thread, the message that has its new id, its author's mark, itself. */
  const threadsFor = async (tx: ServerTx, session: SessionId, act: Act): Promise<Threads> => {
    const key = actKey(act.author, act.id);
    const { thread } = act;
    const found = new Map<string, Message>();
    for await (const row of tx.rows(messages, inThread(session, thread))) found.set(row.id, messageOf(row));
    const same = "message" in act ? await tx.get(messages, { session, id: act.message }) : undefined;
    if (same !== undefined) found.set(same.id, messageOf(same));
    const done = await tx.get(acts, { session, key });
    const closed = await tx.get(resolved, { session, thread });
    const person = act.author.kind === "person" ? (act.author.person as PersonId) : undefined;
    const read = person === undefined ? undefined : await tx.get(reads, { session, person, thread });
    return {
      messages: [...found.values()],
      resolved: new Map(closed === undefined ? [] : [[thread, closed.at]]),
      readers: new Map(person === undefined || read === undefined ? [] : [[person, { since: 0, upTo: new Map([[thread, read.at]]) }]]),
      acts: new Map(done === undefined ? [] : [[key, { thread: done.thread, message: done.message ?? null }]]),
    };
  };
  const put = (tx: ServerTx, session: SessionId, write: Write, by: Author, made: MadeFor | undefined): void => {
    if (write.write === "message") tx.put(messages, { session, ...write.message, ...made, gone: false });
    else if (write.write === "read") tx.put(reads, { session, person: write.person as PersonId, thread: write.thread, at: write.upTo });
    else if (write.write === "act") tx.put(acts, { session, key: write.key, thread: write.done.thread, ...(write.done.message === null ? {} : { message: write.done.message }) });
    else if (write.at === null) for (const table of [resolved, resolvers]) tx.delete(table, { session, thread: write.thread });
    else {
      tx.put(resolved, { session, thread: write.thread, at: write.at });
      tx.put(resolvers, { session, thread: write.thread, at: write.at, by });
    }
  };
  /** Every thread on a block, the oldest first. */
  const threadsAt = async (tx: ServerTx, session: SessionId, block: string): Promise<readonly Thread[]> => {
    const there: Message[] = [];
    for await (const row of tx.rows(messages, query(Messages).where((one) => and(eq(one.session, session), eq(one.block, block), eq(one.gone, false))))) there.push(messageOf(row));
    const closed = new Map<string, number>();
    for (const id of new Set(there.map((message) => message.thread))) {
      const row = await tx.get(resolved, { session, thread: id });
      if (row !== undefined) closed.set(id, row.at);
    }
    return threadsOn({ messages: there, resolved: closed, readers: new Map(), acts: new Map() }, block);
  };
  /** What Exo wrote for acts and is not taken back, the oldest first, and which act each was for, in which round. */
  const madeIn = async (tx: ServerTx, session: SessionId): Promise<readonly (MadeComment & MadeFor)[]> => {
    const lastSaid = new Map<string, number>();
    const its: (Message & MadeFor)[] = [];
    for await (const row of tx.rows(messages, query(Messages).where((one) => and(eq(one.session, session), eq(one.gone, false))).orderBy((one) => one.at, "asc"))) {
      if (row.author.kind === "person") lastSaid.set(row.thread, row.at);
      else if (row.cause !== undefined && row.round !== undefined) its.push({ ...messageOf(row), cause: row.cause, round: row.round });
    }
    return its.map(({ id, thread, block, text, at, cause, round }) => ({ id, thread, block, text, answered: (lastSaid.get(thread) ?? 0) > at, cause, round }));
  };
  const time = { map: ({ thread, at }: ThreadTime) => ({ thread, at }), reads: ["thread", "at"] as const };
  return {
    live: {
      threadMessages: self.queries(
        messages,
        { map: messageOf, reads: ["id", "thread", "block", "author", "text", "at"] },
        { of: ({ session }: In) => query(Messages).where((row) => and(eq(row.session, session), eq(row.gone, false))).orderBy((row) => row.at, "asc") },
      ),
      threadsResolved: self.queries(resolved, time, { of: ({ session }: In) => query(Resolved).where((row) => eq(row.session, session)) }),
      threadResolvers: self.queries(resolvers, { map: ({ thread, at, by }) => ({ thread, at, by }), reads: ["thread", "at", "by"] }, { of: ({ session }: In) => query(Resolvers).where((row) => eq(row.session, session)) }),
      threadReads: self.queries(reads, time, { of: ({ session, person }: Of) => query(Reads).where((row) => and(eq(row.session, session), eq(row.person, person))) }),
      threadReaders: self.queries(
        readers,
        { map: ({ since }) => ({ since }), reads: ["since"] },
        { of: ({ session, person }: Of) => query(Readers).where((row) => and(eq(row.session, session), eq(row.person, person))) },
      ),
    },
    /**
     * Saves what `act` does in the caller's save, or answers why not and saves nothing: the caller then keeps nothing of its
     * own either. Who may, and from which page, the caller has asked. `now` is the save's own look at the surface. `made`: what
     * Exo writes it for.
     */
    take: async (tx: ServerTx, session: SessionId, act: Act, now: { surface(): Promise<Surface> }, made?: MadeFor): Promise<ReturnType<typeof propose>> => {
      // What is read is told by time, so no two messages share one and none is earlier than one before, whatever the clock says.
      const at = Math.max(act.at, (await newestAt(tx, session)) + 1);
      const answer = propose(await threadsFor(tx, session, act), { ...act, at });
      if (!answer.ok || answer.repeated) return answer;
      if (act.do === "add" && !(await now.surface()).blocks.has(act.block))
        return { ok: false, code: "gone", say: "This block is no longer on the surface. Your comment was not added." };
      for (const write of answer.writes) put(tx, session, write, act.author, made);
      return answer;
    },
    /** A thread whole, and the first message of each other open thread on its block; null: there is no such thread. */
    about: async (tx: ServerTx, session: SessionId, thread: string): Promise<{ readonly thread: Thread; readonly others: readonly Message[] } | null> => {
      const block = (await tx.page(messages, inThread(session, thread), 1)).items[0]?.block;
      if (block === undefined) return null;
      const all = await threadsAt(tx, session, block);
      const own = all.find(({ id }) => id === thread);
      return own === undefined ? null : { thread: own, others: all.filter((one) => one !== own && !one.resolved).map((one) => one.messages[0]) };
    },
    /** The first message of each open thread on a block, the oldest thread first: for a new thread, before it is there. */
    openOn: async (tx: ServerTx, session: SessionId, block: string): Promise<readonly Message[]> =>
      (await threadsAt(tx, session, block)).filter((thread) => !thread.resolved).map((thread) => thread.messages[0]),
    madeIn,
    /** What Exo wrote and is not taken back, the newest first. */
    saidByExo: async function* (tx: ServerTx, session: SessionId): AsyncGenerator<Message> {
      for await (const row of tx.rows(messages, query(Messages).where((one) => and(eq(one.session, session), eq(one.gone, false))).orderBy((one) => one.at, "desc")))
        if (row.author.kind === "exo") yield messageOf(row);
    },
    /** Takes back those of `ids` that Exo wrote, with `cause` only for that act, but for each that someone answered. `by`: the revision of the operation that does. Says whether any went. */
    takeBack: async (tx: ServerTx, session: SessionId, { by, ids, cause }: { readonly by: number; readonly ids: readonly string[]; readonly cause?: string | undefined }): Promise<boolean> => {
      const its = (await madeIn(tx, session)).filter((one) => ids.includes(one.id) && !one.answered && (cause === undefined || one.cause === cause));
      for (const { id } of its) tx.update(messages, { session, id }, { gone: true, takenBack: by });
      return its.length > 0;
    },
    /** The operation of revision `by` took comments back and is undone, or, `gone`, done again: then without those that someone answered meanwhile. */
    putAgain: async (tx: ServerTx, session: SessionId, by: number, gone: boolean): Promise<void> => {
      const answered = new Set(gone ? (await madeIn(tx, session)).flatMap((one) => (one.answered ? [one.id] : [])) : []);
      const its: string[] = [];
      for await (const row of tx.rows(messages, query(Messages).where((one) => eq(one.session, session)))) if (row.takenBack === by && !answered.has(row.id)) its.push(row.id);
      for (const id of its) tx.update(messages, { session, id }, { gone });
    },
    /** Notes that a person opened the comments, the first time only: what is there by then is not new to them. */
    opened: async (tx: ServerTx, { session, person }: Of): Promise<void> => {
      if ((await tx.get(readers, { session, person })) === undefined) tx.put(readers, { session, person, since: await newestAt(tx, session) });
    },
    /** Takes away every row of a session's comments. */
    forget: (tx: ServerTx, session: SessionId): void => {
      for (const table of [messages, resolved, resolvers, reads, readers, acts]) tx.deleteWhere(table as typeof messages, (row) => eq(row.session, session));
    },
  };
}
