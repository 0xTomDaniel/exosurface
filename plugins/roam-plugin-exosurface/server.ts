// The plugin's server facet: each person's Home, what is done on a session's surface, the acts' way to Exo, and Exo's surface tools' switches.
import { defineFacet, type Static } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveActs } from "./acts.ts";
import { SURFACE_TOOLS, SurfaceToolsKind } from "./contract.ts";
import { serveDispatch } from "./dispatch.ts";
import { serveEarlierChat } from "./earlier-chat/server.ts";
import { forgetMade, serveHome } from "./home/server.ts";
import { forgetTrash } from "./home/trash/server.ts";
import { forgetName, serveNaming } from "./naming/server.ts";
import { surfacesPlugin } from "./plugin.ts";
import { serveReport } from "./report.ts";
import { serveExoSettings } from "./settings/server.ts";
import { serveFirstModel } from "./sign-in/server.ts";
import { whenRemoved } from "./surface-text.ts";
import { forgetLines, serveWayBack } from "./way-back/server.ts";

const Switches = switchesValue(SURFACE_TOOLS);
/** The tools that are off. Version 2 knows `write`, version 3 `mark` and `comment`: each is on where an older version saved the list. */
const ToolSwitches = surfacesPlugin.thingValue(SurfaceToolsKind, "switches", { ...Switches, version: 3, migrate: (old) => old as Static<typeof Switches.schema> });

export default defineFacet((host, self) => {
  serveHome(host);
  serveToolSwitches(host, SurfaceToolsKind, SURFACE_TOOLS, ToolSwitches);
  serveDispatch(host);
  serveNaming(host);
  serveWayBack(host);
  serveFirstModel(host);
  serveExoSettings(host);
  serveReport(host);
  serveEarlierChat(host);
  const { forget } = serveActs(host);
  whenRemoved(self, async (session, ctx) => {
    await forget(session, ctx);
    await forgetMade(session, ctx);
    await forgetName(session, ctx);
    await forgetLines(session, ctx);
    await forgetTrash(session, ctx);
  });
});
