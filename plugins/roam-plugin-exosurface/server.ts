// The plugin's server facet: a session's surface for one caller, and Exo's page tools' switches.
import { allow, defineFacet, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { assertMay, may } from "./access.ts";
import { SURFACE_TOOLS, Surface, SurfaceToolsKind } from "./contract.ts";
import { start } from "./dispatch.ts";
import { surfacesPlugin } from "./plugin.ts";
import { serveSurfaces } from "./surfaces.ts";
import { serveStore, shownPages, SurfaceStore } from "./store.ts";

const ToolSwitches = surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS));

export default defineFacet((host) => {
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, ToolSwitches);
  serveStore(host);
  serveSurfaces(host);
  host.serve(
    Surface,
    ({ session }, caller, _admitted, self) => {
      const store = self.get(SurfaceStore, {});
      const runtime = self.registry(ServerRuntime);
      const mayRead = may(self, session, caller, "read");
      const mayEdit = may(self, session, caller, "edit");
      return {
        shown: shownPages(self, session),
        press: async (press, ctx) => {
          // Who pressed is the signed-in caller, never anything the page says.
          if (caller.kind !== "person") throw forbidden("exosurface: only a person presses");
          await assertMay(mayEdit, ctx);
          const { person, name } = caller;
          const saved = await store.press({ session, person, name, press }, ctx);
          await start(runtime.value, saved, ctx);
          await store.accepted({ session, cause: saved.cause }, ctx);
          return null;
        },
        read: async (args, ctx) => {
          await assertMay(mayRead, ctx);
          return store.read({ session, args }, ctx);
        },
        update: async ({ turn, args }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws pages this way");
          await assertMay(mayEdit, ctx);
          return store.update({ session, args, ...(turn !== undefined && { turn }) }, ctx);
        },
        ended: async (ended, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo ends its turns");
          await assertMay(mayEdit, ctx);
          return store.ended({ session, ended }, ctx);
        },
      };
    },
    {
      // Live: the state above goes from a caller the moment they may no longer read.
      admit: ({ session }, caller, self) =>
        self.derive([may(self, session, caller, "read")], ([yes]) =>
          yes ? allow({}) : deny("exosurface: no access to this surface"),
        ),
    },
  );
});
