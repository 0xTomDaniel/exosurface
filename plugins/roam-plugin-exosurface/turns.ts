// The words of Exo's rounds that are not on the surface, for the visible fallback: kept from the first ending in words until
// Exo answers on the surface. This file alone makes the rows, in the store that keeps the surface. A round is one turn of Exo's,
// named by the first entry of its run in the transcript. Acts may join it midway, so its words are kept by how many it had: those
// said for an act are not lost to what Exo says or does for one that came later.
import {
  and,
  arr,
  bool,
  eq,
  gte,
  int,
  json,
  obj,
  queries,
  query,
  SessionId,
  type StoreSelf,
  str,
  type Tx,
} from "@earendil-works/pi-roam/v1";
import { Ended, type OpenAct } from "./contract.ts";
import type { KeptAct } from "./dispatch.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** One row per round that ended in words, and one more each time it did so again with more acts. */
const Turns = surfacesPlugin.table("turns", {
  version: 1,
  columns: {
    session: SessionId,
    /** The round, and one more for each act it had beside its first: below the next round, as each act is an entry of its own. */
    round: int(),
    /** Exo answered each of these acts on the surface after it ended in words, or said newer ones for it, or nobody asked for the words, or its person asked again: `text` is empty. */
    answered: bool(),
    /** The acts the words are for, in the order Exo got them. */
    causes: json(arr(str<CauseId>()), { version: 1 }),
    /** The newest words Exo ended with outside the surface, whole. */
    text: str(),
  },
  key: ["session", "round"],
});

/** A row of it. */
type Row = Ended & { readonly session: SessionId; readonly answered: boolean };

/** What Exo answered in comments, by round: under `thread` the cause of each act it replied to, or began a comment for. A build before this one kept the thread it replied in there; both are ids made anew each time, so none is ever the other's. */
const Replies = surfacesPlugin.table("turn-replies", { version: 1, columns: { session: SessionId, round: int(), thread: str() }, key: ["session", "round", "thread"] });

/** The act of a cause as its dispatch row has it. */
type ActOf = (cause: CauseId) => Promise<KeptAct | undefined>;

/** What the plugin's other objects read live: the rounds whose words are not on the surface, oldest first, for the visible fallback; one still under way is here too. */
export const UNDELIVERED = { undelivered: queries(Ended, { ofSession: obj({ session: SessionId }) }) };

/** The rounds whose words are not on the surface, the oldest first. */
const wordsOf = (session: SessionId) => query(Turns).where((row) => and(eq(row.session, session), eq(row.answered, false))).orderBy((row) => row.round, "asc");

/** The rows, for the store that keeps the surface: it calls these in its own transactions. */
export function turnsOf(self: Pick<StoreSelf, "table" | "queries">) {
  const rows = self.table(Turns);
  const replies = self.table(Replies);
  const isAnswered = async (tx: Tx, session: SessionId, round: number, cause: CauseId, act: OpenAct | undefined): Promise<boolean> => {
    const has = async (thread: string) => (await tx.get(replies, { session, round, thread })) !== undefined;
    return (await has(cause)) || (act?.kind === "comment" && act.thread !== undefined && (await has(act.thread)));
  };
  /** The rows of `round`, by how many acts it had; those of later rounds too. */
  const from = async (tx: Tx, session: SessionId, round: number): Promise<Row[]> => {
    const its: Row[] = [];
    for await (const row of tx.rows(rows, query(Turns).where((one) => and(eq(one.session, session), gte(one.round, round))).orderBy((one) => one.round, "asc"))) its.push(row);
    return its;
  };
  /** Takes these acts out of the rows whose words are kept for them. */
  const settle = (tx: Tx, its: readonly Row[], done: readonly CauseId[]): void => {
    for (const row of its) {
      if (row.answered || !row.causes.some((cause) => done.includes(cause))) continue;
      const causes = row.causes.filter((cause) => !done.includes(cause));
      tx.put(rows, causes.length > 0 ? { ...row, causes } : { ...row, answered: true, text: "" });
    }
  };
  return {
    /** Exo changed the surface for `cause` in `round`, in the transaction that keeps the change. An answer only if its words came before. */
    drew: async (tx: Tx, session: SessionId, round: number, cause: CauseId): Promise<void> => { settle(tx, await from(tx, session, round), [cause]); },
    /** Exo answered these acts in a comment in `round`, in the transaction that keeps it. */
    answered: async (tx: Tx, session: SessionId, round: number, causes: readonly CauseId[]): Promise<void> => {
      for (const thread of causes) tx.put(replies, { session, round, thread });
      settle(tx, await from(tx, session, round), causes);
    },
    /**
     * Exo answered what a report brought in `round`, in the transaction that keeps it: `beside` are the acts that the report goes back to, whose own turn is
     * over. Words that another turn left for them stay. As in an act's own turn a change is an answer only to words that came before it.
     */
    landed: async (tx: Tx, session: SessionId, round: number, beside: readonly CauseId[], how: "drew" | "said"): Promise<void> => {
      const its = await from(tx, session, round);
      if (how === "said" || its.some((row) => !row.answered && row.causes.some((one) => beside.includes(one)))) for (const thread of beside) tx.put(replies, { session, round, thread });
      settle(tx, its, beside);
    },
    /** The person asked these acts again, in the transaction that keeps that: the words of before are done with. */
    letGo: async (tx: Tx, session: SessionId, causes: readonly CauseId[]): Promise<void> => { settle(tx, await from(tx, session, 0), causes); },
    /** Those of these acts that Exo has not answered in a comment in `round`. */
    unanswered: async (tx: Tx, session: SessionId, round: number, causes: readonly CauseId[], actOf: ActOf): Promise<CauseId[]> =>
      (await Promise.all(causes.map(async (cause) => ((await isAnswered(tx, session, round, cause, (await actOf(cause))?.act)) ? [] : [cause])))).flat(),
    /**
     * Exo ended `round` with words outside the surface. They are kept for the acts without an answer: a comment, or a change after
     * words it ended with before. Of those they are for the ones it did not change the surface for either and that have no words yet,
     * then for those its newest words were for, then for the ones that came since. Gives the acts they are kept for, else null: Exo has answered.
     * `unasked`, and no words kept, when only finished edits are in the round: nobody asked, so no answer is missing if Exo leaves it at that.
     */
    ended: async (tx: Tx, session: SessionId, { round, causes, text }: Ended, actOf: ActOf): Promise<OpenAct[] | "unasked" | null> => {
      const at = round + causes.length - 1;
      const before = (await from(tx, session, round)).filter((row) => row.round <= at);
      const wait = before.filter(({ answered }) => !answered);
      // Those of words that nobody asked for too: an act that comes later is told alone. Any other act of an answered row is answered.
      const waiting = new Set(before.flatMap((row) => row.causes));
      const newest = wait.at(-1)?.causes ?? [];
      const seen = (before.at(-1)?.round ?? round - 1) - round + 1;
      let isAsked = false;
      const open: { readonly cause: CauseId; readonly known: KeptAct | undefined; readonly isNew: boolean }[] = [];
      for (const [place, cause] of causes.entries()) {
        const known = await actOf(cause);
        isAsked ||= known?.act.kind !== "edit";
        if (!(await isAnswered(tx, session, round, cause, known?.act))) open.push({ cause, known, isNew: place >= seen });
      }
      if (!isAsked) {
        if (open.length === 0) return null;
        // An older build kept words of this turn too.
        settle(tx, before, causes);
        tx.put(rows, { session, round: at, answered: true, causes: [...causes], text: "" });
        return "unasked";
      }
      const its = [
        // What it changed in a turn before this one is no answer to what a report brings now.
        open.filter(({ cause, known }) => (known?.changed !== true || known.isOver === true) && !waiting.has(cause)),
        open.filter(({ cause }) => newest.includes(cause)),
        open.filter(({ isNew }) => isNew),
      ].find((some) => some.length > 0);
      if (its === undefined) return null;
      const those = its.map(({ cause }) => cause);
      settle(tx, before.filter((row) => row.round < at), those);
      tx.put(rows, { session, round: at, answered: false, causes: those, text });
      return its.flatMap(({ known }) => known?.act ?? []);
    },
    /** What `round` left `act` with: an answer in a comment, words that are not on the surface, or neither. */
    answerTo: async (tx: Tx, session: SessionId, round: number, act: OpenAct & { readonly cause: CauseId }): Promise<"reply" | "words" | undefined> => {
      if (await isAnswered(tx, session, round, act.cause, act)) return "reply";
      return (await from(tx, session, round)).some(({ answered, causes }) => !answered && causes.includes(act.cause)) ? "words" : undefined;
    },
    /** The rounds that Exo answered in words outside the surface, with their acts. */
    inWords: async (tx: Tx, session: SessionId): Promise<{ readonly round: number; readonly causes: readonly CauseId[]; readonly block?: undefined }[]> => {
      const its = [];
      for await (const { round, causes } of tx.rows(rows, wordsOf(session))) its.push({ round, causes });
      return its;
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
        ofSession: ({ session }: { session: SessionId }) => wordsOf(session),
      },
    ),
  };
}
