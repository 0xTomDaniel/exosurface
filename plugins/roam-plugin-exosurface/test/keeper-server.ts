// The server facet of the queue test's own plugin, which queue.test.ts puts together: a store that keeps acts.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { dispatchesOf, serveDispatch } from "../dispatch.ts";
import { Keeper } from "./keeper.ts";

export default defineFacet((host) => {
  serveDispatch(host);
  host.serve(Keeper, (_params, self) => {
    const dispatches = dispatchesOf(self, () => Promise.resolve(false));
    return {
      keep: ({ ref, thread, text, ...act }, ctx) =>
        self.tx((tx) => dispatches.keep(tx, act, () => Promise.resolve({ ref, thread, text })), ctx),
    };
  });
});
