// A page's place on a surface, served: opening it claims the surface (open-page.ts) and tells live when a newer page has it.
import { allow, deny, forbidden, sleep } from "@earendil-works/pi-roam/v1";
import { letIn, mayLive } from "./access.ts";
import { SurfacePlace } from "./contract.ts";
import type { dispatchesOf } from "./dispatch.ts";
import type { openPagesOf } from "./open-page.ts";
import type { ServerHost } from "./server-host.ts";
import { StoreObject } from "./surface-store.ts";
import type { Surfaces } from "./surfaces.ts";

/** `surfaces` hold the claims as `pages`, and the acts, where there are any, as `dispatches`: opening the surface has Exo go on with what it left. */
export function servePlace(host: ServerHost, surfaces: Pick<Surfaces<{ readonly pages: ReturnType<typeof openPagesOf>; readonly dispatches?: Pick<ReturnType<typeof dispatchesOf>, "goOn"> }>, "save">): void {
  host.serve(
    SurfacePlace,
    ({ session, browser, page }, caller, _admitted, self) => {
      if (caller.kind !== "person") throw forbidden("exosurface: only a person's page has a place");
      const mine = { session, person: caller.person, page };
      // Whoever may read may open the surface, and so take it from their own tab before.
      const mayRead = mayLive(self, session, caller, "read");
      const lost = self.writable<string[] | null>(null);
      self.onLive(async (ctx) => {
        for (;;) {
          const claimed = await surfaces.save({ session }, () => mayRead.value, ctx, async (tx, { pages, dispatches }) => {
            await dispatches?.goOn(tx, session);
            return pages.claim(tx, { ...mine, browser });
          });
          if (claimed.ok) {
            lost.set(claimed.value);
            return;
          }
          await sleep(500, ctx); // Pi Roam does not say now who may read: the tab before keeps the surface meanwhile.
        }
      });
      const rows = self.liveQuery(self.get(StoreObject, {}).openPages.of, mine, { first: 1 });
      return { open: self.derive([rows], ([now]) => now.rows[0]?.open ?? null), lost: self.derive([lost], ([now]) => now) };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes && caller.kind === "person" ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
