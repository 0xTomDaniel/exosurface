// The server facet of the queue test's own plugin, which queue.test.ts puts together: a store that keeps acts.
import { constant, defineFacet } from "@earendil-works/pi-roam/v1";
import { dispatchesOf, serveDispatch } from "../dispatch.ts";
import { Ready } from "../sign-in/ready.ts";
import { Keeper } from "./keeper.ts";

export default defineFacet((host) => {
  serveDispatch(host);
  host.serve(Ready, () => ({ is: constant("yes") })); // No session is here to have a model.
  host.serve(Keeper, (_params, self) => {
    const dispatches = dispatchesOf(self, () => Promise.resolve(false));
    return {
      keep: ({ ref, thread, text, ...act }, ctx) =>
        self.tx((tx) => dispatches.keep(tx, act, () => Promise.resolve({ ref, thread, text })), ctx),
    };
  });
});
