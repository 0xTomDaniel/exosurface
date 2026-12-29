// The words of Exo's rounds that are not on the surface, for the visible fallback: kept from the first ending in words until
// Exo answers on the surface. This file alone makes the rows, in the store that keeps the surface. A round is one turn of Exo's,
// named by the first entry of its run in the transcript.
import {
  and,
  arr,
  bool,
  eq,
  gt,
  int,
  json,
  lt,
  obj,
  queries,
  query,
  SessionId,
  type StoreSelf,
  str,
  type Tx,
} from "@earendil-works/pi-roam/v1";
import { Ended, type OpenAct } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** One row per round that ended in words. */
const Turns = surfacesPlugin.table("turns", {
  version: 1,
  columns: {
    session: SessionId,
    round: int(),
    /** After it ended in words Exo changed the surface, or had replied to each of the comments it was asked: that is its answer, and `text` is empty. */
    answered: bool(),
    /** The acts the round answers, in the order Exo got them. */
    causes: json(arr(str<CauseId>()), { version: 1 }),
    /** The newest words Exo ended with outside the surface, whole. */
    text: str(),
  },
  key: ["session", "round"],
});

/** What Exo answered in comments, by round: the threads it replied in, and under `thread` too the cause of each act that is no comment and for which it began one. Both are ids made anew each time, so none is ever the other's. */
const Replies = surfacesPlugin.table("turn-replies", { version: 1, columns: { session: SessionId, round: int(), thread: str() }, key: ["session", "round", "thread"] });

/** The act of a cause as its dispatch row has it. */
type ActOf = (cause: CauseId) => Promise<OpenAct | undefined>;

/** What the plugin's other objects read live: the rounds whose words are not on the surface, oldest first, for the visible fallback; one still under way is here too. */
export const UNDELIVERED = { undelivered: queries(Ended, { ofSession: obj({ session: SessionId }) }) };

/** The rows, for the store that keeps the surface: it calls these in its own transactions. */
export function turnsOf(self: Pick<StoreSelf, "table" | "queries">) {
  const rows = self.table(Turns);
  const replies = self.table(Replies);
  const isReplied = async (tx: Tx, session: SessionId, round: number, cause: CauseId, { kind, thread }: OpenAct): Promise<boolean> => {
    const answered = kind === "comment" ? thread : cause;
    return answered !== undefined && (await tx.get(replies, { session, round, thread: answered })) !== undefined;
  };
  /**
   * The acts of a round that have no answer yet, null when all have one: a reply in its thread answers a comment, and nothing else; a comment Exo began for it answers any other act. All of a round's
   * acts came before Exo began on it, so one reply answers every comment in that thread. One without a row is open, unnamed.
   */
  const openOf = async (tx: Tx, session: SessionId, round: number, causes: readonly CauseId[], actOf: ActOf): Promise<OpenAct[] | null> => {
    const open: OpenAct[] = [];
    let isAnswered = true;
    for (const cause of causes) {
      const act = await actOf(cause);
      if (act !== undefined && (await isReplied(tx, session, round, cause, act))) continue;
      isAnswered = false;
      if (act !== undefined) open.push(act);
    }
    return isAnswered ? null : open;
  };
  /** Notes an answer; the words kept of the round go once no act of it is open. */
  const answer = async (tx: Tx, session: SessionId, round: number, thread: string, actOf: ActOf): Promise<void> => {
    tx.put(replies, { session, round, thread });
    const known = await tx.get(rows, { session, round });
    if (known && (await openOf(tx, session, round, known.causes, actOf)) === null) tx.put(rows, { ...known, answered: true, text: "" });
  };
  return {
    /** Exo changed the surface in `round`, in the transaction that keeps the change. An answer only if its words came before. */
    drew: async (tx: Tx, session: SessionId, round: number): Promise<void> => {
      const known = await tx.get(rows, { session, round });
      if (known) tx.put(rows, { ...known, answered: true, text: "" });
    },
    /** Exo replied in `thread` in `round`, in the transaction that keeps the reply. */
    replied: answer,
    /** Exo began a comment for the act `cause` in `round`, in the transaction that keeps it. A person's comment it does not answer. */
    commented: async (tx: Tx, session: SessionId, round: number, cause: CauseId, actOf: ActOf): Promise<void> => {
      const act = await actOf(cause);
      if (act !== undefined && act.kind !== "comment") await answer(tx, session, round, cause, actOf);
    },
    /**
     * Exo ended `round` with words outside the surface. They are kept unless it changed the surface since it ended so before,
     * or no act of the round is open. Gives the open ones when they are kept, else null: Exo has answered.
     */
    ended: async (tx: Tx, session: SessionId, { round, causes, text }: Ended, actOf: ActOf): Promise<OpenAct[] | null> => {
      if ((await tx.get(rows, { session, round }))?.answered) return null;
      const open = await openOf(tx, session, round, causes, actOf);
      if (open === null) return null;
      tx.put(rows, { session, round, answered: false, causes, text });
      return open;
    },
    /** What `round` left `act` with: an answer in a comment, words that are not on the surface, or neither. */
    answerTo: async (tx: Tx, session: SessionId, round: number, act: OpenAct & { readonly cause: CauseId }): Promise<"reply" | "words" | undefined> => {
      if (await isReplied(tx, session, round, act.cause, act)) return "reply";
      return (await tx.get(rows, { session, round }))?.answered === false ? "words" : undefined;
    },
    /** The threads and acts Exo answered in a comment in the rounds between these two, the newest round first; which of the two an id is, the caller knows. */
    answeredIn: async function* (tx: Tx, session: SessionId, after: number, before: number): AsyncGenerator<string> {
      const its = query(Replies).where((row) => and(eq(row.session, session), gt(row.round, after), lt(row.round, before)));
      for await (const { thread } of tx.rows(replies, its.orderBy((row) => row.round, "desc"))) yield thread;
    },
    /** Deletes every row of a session that is removed for good. Again, or with nothing there, it changes nothing. */
    forget: (tx: Tx, session: SessionId): void => {
      tx.deleteWhere(rows, (row) => eq(row.session, session));
      tx.deleteWhere(replies, (row) => eq(row.session, session));
    },
    undelivered: self.queries(
      rows,
      { map: ({ round, causes, text }) => ({ round, causes, text }), reads: ["round", "causes", "text"] },
      {
        ofSession: ({ session }: { session: SessionId }) =>
          query(Turns).where((row) => and(eq(row.session, session), eq(row.answered, false))).orderBy((row) => row.round, "asc"),
      },
    ),
  };
}
