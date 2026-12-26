// Whether each turn of Exo's answered on the surface, and the text of a turn that did not, for the visible fallback. This file
// alone makes the rows, whatever store the pages are in. A turn is named by the first entry of its run in the transcript.
import {
  and,
  arr,
  bool,
  eq,
  int,
  json,
  query,
  SessionId,
  type StoreSelf,
  str,
  type Tx,
} from "@earendil-works/pi-roam/v1";
import type { Ended } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

const Turns = surfacesPlugin.table("turns", {
  version: 1,
  columns: {
    session: SessionId,
    turn: int(),
    /** Exo changed the surface in this turn: that is its answer, and `text` is empty. */
    onSurface: bool(),
    /** The acts the turn answers, in the order Exo got them. */
    causes: json(arr(str<CauseId>()), { version: 1 }),
    /** The newest answer Exo wrote outside the surface, whole. */
    text: str(),
  },
  key: ["session", "turn"],
});

/** The rows, for the store that keeps the pages: it calls these in its own transactions. */
export function turnsOf(self: Pick<StoreSelf, "table" | "queries">) {
  const rows = self.table(Turns);
  return {
    /** Exo changed the surface in `turn`, in the transaction that keeps the change: nothing of the turn is undelivered now. */
    drew: (tx: Tx, session: SessionId, turn: number): void => {
      tx.put(rows, { session, turn, onSurface: true, causes: [], text: "" });
    },
    /** Exo ended `turn` with words outside the surface. They are kept unless it answered on the surface; says whether it did. */
    ended: async (tx: Tx, session: SessionId, { turn, causes, text }: Ended): Promise<boolean> => {
      if ((await tx.get(rows, { session, turn }))?.onSurface) return true;
      tx.put(rows, { session, turn, onSurface: false, causes, text });
      return false;
    },
    undelivered: self.queries(
      rows,
      { map: ({ turn, causes, text }) => ({ turn, causes, text }), reads: ["turn", "causes", "text"] },
      {
        ofSession: ({ session }: { session: SessionId }) =>
          query(Turns).where((row) => and(eq(row.session, session), eq(row.onSurface, false))).orderBy((row) => row.turn, "asc"),
      },
    ),
  };
}
