// TEST ONLY: the comments' rows on the plugin's own store, with a caller that posts as the page turns will (contract.ts). It
// takes server.ts's place on a test server.
import { allow, constant, defineFacet, SessionId, str } from "@earendil-works/pi-roam/v1";
import { mayLive } from "../../access.ts";
import { SurfaceActs } from "../../contract.ts";
import { openPagesOf } from "../../open-page.ts";
import { pausesOf } from "../../pause.ts";
import { surfacesPlugin } from "../../plugin.ts";
import { servePlace } from "../../surface-place.ts";
import { serveThreads } from "../../surface-threads.ts";
import { Elsewhere, type RowsSelf, StoreObject } from "../../surface-store.ts";
import { serveSurfaces, type StillOpen } from "../../surfaces.ts";
import { threadsOf } from "../../threads-store.ts";
import { turnsOf } from "../../turns.ts";
import { Commenting } from "./contract.ts";

const Notes = surfacesPlugin.table("test-notes", { version: 1, columns: { session: SessionId, id: str() }, key: ["session", "id"] });
const rowsOf = (self: RowsSelf) => {
  const notes = self.table(Notes);
  const pages = openPagesOf(self);
  const threads = threadsOf(self);
  return { notes, pages, threads, live: { ...pages.live, ...pausesOf(self).live, undelivered: turnsOf(self).undelivered, ...threads.live } };
};
const stillOpen: StillOpen<ReturnType<typeof rowsOf>> = (tx, { pages }, page) => pages.stillOpen(tx, page);

/** The threads said no: the save keeps nothing, the caller's own rows included. */
class Refused extends Error {
  readonly answer: object;
  constructor(answer: object) {
    super("the threads refused");
    this.answer = answer;
  }
}

export default defineFacet((host) => {
  const surfaces = serveSurfaces(host, rowsOf, stillOpen);
  servePlace(host, surfaces);
  serveThreads(host, surfaces, stillOpen);
  // The product's page opens with these there. Nobody here presses a button or is Exo at work.
  const nobody = () => Promise.reject(new Error("not in this test"));
  host.serve(SurfaceActs, () => ({ press: nobody, read: nobody, insert: nobody, change: nobody, ended: nobody }), { admit: () => constant(allow({})) });
  host.serve(
    Commenting,
    ({ session }, caller, _admitted, self) => {
      const mayEdit = mayLive(self, session, caller, "edit");
      const mayRead = mayLive(self, session, caller, "read");
      const store = self.get(StoreObject, {});
      return {
        messages: self.derive([self.liveQuery(store.threadMessages.of, { session }, { first: 100 })], ([{ rows }]) => rows),
        comment: async ({ cause, page, on, message, text, breaks }, ctx) => {
          if (caller.kind === "server") throw new Error("the server posts no comment");
          const author = caller.kind === "person" ? { kind: "person" as const, person: caller.person, name: caller.name } : { kind: "exo" as const, session };
          const act = { id: cause, at: Date.now(), author, message, text };
          try {
            return await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, rows, now) => {
              const answer = await rows.threads.take(tx, session, "block" in on ? { ...act, ...on, do: "add" } : { ...act, ...on, do: "reply" }, now);
              if (!answer.ok) throw new Refused(answer);
              if (!answer.repeated && caller.kind === "person" && !(await stillOpen(tx, rows, { session, person: caller.person, page: page ?? "" }))) throw new Elsewhere();
              tx.put(rows.notes, { session, id: cause });
              if (breaks === true) throw new Error("the caller's own write failed");
              return { repeated: answer.repeated };
            });
          } catch (error) {
            if (error instanceof Refused) return error.answer;
            throw error;
          }
        },
        about: async ({ thread }, ctx) => {
          const told = await surfaces.save({ session }, () => mayRead.value, ctx, (tx, { threads }) => threads.about(tx, session, thread));
          return told.ok ? told.value : null;
        },
        forget: async (_args, ctx) => {
          await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { threads }) => { threads.forget(tx, session); });
          return null;
        },
      };
    },
    { admit: () => constant(allow({})) },
  );
});
