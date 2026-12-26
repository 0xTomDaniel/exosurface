// Home and navigation on the server: whose Home is whose, and what an Exo surface is, both from this plugin's records.
import { type Admission, allow, constant, deny, type PersonId, type SessionId, Workspace } from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal, givesTo, ServerRuntime, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerHost } from "../server-host.ts";
import { IsSurface, MyHome, Place } from "./contract.ts";
import { canRead, openHome, placeHooks } from "./open-home.ts";
import { PlaceStore, servePlaceStore } from "./store.ts";

const LET_IN = allow({});
const NOT_A_PERSON = deny("exosurface: only a person has a Home");
const NOT_HERE: Admission<never> = deny("exosurface: not present in this session");

export function serveHome(host: ServerHost): void {
  servePlaceStore(host);
  workspaceServer(host, Place, placeHooks);
  serveMyHome(host);
  serveIsSurface(host);
}

function serveMyHome(host: ServerHost): void {
  // One open per person at a time: a second window waits for the first one's Home instead of making another.
  const opening = new Map<PersonId, Promise<SessionId | undefined>>();
  host.serve(
    MyHome,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to Home");
      const { person } = principal;
      const saved = self.liveQuery(self.get(PlaceStore, {}).places.ofPerson, { person }, { first: 1 });
      const runtime = self.registry(ServerRuntime);
      return {
        session: self.derive([saved], ([{ rows }]) => rows[0]?.home ?? null),
        open: async (_args, ctx) => {
          let home = opening.get(person);
          if (home === undefined) {
            home = runtime.value.host.root((asServer) => openHome(person, asServer), ctx).finally(() => opening.delete(person));
            opening.set(person, home);
          }
          const session = await home;
          return session !== undefined && (await canRead(session, ctx)) ? { kind: "open", session } : { kind: "unreadable" };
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
