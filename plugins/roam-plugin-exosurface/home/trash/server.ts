// Trash on the server, for the signed-in person. What it keeps and does: `store.ts`.
import { allow, awaitWithContext, BACKGROUND_CONTEXT, constant, deny, type SessionId, until, withAbortSignal, withCancel } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { Trash, TrashedWork } from "./contract.ts";
import { type Answers, followRestorable } from "./restorable.ts";
import { serveTrashStore, TrashStore } from "./store.ts";

/** The most deletions of the Pi that are looked through for one person's Trash; beside them as many of the person's own. */
const LISTED = 1000;
/** How long the answer to Delete waits for its row in the list. */
const SHOWN_MS = 2_000;
const LET_IN = allow({});
const NOT_A_PERSON = deny("exosurface: only a person has a Trash");

export function serveTrash(host: ServerHost): void {
  serveTrashStore(host);
  serveTrashedWork(host);
  host.serve(
    Trash,
    (_params, principal, _admitted, self) => {
      if (principal.kind !== "person") throw new Error("exosurface: only a person is admitted to Trash");
      const { person } = principal;
      const store = self.get(TrashStore, {});
      const runtime = self.registry(ServerRuntime);
      const mine = self.liveQuery(store.deletions.ofPerson, { person }, { first: LISTED });
      const everyone = self.liveQuery(store.deletions.all, {}, { first: LISTED });
      const deletions = self.derive([mine, everyone], ([own, all]) =>
        [...own.rows, ...all.rows.filter((row) => row.person !== person)].filter(({ step }) => step === "inForce" || step === "ending").sort((a, b) => a.until - b.until));
      const answers = self.writable<Answers>(new Map());
      // First of all, so that no list is shown before Pi Roam said what is on it, or was silent.
      self.open(async (opening) => {
        const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
        try {
          await awaitWithContext(followRestorable({ host: runtime.value.host, person }, [mine, everyone], context, (now) => { answers.set(now); }), opening);
        } catch (error) {
          cancel();
          throw error;
        }
        return cancel;
      }, (cancel) => { cancel(); });
      const surfaces = self.derive([deletions, answers], ([rows, said]) =>
        rows.flatMap(({ session, deletion, name, until, step, held, stamp, place, person: by }) => {
          const answer = said.get(place) ?? "silent";
          const late = step === "ending" || held !== "";
          // While Pi Roam is silent, nobody is offered Restore; that their own is late, a person is told all the same.
          return (answer === "silent" ? late && by === person : answer.get(session) === stamp) ? [{ session, deletion, name, until, late }] : [];
        }));
      return {
        surfaces,
        silent: self.derive([deletions, answers], ([rows, said]) => rows.some(({ place }) => said.get(place) === "silent")),
        delete: async ({ session }, ctx) => {
          const deleted = await store.delete({ person, session }, ctx);
          // Pi Roam tells a list of an archive just after it: the page has the row as it has the answer.
          await until(surfaces, (rows) => rows.some(({ deletion }) => deletion === deleted.deletion), withAbortSignal(AbortSignal.timeout(SHOWN_MS), ctx)).catch(() => { ctx.abortSignal?.throwIfAborted(); });
          return deleted;
        },
        restore: ({ session, deletion }, ctx) => store.restore({ person, session, deletion }, ctx),
        refresh: (_args, ctx) => store.look({ person, sessions: surfaces.value.map(({ session }) => session) }, ctx),
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "person" ? LET_IN : NOT_A_PERSON) },
  );
}

/** What a restored surface's worker has to stop, for that worker alone. */
function serveTrashedWork(host: ServerHost): void {
  host.serve(
    TrashedWork,
    ({ session }, _principal, _admitted, self) => {
      const store = self.get(TrashStore, {});
      return { due: (_args, ctx) => store.due({ session }, ctx), stopped: ({ deletion }, ctx) => store.stopped({ session, deletion }, ctx) };
    },
    { admit: ({ session }, principal) => constant(principal.kind === "worker" && principal.session === session ? LET_IN : deny("exosurface: only the session's own worker asks this")) },
  );
}

/** Keeps nothing of a surface deleted for good. It may run more than once. */
export async function forgetTrash(session: SessionId, ctx: ServerCtx): Promise<void> {
  await (await ctx.get(TrashStore, {})).forget({ session }, ctx);
}
