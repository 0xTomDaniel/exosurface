// TEST ONLY: the plugin's own server code, and a caller beside it (contract.ts). It takes server.ts's place on a test
// server, so the product needs no switch for what only server code can do.
import { allow, constant, defineFacet, eq, SessionId, str } from "@earendil-works/pi-roam/v1";
import { mayLive } from "../../access.ts";
import { dispatchesOf } from "../../dispatch.ts";
import { openPagesOf } from "../../open-page.ts";
import { cursorsOf } from "../../exo-cursor.ts";
import { doingsOf } from "../../exo-doing.ts";
import { pausesOf } from "../../pause.ts";
import { surfacesPlugin } from "../../plugin.ts";
import type { ServerTx } from "../../server-host.ts";
import { servePlace } from "../../surface-place.ts";
import type { RowsSelf } from "../../surface-store.ts";
import { whenRemoved } from "../../surface-text.ts";
import { serveSurfaces, type SurfaceEdit } from "../../surfaces.ts";
import { threadsOf } from "../../threads-store.ts";
import { turnsOf } from "../../turns.ts";
import { Beside, FORGETTING } from "./contract.ts";

const Notes = surfacesPlugin.table("test-notes", { version: 1, columns: { session: SessionId, id: str() }, key: ["session", "id"] });
const rowsOf = (self: RowsSelf) => {
  const notes = self.table(Notes);
  const pages = openPagesOf(self);
  const dispatches = dispatchesOf(self);
  const pauses = pausesOf(self);
  const turns = turnsOf(self);
  const threads = threadsOf(self);
  return {
    pages,
    live: { ...pages.live, ...cursorsOf(self).live, ...doingsOf(self).live, ...pauses.live, ...dispatches.live, undelivered: turns.undelivered, ...threads.live },
    put: (tx: ServerTx, session: SessionId, id: string) => { tx.put(notes, { session, id }); },
    forget: async (tx: ServerTx, session: SessionId) => {
      for (const rows of [pages, pauses, dispatches, turns, threads]) rows.forget(tx, session);
      // Half way, as the test's process says: the document's rows and these are gone in this save, the notes are not.
      if (process.env[FORGETTING] === "stops") await stop("stop-forgetting");
      if (["throws", "threw"].includes(process.env[FORGETTING] ?? "")) {
        process.env[FORGETTING] = "threw";
        throw new Error("the caller's own removal failed");
      }
      tx.deleteWhere(notes, (row) => eq(row.session, session));
    },
  };
};
/** Says where it is, then never goes on: the test kills the server there. */
const stop = (where: string) => {
  process.stderr.write(`STOPPED ${where}\n`);
  return new Promise<never>(() => undefined);
};

const saves = new Map<string, { readonly waits: PromiseWithResolvers<null>; readonly go: PromiseWithResolvers<null> }>();
const saveOf = (note: string) => {
  const save = saves.get(note) ?? { waits: Promise.withResolvers<null>(), go: Promise.withResolvers<null>() };
  saves.set(note, save);
  return save;
};

export default defineFacet((host, self) => {
  const surfaces = serveSurfaces(host, rowsOf, (tx, { pages }, page) => (page.page === "stops" ? stop("stop-typing") : pages.stillOpen(tx, page)));
  servePlace(host, surfaces);
  whenRemoved(self, (session, ctx) => surfaces.forget(session, ctx));
  host.serve(
    Beside,
    ({ session }, principal, _admitted, self) => {
      const mayEdit = mayLive(self, session, principal, "edit");
      const mayRead = mayLive(self, session, principal, "read");
      return {
        look: async ({ how, ref = null, words = "" }, ctx) => {
          if (how === "removed") return surfaces.removed(session, () => mayRead.value, ctx);
          if (how === "context") return surfaces.context({ session, ...(ref === null ? {} : { ref }) }, () => mayRead.value, ctx);
          return how === "section" ? surfaces.section({ session, ref }, () => mayRead.value, ctx) : surfaces.search({ session, words }, () => mayRead.value, ctx);
        },
        changed: ({ blocks }, ctx) => surfaces.changed({ session, blocks }, () => mayRead.value, ctx),
        act: async ({ id, edits, note, then }, ctx) => {
          const by = principal.kind === "worker" ? { round: 7 } : { page: "a page" };
          const outcome = await surfaces.operate({ session, id, seen: 0, ...by, edits: edits as SurfaceEdit[] }, () => mayEdit.value, ctx, async (tx, rows) => {
            rows.put(tx, session, note);
            if (then === "wait") {
              saveOf(note).waits.resolve(null);
              await saveOf(note).go.promise;
            }
            if (then === "throw") throw new Error("the caller's own write failed");
            if (then === "stop-unsaved") await stop(then);
          });
          if (then === "stop-saved") await stop(then);
          return outcome;
        },
        waits: ({ note }) => saveOf(note).waits.promise,
        go: ({ note }) => {
          saveOf(note).go.resolve(null);
          return Promise.resolve(null);
        },
      };
    },
    { admit: () => constant(allow({})) },
  );
});
