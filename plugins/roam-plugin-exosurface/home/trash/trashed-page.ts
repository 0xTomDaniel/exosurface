// What a page is told whose surface went to Trash while it was open, or that comes back to it there.
import { allow, constant, deny, forbidden, sleep, until } from "@earendil-works/pi-roam/v1";
import type { openPagesOf } from "../../open-page.ts";
import type { ServerHost } from "../../server-host.ts";
import type { Surfaces } from "../../surfaces.ts";
import { TrashedPage } from "./contract.ts";
import { TrashStore } from "./store.ts";

/** How soon what could not be told is asked again. */
const AGAIN_MS = 500;

/** `surfaces` hold the claims as `pages`. */
export function serveTrashedPage(host: ServerHost, surfaces: Pick<Surfaces<{ readonly pages: ReturnType<typeof openPagesOf> }>, "save">): void {
  host.serve(
    TrashedPage,
    ({ session, browser, page }, caller, _admitted, self) => {
      if (caller.kind !== "person") throw forbidden("exosurface: only a person's page is told of Trash");
      const { person } = caller;
      const rows = self.liveQuery(self.get(TrashStore, {}).deletions.of, { session }, { first: 1 });
      /** The deletion, when it is theirs to know of. */
      const record = self.derive([rows], ([{ rows: [row] }]) => (row !== undefined && (row.person === person || row.readers?.includes(person) === true) ? row : null));
      /** The claim made for one deletion, and the pages before it. */
      const told = self.writable<{ readonly deletion: string; readonly lost: string[] } | null>(null);
      self.onLive(async (ctx) => {
        for (;;) {
          const now = await until(record, (row) => row?.step === "inForce" && row.deletion !== told.value?.deletion, ctx);
          if (now === null) continue;
          try {
            // It writes nothing on the surface: nobody's right to that is asked for.
            const claimed = await surfaces.save({ session }, () => "yes", ctx, (tx, { pages }) => pages.claim(tx, { session, person, page, browser }));
            if (claimed.ok) {
              told.set({ deletion: now.deletion, lost: claimed.value });
              continue;
            }
          } catch {
            ctx.abortSignal?.throwIfAborted();
          }
          await sleep(AGAIN_MS, ctx);
        }
      });
      return {
        is: self.derive([record, told], ([row, answer]) => {
          if (row === null || row.step === "ending" || row.held !== "") return "no" as const;
          if (row.step !== "inForce" || answer?.deletion !== row.deletion) return "asking" as const;
          return { until: row.until, lost: answer.lost };
        }),
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("exosurface: only a person's page is told of Trash")) },
  );
}
