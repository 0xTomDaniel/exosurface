// The plugin's server facet: what is done on a session's surface, the acts' way to Exo, and Exo's surface tools' switches.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveActs } from "./acts.ts";
import { SURFACE_TOOLS, SurfaceToolsKind } from "./contract.ts";
import { serveDispatch } from "./dispatch.ts";
import { surfacesPlugin } from "./plugin.ts";
import { serveReport } from "./report.ts";
import { StoreObject } from "./surface-store.ts";
import { whenRemoved } from "./surface-text.ts";

const ToolSwitches = surfacesPlugin.thingValue(SurfaceToolsKind, "switches", switchesValue(SURFACE_TOOLS));

export default defineFacet((host, self) => {
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, ToolSwitches);
  serveDispatch(host);
  serveActs(host);
  serveReport(host);
  whenRemoved(self, async (session, ctx) => {
    await (await ctx.get(StoreObject, {})).forget({ session }, ctx);
  });
});
