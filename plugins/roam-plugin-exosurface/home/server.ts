// Home and navigation on the server: whose Home is whose, and what an Exo surface is, both from this plugin's records.
import { type Admission, allow, awaitWithContext, BACKGROUND_CONTEXT, constant, deny, type SessionId, withAbortSignal, Workspace } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { IsSurface, MyHome, MySurfaces, Place } from "./contract.ts";
import { followListed, type Listed, type ReadAsPerson } from "./my-surfaces.ts";
import { canRead, openHome, placeHooks } from "./open-home.ts";
import { type AsPerson, makeSurface, settleAct } from "./new-surface.ts";
import { serveHomesStay } from "./stays/server.ts";
import { PlaceStore, servePlaceStore } from "./store.ts";
import { serveTrash } from "./trash/server.ts";

const LET_IN = allow({});
const NOT_A_PERSON = deny("exosurface: only a person has a Home");
const NOT_HERE: Admission<never> = deny("exosurface: not present in this session");

export function serveHome(host: ServerHost): void {
  servePlaceStore(host);
  workspaceServer(host, Place, placeHooks);
  serveHomesStay(host);
  serveTrash(host);
  serveMyHome(host);
  serveMySurfaces(host);
  serveIsSurface(host);
}

/**
 * Pi Roam keeps one of these per person, for all their windows: it lives while any of them is open, so a window that
 * closes ends its own wait and not the making. The last one's close, a reload and the server's stop end the making.
 */
function serveMyHome(host: ServerHost): void {
  host.serve(
    MyHome,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to Home");
      const { person } = principal;
      const saved = self.liveQuery(self.get(PlaceStore, {}).places.ofPerson, { person }, { first: 1 });
      const runtime = self.registry(ServerRuntime);
      const making = self.open(
        () => Promise.resolve({ ending: new AbortController(), ended: Promise.resolve() }),
        // `host.root` gives up at once, what runs in it only at its next step: the person's next Home object waits for that.
        async ({ ending, ended }) => {
          ending.abort();
          await ended;
        },
      );
      /** Runs `work` as the server once every making before it has ended: one at a time for a person. */
      const inTurn = async <T>(work: (asServer: ServerCtx) => Promise<T>): Promise<T> => {
        const before = making.value.ended;
        const done = Promise.withResolvers<undefined>();
        making.value.ended = done.promise;
        await before;
        let working: Promise<unknown> = Promise.resolve();
        try {
          return await runtime.value.host.root((asServer) => {
            const made = work(asServer);
            working = made;
            return made;
          }, withAbortSignal(making.value.ending.signal, BACKGROUND_CONTEXT));
        } finally {
          void working.then(() => { done.resolve(undefined); }, () => { done.resolve(undefined); });
        }
      };
      // Not ended with the last window: a session being made is made, and only then does the person's next object begin.
      const asPerson: AsPerson = (work) => runtime.value.host.root(work, BACKGROUND_CONTEXT, { principal });
      const store = self.get(PlaceStore, {});
      const act = self.liveQuery(store.acts.ofPerson, { person }, { first: 1 });
      // A making that stopped with its session made: known before the person opens that session from the sidebar.
      self.onLive(async () => { await inTurn((asServer) => settleAct(person, asServer)); });
      // A second window waits for the first one's Home instead of making another.
      let home: Promise<SessionId | undefined> | undefined;
      return {
        session: self.derive([saved], ([{ rows }]) => rows[0]?.home ?? null),
        place: self.derive([saved], ([{ rows }]) => (rows[0]?.made === true ? rows[0].place : null)),
        unopened: self.derive([act], ([{ rows }]) => (rows[0]?.opened === false ? (rows[0].session ?? null) : null)),
        open: async (_args, ctx) => {
          home ??= inTurn((asServer) => openHome(person, asServer)).finally(() => { home = undefined; });
          const session = await awaitWithContext(home, ctx);
          return session !== undefined && (await canRead(session, ctx)) ? { kind: "open", session } : { kind: "unreadable" };
        },
        newSurface: async ({ act: id, model }, ctx) =>
          ({ session: (await awaitWithContext(inTurn((asServer) => makeSurface({ person, act: id, model }, asPerson, asServer)), ctx)) ?? null }),
        opened: ({ session }, ctx) => store.openedAct({ person, session }, ctx),
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "person" ? LET_IN : NOT_A_PERSON) },
  );
}

/** Takes a session deleted for good out of the record of who made it. It may run more than once. */
export async function forgetMade(session: SessionId, ctx: ServerCtx): Promise<void> {
  await (await ctx.get(PlaceStore, {})).forget({ session }, ctx);
}

function serveMySurfaces(host: ServerHost): void {
  host.serve(
    MySurfaces,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to their surfaces");
      const { person } = principal;
      const runtime = self.registry(ServerRuntime);
      const saved = self.liveQuery(self.get(PlaceStore, {}).places.ofPerson, { person }, { first: 1 });
      const listed = self.writable<readonly Listed[] | undefined>(undefined);
      const failed = self.writable(false);
      const refreshes = self.writable(0);
      self.onLive(async (ctx) => {
        const asPerson: ReadAsPerson = (read) => runtime.value.host.root(read, ctx, { principal });
        try {
          await asPerson((theirs) =>
            followListed(person, refreshes, asPerson, theirs, (now) => {
              listed.set(now);
              failed.set(false);
            }),
          );
        } catch (error) {
          failed.set(true);
          throw error; // Chord reports it and starts this again
        }
      });
      return {
        failed: self.derive([failed], ([now]) => now),
        refresh: () => {
          refreshes.set(refreshes.value + 1);
          return Promise.resolve(null);
        },
        surfaces: self.derive([listed, saved], ([now, { rows: [own] }]) =>
          // Nothing of the person's own place until its Home is recorded: what stands there may be that Home.
          now?.filter(({ session, place }) => place !== own?.place || (own.home !== undefined && session !== own.home)).map(({ session, name, working, mayDelete }) => ({ session, name, working, mayDelete })) ?? null,
        ),
        homeWorking: self.derive([listed, saved], ([now, { rows: [own] }]) => now?.some(({ session, working }) => working && session === own?.home) ?? false),
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "person" ? LET_IN : NOT_A_PERSON) },
  );
}

function serveIsSurface(host: ServerHost): void {
  host.serve(
    IsSurface,
    ({ session, parent }, _principal, _admitted, self) => {
      const { info } = self.get(Workspace, { workspace: session });
      const places = self.liveQuery(self.get(PlaceStore, {}).places.at, { place: parent }, { first: 1 });
      return {
        is: self.derive([info, places], ([now, { rows: [place] }]) => {
          if (now.kind !== SessionWorkspace.name || now.parent !== parent || place === undefined) return "other";
          return place.home === session ? "home" : "surface";
        }),
      };
    },
    {
      admit: ({ session }, principal, self) =>
        self.derive([givesTo(self, session, callerOfPrincipal(principal))], ([given]) => (Object.hasOwn(given, session) ? LET_IN : NOT_HERE)),
    },
  );
}
