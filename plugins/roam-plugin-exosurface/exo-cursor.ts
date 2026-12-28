// Where Exo last worked on a surface, for the cursor the page draws there. Kept with what Exo does anyway; a read's is kept after its
// answer, in a save nobody waits for.
import { BACKGROUND_CONTEXT, EpochMs, epochNow, eq, obj, queries, query, reportError, SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerTx } from "./server-host.ts";
import type { RowsSelf } from "./surface-store.ts";

const place = { ref: str(), doing: str<"reading" | "writing">(), at: EpochMs };
/** One row per surface Exo ever worked on. */
const Cursors = surfacesPlugin.table("exo-cursors", { version: 1, columns: { session: SessionId, ...place }, key: ["session"] });
const Place = obj(place);
export type ExoPlace = Static<typeof Place>;

/** What the plugin's other objects read live; no row: Exo never worked there. */
export const CURSORS = { exoCursors: queries(Place, { of: obj({ session: SessionId }) }) };

/** The row, for the store that keeps the surface. */
export function cursorsOf(self: RowsSelf) {
  const rows = self.table(Cursors);
  /** Exo is at `ref`. Without one it stays where it was. */
  const put = (tx: ServerTx, session: SessionId, ref: string | null | undefined, doing: ExoPlace["doing"], at = epochNow()): void => {
    if (ref != null) tx.put(rows, { session, ref, doing, at });
  };
  return {
    live: {
      exoCursors: self.queries(
        rows,
        { map: ({ ref, doing, at }) => ({ ref, doing, at }), reads: ["ref", "doing", "at"] },
        { of: ({ session }: { session: SessionId }) => query(Cursors).where((row) => eq(row.session, session)) },
      ),
    },
    put,
    /** Exo has read `ref`, in a save of its own, which outlives the call that read. What Exo did since holds. */
    read: (session: SessionId, ref: string): void => {
      const at = epochNow();
      self.tx(async (tx) => {
        const was = await tx.get(rows, { session });
        if (was === undefined || was.at <= at) put(tx, session, ref, "reading", at);
      }, BACKGROUND_CONTEXT).catch((error: unknown) => { reportError("exosurface: where Exo reads is not saved", error, BACKGROUND_CONTEXT); });
    },
    /** Takes away what is kept for a session that is removed for good. */
    forget: (tx: ServerTx, session: SessionId): void => {
      tx.delete(rows, { session });
    },
  };
}
