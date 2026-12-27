// Exo's pause on a surface: one for everybody on it, since one Exo works there. While it stands no finished change starts a
// turn, and nothing is kept for later. Edits go on being saved, and what someone asks Exo directly is still answered.
import { bool, eq, obj, queries, query, SessionId } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { RowsSelf } from "./surface-store.ts";

/** One row per surface that was ever paused. */
const Pauses = surfacesPlugin.table("pauses", { version: 1, columns: { session: SessionId, paused: bool() }, key: ["session"] });

/** What the plugin's other objects read live; no row: never paused. */
export const PAUSES = { pauses: queries(obj({ paused: bool() }), { of: obj({ session: SessionId }) }) };

/** The row, for the store that keeps the surface. */
export function pausesOf(self: RowsSelf) {
  const rows = self.table(Pauses);
  return {
    live: {
      pauses: self.queries(
        rows,
        { map: ({ paused }) => ({ paused }), reads: ["paused"] },
        { of: ({ session }: { session: SessionId }) => query(Pauses).where((row) => eq(row.session, session)) },
      ),
    },
    /** Whether Exo is paused there, in that very save. */
    standing: async (tx: ServerTx, session: SessionId): Promise<boolean> => (await tx.get(rows, { session }))?.paused === true,
    set: (tx: ServerTx, session: SessionId, paused: boolean): void => {
      tx.put(rows, { session, paused });
    },
    /** Takes away what is kept for a session that is removed for good. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.delete(rows, { session });
    },
  };
}
