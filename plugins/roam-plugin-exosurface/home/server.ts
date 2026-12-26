// Home and navigation on the server: whose Home is whose, and what an Exo surface is, both from this plugin's records.
import { type Admission, allow, awaitWithContext, BACKGROUND_CONTEXT, constant, deny, method, nul, obj, PersonId, SessionId, union, withAbortSignal, Workspace } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerHost } from "../server-host.ts";
import { IsSurface, MyHome, Place } from "./contract.ts";
import { canRead, openHome, placeHooks } from "./open-home.ts";
import { PlaceStore, servePlaceStore } from "./store.ts";

const LET_IN = allow({});
const NOT_A_PERSON = deny("exosurface: only a person has a Home");
const NOT_HERE: Admission<never> = deny("exosurface: not present in this session");

/**
 * One person's Home on its way, shared by all their windows: it lives while any of them is open, so a window that closes
 * ends its own wait and not the making. The last one's close, a reload and the server's stop end it, as any stop halfway.
 */
const HomeOpening = surfacesPlugin.local("home-opening", {
  version: 1,
  params: { person: PersonId },
  members: { open: method(obj({}), union([SessionId, nul()])) },
});

export function serveHome(host: ServerHost): void {
  servePlaceStore(host);
  workspaceServer(host, Place, placeHooks);
  serveHomeOpening(host);
  serveMyHome(host);
  serveIsSurface(host);
}

function serveHomeOpening(host: ServerHost): void {
  host.serve(HomeOpening, ({ person }, self) => {
    const runtime = self.registry(ServerRuntime);
    const life = self.open(() => Promise.resolve(new AbortController()), (ending) => { ending.abort(); });
    // One open at a time: a second window waits for the first one's Home instead of making another.
    let home: Promise<SessionId | undefined> | undefined;
    return {
      open: async (_args, ctx) => {
        home ??= runtime.value.host
          .root((asServer) => openHome(person, asServer), withAbortSignal(life.value.signal, BACKGROUND_CONTEXT))
          .finally(() => { home = undefined; });
        return (await awaitWithContext(home, ctx)) ?? null;
      },
    };
  });
}

function serveMyHome(host: ServerHost): void {
  host.serve(
    MyHome,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to Home");
      const { person } = principal;
      const saved = self.liveQuery(self.get(PlaceStore, {}).places.ofPerson, { person }, { first: 1 });
      const opening = self.get(HomeOpening, { person });
      return {
        session: self.derive([saved], ([{ rows }]) => rows[0]?.home ?? null),
        open: async (_args, ctx) => {
          const session = await opening.open({}, ctx);
          return session !== null && (await canRead(session, ctx)) ? { kind: "open", session } : { kind: "unreadable" };
        },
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
