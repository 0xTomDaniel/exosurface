// The plugin's server facet: a session's surface for one caller, and Exo's page tools' switches.
import { allow, defineFacet, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { type Access, isYes, letIn, mayLive } from "./access.ts";
import { serveActs } from "./acts.ts";
import { SURFACE_TOOLS, Surface, SurfaceToolsKind } from "./contract.ts";
import { serveDispatch } from "./dispatch.ts";
import { messages } from "./messages.ts";
import { surfacesPlugin } from "./plugin.ts";
import { serveStore, shownPages, SurfaceStore } from "./store.ts";

const ToolSwitches = surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS));

/** Refuses unless `access` is a yes, for the old page's calls. */
function assertMay(access: Access): void {
  if (!isYes(access)) throw forbidden("exosurface: no access to this surface", { message: messages.message("noAccess") });
}

export default defineFacet((host) => {
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, ToolSwitches);
  serveStore(host);
  serveDispatch(host);
  serveActs(host);
  host.serve(
    Surface,
    ({ session }, caller, _admitted, self) => {
      const store = self.get(SurfaceStore, {});
      const mayRead = mayLive(self, session, caller, "read");
      const mayEdit = mayLive(self, session, caller, "edit");
      return {
        shown: shownPages(self, session),
        press: async (press, ctx) => {
          // Who pressed is the signed-in caller, never anything the page says.
          if (caller.kind !== "person") throw forbidden("exosurface: only a person presses");
          assertMay(mayEdit.value);
          const { person, name } = caller;
          await store.press({ session, person, name, press }, ctx); // Kept is sent (dispatch.ts).
          return null;
        },
        read: async (args, ctx) => {
          assertMay(mayRead.value);
          return store.read({ session, args }, ctx);
        },
        update: async (args, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws pages this way");
          assertMay(mayEdit.value);
          return store.update({ session, args }, ctx);
        },
      };
    },
    {
      // Live: the state above goes from a caller the moment they may no longer read.
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) =>
          yes ? allow({}) : deny("exosurface: no access to this surface"),
        ),
    },
  );
});
