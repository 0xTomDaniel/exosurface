// TEST ONLY: a caller that sends an act about blocks the way a finished change, a comment and a request will: what the turn
// starts with, then the act's row in a save of the surface. It takes server.ts's place on a test server.
// It serves no `SurfaceActs`: nobody hears how Exo's turns begin and end here, and they follow one another all the same.
import { allow, constant, defineFacet, forbidden, method, nullable, obj, arr, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { mayLive } from "../access.ts";
import { type Dispatch, dispatchesOf, serveDispatch } from "../dispatch.ts";
import { openPagesOf } from "../open-page.ts";
import { cursorsOf } from "../exo-cursor.ts";
import { pausesOf } from "../pause.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerTx } from "../server-host.ts";
import { servePlace } from "../surface-place.ts";
import type { RowsSelf } from "../surface-store.ts";
import { serveSurfaces } from "../surfaces.ts";
import { threadsOf } from "../threads-store.ts";
import { turnStart } from "../turn-start.ts";
import { turnsOf } from "../turns.ts";

export const Asking = surfacesPlugin.remote("test-asking", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: {},
  methods: {
    /** Answers the text the act's row keeps, or why there is none. `refs`: the blocks it is about, none for the whole surface. */
    ask: method(obj({ cause: str(), kind: str<Dispatch["kind"]>(), refs: arr(str()), text: str() }), obj({ kept: nullable(str()), say: str() })),
  },
});

const rowsOf = (self: RowsSelf) => {
  const own = { cursors: cursorsOf(self), dispatches: dispatchesOf(self), pages: openPagesOf(self), pauses: pausesOf(self), turns: turnsOf(self), threads: threadsOf(self) };
  return {
    ...own,
    live: { ...own.cursors.live, ...own.pages.live, ...own.pauses.live, ...own.dispatches.live, undelivered: own.turns.undelivered, ...own.threads.live },
    forget: (tx: ServerTx, session: SessionId) => { for (const rows of Object.values(own)) rows.forget(tx, session); },
  };
};

export default defineFacet((host) => {
  serveDispatch(host);
  const surfaces = serveSurfaces(host, rowsOf, (tx, { pages }, page) => pages.stillOpen(tx, page));
  servePlace(host, surfaces);
  host.serve(
    Asking,
    ({ session }, caller, _admitted, self) => {
      const mayRead = mayLive(self, session, caller, "read");
      const mayEdit = mayLive(self, session, caller, "edit");
      return {
        ask: async ({ cause, kind, refs, text }, ctx) => {
          if (caller.kind !== "person") throw forbidden("only a person asks");
          const { person, name } = caller;
          const start = await turnStart(surfaces, { session, refs }, () => mayRead.value, ctx);
          if (!start.ok) return { kept: null, say: start.say };
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { dispatches }) =>
            dispatches.keep(tx, { session, cause, kind, person, name }, () => Promise.resolve({ ref: refs[0] ?? null, text: start.told(text) })));
          return told.ok ? { kept: told.value.text, say: "" } : { kept: null, say: told.say };
        },
      };
    },
    { admit: () => constant(allow({})) },
  );
});
