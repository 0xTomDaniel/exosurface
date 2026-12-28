// TEST ONLY: a harness part on the setting of Exo's models, so that every session's worker holds that setting, as none of the
// plugin's own does. It takes worker.ts's place on a test server.
import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelsKind } from "../naming/contract.ts";
import { surfacesPlugin } from "../plugin.ts";

export default defineFacet((host) => {
  contribute(host, surfacesPlugin.id("holding-models"), (self) => { thingHarness(self, ModelsKind, () => ({})); });
});
