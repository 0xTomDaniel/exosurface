// The words of Exo's rounds that are not on the surface, for the visible fallback: kept from the first ending in words until
// Exo answers on the surface. This file alone makes the rows, in the store that keeps the surface. A round is one turn of Exo's,
// named by the first entry of its run in the transcript.
import {
  and,
  arr,
  bool,
  eq,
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
import { Ended } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** One row per round that ended in words or replied in a thread. */
const Turns = surfacesPlugin.table("turns", {
  version: 1,
  columns: {
    session: SessionId,
    round: int(),
    /** Exo changed the surface after it ended in words, or replied in a thread: that is its answer, and `text` is empty. */
    answered: bool(),
    /** The acts the round answers, in the order Exo got them. */
    causes: json(arr(str<CauseId>()), { version: 1 }),
    /** The newest words Exo ended with outside the surface, whole. */
    text: str(),
  },
  key: ["session", "round"],
});

/** What the plugin's other objects read live: the rounds whose words are not on the surface, oldest first, for the visible fallback; one still under way is here too. */
export const UNDELIVERED = { undelivered: queries(Ended, { ofSession: obj({ session: SessionId }) }) };

/** The rows, for the store that keeps the surface: it calls these in its own transactions. */
export function turnsOf(self: Pick<StoreSelf, "table" | "queries">) {
  const rows = self.table(Turns);
  return {
    /** Exo changed the surface in `round`, in the transaction that keeps the change. An answer only if its words came before. */
    drew: async (tx: Tx, session: SessionId, round: number): Promise<void> => {
      const known = await tx.get(rows, { session, round });
      if (known) tx.put(rows, { ...known, answered: true, text: "" });
    },
    /** Exo replied in a thread in `round`, in the transaction that keeps the reply: its answer, whether words came before or follow. */
    replied: async (tx: Tx, session: SessionId, round: number): Promise<void> => {
      const causes = (await tx.get(rows, { session, round }))?.causes ?? [];
      tx.put(rows, { session, round, answered: true, causes, text: "" });
    },
    /** Exo ended `round` with words outside the surface. They are kept unless it has answered since it ended so before; says whether it has. */
    ended: async (tx: Tx, session: SessionId, { round, causes, text }: Ended): Promise<boolean> => {
      if ((await tx.get(rows, { session, round }))?.answered) return true;
      tx.put(rows, { session, round, answered: false, causes, text });
      return false;
    },
    /** What is known of the answer of `round`: words that are not on the surface, or one that is there; undefined: it gave neither. */
    answer: async (tx: Tx, session: SessionId, round: number): Promise<"left" | "there" | undefined> => {
      const known = await tx.get(rows, { session, round });
      return known && (known.answered ? "there" : "left");
    },
    /** Deletes every row of a session that is removed for good. Again, or with nothing there, it changes nothing. */
    forget: (tx: Tx, session: SessionId): void => {
      tx.deleteWhere(rows, (row) => eq(row.session, session));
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
