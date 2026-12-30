// Trash on the server, for the signed-in person. What it keeps and does: `store.ts`.
import { allow, constant, deny, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { Trash } from "./contract.ts";
import { serveTrashStore, TrashStore } from "./store.ts";

/** The most deletions one person's Trash lists. */
const LISTED = 1000;
const LET_IN = allow({});
const NOT_A_PERSON = deny("exosurface: only a person has a Trash");

export function serveTrash(host: ServerHost): void {
  serveTrashStore(host);
  host.serve(
    Trash,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to Trash");
      const { person } = principal;
      const store = self.get(TrashStore, {});
      const mine = self.liveQuery(store.deletions.ofPerson, { person }, { first: LISTED });
      return {
        surfaces: self.derive([mine], ([{ rows }]) =>
          rows
            .filter(({ step }) => step === "inForce" || step === "ending")
            .sort((a, b) => a.until - b.until)
            .map(({ session, deletion, name, until, step, held }) => ({ session, deletion, name, until, late: step === "ending" || held !== "" })),
        ),
        delete: ({ session }, ctx) => store.delete({ person, session }, ctx),
        restore: ({ session, deletion }, ctx) => store.restore({ person, session, deletion }, ctx),
        refresh: (_args, ctx) => store.look({ person }, ctx),
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "person" ? LET_IN : NOT_A_PERSON) },
  );
}

/** Keeps nothing of a surface deleted for good. It may run more than once. */
export async function forgetTrash(session: SessionId, ctx: ServerCtx): Promise<void> {
  await (await ctx.get(TrashStore, {})).forget({ session }, ctx);
}
