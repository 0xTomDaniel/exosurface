// The comments on a surface, served: live for whoever may read it, each person with what they alone have read, and the acts on
// them that start no turn of Exo's.
import { allow, deny, forbidden, reportError, sleep } from "@earendil-works/pi-roam/v1";
import { letIn, mayLive } from "./access.ts";
import type { Act } from "./editor/threads.ts";
import type { ServerCtx, ServerHost } from "./server-host.ts";
import { Elsewhere, StoreObject } from "./surface-store.ts";
import { SurfaceThreads } from "./surface-threads-contract.ts";
import type { StillOpen, Surfaces } from "./surfaces.ts";
import type { threadsOf } from "./threads-store.ts";

/** How many rows a live query is asked for: all there are. */
const ALL = { first: 1_000_000 };

/** The threads said no: nothing of the save is kept. */
class Refused extends Error {
  readonly code: string;
  constructor(code: string, say: string) {
    super(say);
    this.code = code;
  }
}

/** `surfaces` hold the comments as `threads`; `stillOpen` says which page has the surface. */
export function serveThreads<Rows extends { readonly threads: ReturnType<typeof threadsOf> }>(host: ServerHost, surfaces: Pick<Surfaces<Rows>, "save">, stillOpen: StillOpen<Rows>): void {
  host.serve(
    SurfaceThreads,
    ({ session }, caller, _admitted, self) => {
      if (caller.kind !== "person") throw forbidden("exosurface: only a person's page shows the comments");
      const { person, name } = caller;
      const may = { read: mayLive(self, session, caller, "read"), edit: mayLive(self, session, caller, "edit") };
      const { gone, threadMessages, threadsResolved, threadResolvers, threadReads, threadReaders } = self.get(StoreObject, {});
      const mine = { session, person };
      // The comments show whatever becomes of this: until it is saved, nothing counts as new to the person.
      self.onLive(async (ctx) => {
        try {
          for (;;) {
            const noted = await surfaces.save({ session }, () => may.read.value, ctx, (tx, { threads }) => threads.opened(tx, mine));
            if (noted.ok || noted.code !== "busy") return;
            await sleep(500, ctx);
          }
        } catch (error) {
          if (!ctx.abortSignal?.aborted) reportError("exosurface: who opened the comments is not saved", error, ctx);
        }
      });
      type Doing = Extract<Act, { readonly do: "resolve" | "reopen" | "read" }>;
      const save = async (needs: keyof typeof may, act: Doing, page: string | null, ctx: ServerCtx) => {
        try {
          const told = await surfaces.save({ session }, () => may[needs].value, ctx, async (tx, rows, now) => {
            const answer = await rows.threads.take(tx, session, act, now);
            if (!answer.ok) throw new Refused(answer.code, answer.say);
            if (page !== null && !answer.repeated && !(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
          });
          return told.ok ? { ok: true as const } : { ok: false as const, code: told.code, again: told.code === "busy", say: told.say };
        } catch (error) {
          if (error instanceof Refused || error instanceof Elsewhere) return { ok: false as const, code: error.code, again: false, say: error.message };
          throw error;
        }
      };
      // Who acts is the signed-in caller, and when is the server's to say.
      const author = { kind: "person", person, name } as const;
      return {
        messages: self.derive([self.liveQuery(threadMessages.of, { session }, ALL)], ([{ rows }]) => rows),
        resolved: self.derive([self.liveQuery(threadsResolved.of, { session }, ALL), self.liveQuery(threadResolvers.of, { session }, ALL)], ([{ rows }, resolvers]) => {
          const byThread = new Map(resolvers.rows.map((one) => [one.thread, one]));
          return rows.map((row) => {
            const who = byThread.get(row.thread);
            return who?.at === row.at ? { ...row, by: who.by } : row;
          });
        }),
        joined: self.derive([self.liveQuery(gone.of, { session }, ALL)], ([{ rows }]) => rows.flatMap(({ ref, into }) => (into === null ? [] : [{ ref, into }]))),
        mine: self.derive([self.liveQuery(threadReaders.of, mine, { first: 1 }), self.liveQuery(threadReads.of, mine, ALL)], ([reader, reads]) => {
          const since = reader.rows[0]?.since;
          return since === undefined ? null : { since, upTo: reads.rows };
        }),
        resolve: ({ act, page, thread }, ctx) => save("edit", { do: "resolve", id: act, at: Date.now(), author, thread }, page, ctx),
        reopen: ({ act, page, thread }, ctx) => save("edit", { do: "reopen", id: act, at: Date.now(), author, thread }, page, ctx),
        read: ({ thread, message }, ctx) => save("read", { do: "read", id: message, at: Date.now(), author, thread, message }, null, ctx),
      };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes && caller.kind === "person" ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
