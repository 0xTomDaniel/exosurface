import { defineFacet, int } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { ScreenKind } from "./contract.ts";
import { surfacesPlugin } from "./plugin.ts";

const Count = surfacesPlugin.thingValue(ScreenKind, "count", { version: 1, schema: int(), empty: 0 });

export default defineFacet((host) => {
  thingServer(host, ScreenKind, {
    values: [Count],
    implement: ({ thing, self }) => ({ count: () => Count.at(self, thing).value }),
  });
});
