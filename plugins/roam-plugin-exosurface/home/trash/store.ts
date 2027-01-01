// Every deletion that is in force, and what is done about each. Server code of this plugin only: it checks no caller.
//
// A deletion is Pi Roam's archive of the surface and one record here. Its steps, each saved before the next, so that one that
// stopped anywhere ends whole:
//   begun      saved before Pi Roam archives, as the person. Stopped here: a surface that is live was never deleted; one
//              archived right after is this deletion's; any other archive is not ours, and is left alone.
//   inForce    with the archive's stamp, and the time its week is over. Only this one is ever ended by time.
//   restoring  saved before Pi Roam restores, as whoever pressed it. From then on the week's end does nothing.
//   ending     saved in one save with the start of the job that deletes for good. From then on Restore is refused.
// The record goes when the surface is gone, restored by whomever, or archived anew by somebody else.
//
// "Now" is always `epochNow`, the clock of Pi Roam's own stamp.
// What Exo was at stays stopped after Restore (#777). Its acts end as the surface goes to Trash (`StoppedActs`). Pi Roam's own
// turn and queue can only be stopped once a worker runs again, so a row in `Stops`, saved with the week's begin, has that worker
// do so first (`worker.ts`). It is a table of its own, as it outlives the record: that goes with the restore, by whomever.
// Pi Roam starts no worker as it restores, and shows Exo at work for as long as none says otherwise. So each such row is followed
// from here until its surface is live, whoever restored it, and a worker is started then (`stopOnceLive`).
import { arr, awaitWithContext, BACKGROUND_CONTEXT, bool, type Context, EpochMs, evolveTable, epochNow, epochPlus, eq, forbidden, invalid, json, lit, method, NO_TIME, nul, nullable, obj, opt, PersonId, PI_WORKSPACE, queries, query, reportError, SessionId, sleep, type Static, str, type Tx, union, until as untilIs, uuidv7, withCancel, withTicks, Workspace, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, ServerRuntime, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { surfacesPlugin } from "../../plugin.ts";
import type { ServerCtx, ServerHost } from "../../server-host.ts";
import { PlaceStore } from "../store.ts";
import { archivedRow, assertNoHome, assertSession, mayRestore, rootOf, type Standing, standing, unlessRefused } from "./ask.ts";
import { ExoConversation } from "../../contract.ts";
import { TRASH_MS } from "./contract.ts";
import { messages } from "./messages.ts";
import { StoppedActs } from "./stopped-acts.ts";

/** The longest between two looks: a machine that slept, or whose clock was set, is noticed by then. */
const LOOK_MS = 60 * 60 * 1000;
/** How soon what could not be told is asked again: twice as long each time, up to `LOOK_MS`. */
const AGAIN_MS = 1000;
/** An archive this long after `began` or later is not the one a stopped Delete asked for. */
const ARCHIVE_MS = 10_000;

/** The longest a worker that is ending is waited for, and how often it is looked at. */
const WORKER_MS = 10_000;
const READ_MS = 50;

type Step = "begun" | "inForce" | "restoring" | "ending";
const COLUMNS = {
  session: SessionId,
  /** This deletion's own id. */
  deletion: str(),
  person: PersonId,
  place: WorkspaceId,
  /** The surface's name: nobody renames what is archived. */
  name: str(),
  step: str<Step>(),
  /** The surface was archived before: Restore leaves it so. */
  wasArchived: bool(),
  began: EpochMs,
  /** Pi Roam's stamp of the archive that is this deletion. */
  stamp: EpochMs,
  until: EpochMs,
  /** Why it could not be deleted yet though its week is over; empty while nothing holds it back. */
  held: str(),
};
const DeletionsV1 = surfacesPlugin.table("trash", { version: 1, columns: COLUMNS, key: ["session"], indexes: { by_person: ["person", "session"] } });
const DeletionsV2 = evolveTable(DeletionsV1, (table) =>
  table
    /** Who had opened it and might read it as it was deleted: their pages are told of Trash. None when it was archived before. */
    .add("readers", opt(json(arr(PersonId), { version: 1 }))));
/** `restorer`: who pressed Restore, as whom Pi Roam restores it, also after a stop. None in a record of before this. */
const Deletions = evolveTable(DeletionsV2, (table) => table.add("restorer", opt(PersonId)));
const Deletion = obj({ ...COLUMNS, readers: opt(arr(PersonId)), restorer: opt(PersonId) });
type Deletion = Static<typeof Deletion>;
/** The surfaces whose worker has still to stop what Exo was at before `deletion`. */
const Stops = surfacesPlugin.table("trash-stops", { version: 1, columns: { session: SessionId, deletion: str() }, key: ["session"] });

const Purge = surfacesPlugin.job("purge", { version: 1, args: obj({ session: SessionId, deletion: str() }), result: obj({}), persist: { resume: "rerun" } });

export const TrashStore = surfacesPlugin.local("trash-store", {
  version: 1,
  params: {},
  members: {
    deletions: queries(Deletion, { ofPerson: obj({ person: PersonId }), of: obj({ session: SessionId }), all: obj({}) }),
    /** Deletes the surface as `person`. */
    delete: method(obj({ person: PersonId, session: SessionId }), obj({ deletion: str(), until: EpochMs })),
    /** Restores it as `person`, whoever deleted it, when Pi Roam lets them. */
    restore: method(obj({ person: PersonId, session: SessionId, deletion: str() }), union([lit("restored"), lit("over")])),
    /** Looks at each deletion of `person` now, and at those of `sessions`. */
    look: method(obj({ person: PersonId, sessions: arr(SessionId) }), nul()),
    /** What `TrashedWork` tells. */
    due: method(obj({ session: SessionId }), nullable(str())),
    stopped: method(obj({ session: SessionId, deletion: str() }), bool()),
    /** The surface is gone for good: keeps nothing of it. */
    forget: method(obj({ session: SessionId }), nul()),
  },
});

/** Whether what is archived is the archive that `record` is about. */
const isIts = (now: Standing, { stamp }: Deletion): now is Exclude<Standing, string> => typeof now === "object" && now.archivedAt === stamp;
const reasonOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function serveTrashStore(host: ServerHost): void {
  host.serve(TrashStore, (_params, self) => {
    const rows = self.table(Deletions);
    const stops = self.table(Stops);
    const runtime = self.registry(ServerRuntime);
    const root = rootOf(() => runtime.value.host);
    const everyRow = () => query(Deletions);
    const all: (none: Record<string, never>) => ReturnType<typeof everyRow> = everyRow;
    const deletions = self.queries(rows, { map: (row) => row }, {
      ofPerson: ({ person }: { person: PersonId }) => query(Deletions).where((row) => eq(row.person, person)),
      of: ({ session }: { session: SessionId }) => query(Deletions).where((row) => eq(row.session, session)),
      all,
    });

    const stopsOf = self.queries(stops, { map: ({ deletion }) => deletion }, { of: [obj({ session: SessionId }), ({ session }: { session: SessionId }) => query(Stops).where((row) => eq(row.session, session))] });
    /** The last save under way of each session's stop. */
    const saving = new Map<SessionId, Promise<unknown>>();
    const save = <T>(session: SessionId, work: (tx: Tx) => Promise<T>, ctx: Context): Promise<T> => {
      const mine = self.tx(work, ctx).finally(() => { if (saving.get(session) === mine) saving.delete(session); });
      saving.set(session, mine);
      return mine;
    };
    /**
     * The deletion before which all of the session is still to be stopped, as of after the session's own saves under way. It opens
     * no save itself: each worker asks as it starts, and may go to sleep as it does, which would call the save off.
     */
    const dueIn = async (session: SessionId, ctx: Context) => {
      await awaitWithContext(saving.get(session)?.catch(() => undefined) ?? Promise.resolve(), ctx);
      return (await stopsOf.of.page({ session }, 1, ctx)).items[0] ?? null;
    };

    /** Changes the record in one save, if it is still this deletion at this step, and to `ending` only once its week is over; tells whether it did. */
    const change = ({ session, deletion, step }: Pick<Deletion, "session" | "deletion" | "step">, to: Partial<Deletion> | "drop", ctx: Context, also?: (tx: Tx) => void) =>
      save(session, async (tx) => {
        const now = await tx.get(rows, { session });
        if (now?.deletion !== deletion || now.step !== step) return false;
        if (to !== "drop" && to.step === "ending" && now.until > epochNow()) return false;
        if (to === "drop") tx.delete(rows, { session });
        else tx.put(rows, { ...now, ...to });
        also?.(tx);
        return true;
      }, ctx);

    /** What is done about one surface goes one after another; the job, which only a saved step lets in, stands apart. */
    const turns = new Map<SessionId, Promise<unknown>>();
    const inTurn = async <T>(session: SessionId, work: () => Promise<T>): Promise<T> => {
      const mine = (turns.get(session) ?? Promise.resolve()).then(work, work);
      turns.set(session, mine);
      try {
        return await mine;
      } finally {
        if (turns.get(session) === mine) turns.delete(session);
      }
    };
    const recorded = async (session: SessionId, ctx: Context) => (await deletions.of.page({ session }, 1, ctx)).items[0];
    const stands = (record: Deletion, ctx: Context) => root((asServer) => standing(record, root, asServer), ctx);

    /** Holds a deletion back whose week is over: said in the log once for each reason. */
    const hold = async (record: Deletion, why: string, ctx: Context) => {
      if ((await recorded(record.session, ctx))?.held === why) return;
      if (await change(record, { held: why }, ctx)) reportError(`exosurface: surface ${record.session} is not deleted yet, though its week in Trash is over; tried again`, why, ctx);
    };
    /** Drops a record whose deletion ended otherwise than by us. */
    const endedOtherwise = async (record: Deletion, now: Standing, ctx: Context) => {
      if (!(await change(record, "drop", ctx)) || now === "gone" || (record.step === "begun" ? now === "live" : record.until > epochNow())) return;
      reportError(`exosurface: surface ${record.session} is not deleted`, now === "live" ? "it was restored" : "its archive is not that of its Delete", ctx);
    };
    const setArchived = async ({ session, person, place }: Pick<Deletion, "session" | "person" | "place">, archived: boolean, ctx: Context) => {
      await root(async (theirs) => {
        const above = await unlessRefused(theirs.get(Workspace, { workspace: place }));
        const move = above && withTicks(above, "move");
        if (move === undefined) throw archived ? mayNotDelete() : forbidden("exosurface: Pi Roam does not let this person restore here", { message: messages.message("mayNotRestore") });
        await move.archiveWorkspace({ workspace: session, archived }, theirs);
      }, ctx, person);
    };

    /** Whether a worker ever kept anything of the session: else there is no turn and no queue to stop. */
    const hadWorker = async (session: SessionId, ctx: Context) => {
      const runner = await runtime.value.runner(ctx);
      return runner === undefined || (await runner.stored(ctx)).includes(session);
    };
    const stopActs = (session: SessionId, ctx: Context) => root(async (asServer) => { await (await asServer.get(StoppedActs, {})).stop({ session }, asServer); }, ctx);
    /** Those who opened the surface and may read it now. */
    const readersOf = (session: SessionId, ctx: Context) =>
      root(async (asServer) => {
        const people = await (await asServer.get(StoppedActs, {})).people({ session }, asServer);
        const may = await Promise.all(people.map(async (person) => {
          const access = await asServer.get(SessionAccess, { session, callerKey: callerKey({ kind: "person", person, name: "" }) });
          await untilIs(access.state, ({ kind }) => kind === "live", asServer);
          return access.answer.value?.ticks.includes("read") === true;
        }));
        return people.filter((_, at) => may[at]);
      }, ctx);
    /** The week of `record` begins: what Exo was at is over from here on. */
    const enforce = async (record: Deletion, stamp: EpochMs, until: EpochMs, ctx: Context) => {
      const { session, deletion } = record;
      // Archived already: no act comes after these.
      await stopActs(session, ctx);
      const isDue = await hadWorker(session, ctx);
      const isOurs = await change(record, { step: "inForce", stamp, until }, ctx, (tx) => { if (isDue) tx.put(stops, { session, deletion }); });
      if (isDue) follow(session);
      return isOurs;
    };
    /** Waits until no worker runs that was there before the archive: one that never saw it would go on as if nothing had been. */
    const workerEnded = async (session: SessionId, ctx: Context) => {
      for (const end = performance.now() + WORKER_MS; ; ) {
        const status = (await runtime.value.runner(ctx))?.state()[session]?.status;
        if (status !== "running" && status !== "stopping") return;
        if (performance.now() > end) throw new Error("exosurface: Exo is still at work there");
        await sleep(READ_MS, ctx);
      }
    };
    const isDue = async (session: SessionId, ctx: Context) => (await dueIn(session, ctx)) !== null;
    /** Waits until Pi Roam has the surface live again, by whomever; false after `LOOK_MS`, as one that is gone for good never is. */
    const liveAgain = async (session: SessionId, ctx: Context) => {
      const { context, cancel } = withCancel(ctx);
      try {
        return await runtime.value.host.root(async (asServer) => {
          // What is archived gives nobody anything, its server neither, until it is restored.
          const { answers } = await asServer.get(Gives, { workspace: session, callerKey: callerKey({ kind: "server" }) });
          return Promise.race([untilIs(answers, (given) => given[session] !== undefined, asServer).then(() => true), sleep(LOOK_MS, asServer).then(() => false)]);
        }, context);
      } finally {
        cancel();
      }
    };
    /** Has a worker stop what is due as soon as the surface is live again, so that nothing shows Exo at work; ends when nothing is due. */
    const stopOnceLive = async (session: SessionId, ctx: Context) => {
      for (let wait = AGAIN_MS; ; wait = Math.min(2 * wait, LOOK_MS)) {
        try {
          do if (!(await isDue(session, ctx))) return;
          while (!(await liveAgain(session, ctx)));
          await lookAt(session, ctx);
          // With a record it was not restored: it is in Trash.
          const isBack = (await recorded(session, ctx)) === undefined;
          if (isBack) await root(async (asServer) => { await (await asServer.get(ExoConversation, { session })).free({}, asServer); }, ctx);
          if (!(await isDue(session, ctx))) return;
        } catch {
          ctx.abortSignal?.throwIfAborted();
        }
        await sleep(wait, ctx);
      }
    };
    /** Those followed, one after another for a surface: one that ends has not seen the next deletion. */
    const followed = new Map<SessionId, Promise<void>>();
    const life = Promise.withResolvers<Context>();
    const follow = (session: SessionId) => {
      const mine = (followed.get(session) ?? Promise.resolve())
        .then(async () => stopOnceLive(session, await life.promise))
        // The server stops: all that is due is followed again when it is back.
        .catch(() => undefined)
        .finally(() => { if (followed.get(session) === mine) followed.delete(session); });
      followed.set(session, mine);
    };

    /**
     * Brings a deletion that stopped halfway to one of its ends, and drops one that ended otherwise; gives how the surface then
     * stands. `isOurs`: the archive found is known to be this Delete's. An error: nobody can tell now.
     */
    const settle = async (record: Deletion, ctx: Context, isOurs = false): Promise<Standing> => {
      const now = await stands(record, ctx);
      if (record.step === "ending") return now;
      if (record.step === "begun" && typeof now === "object" && (isOurs || now.archivedAt < record.began + ARCHIVE_MS))
        await enforce(record, now.archivedAt, epochPlus(now.archivedAt, TRASH_MS), ctx);
      else if (!isIts(now, record)) await endedOtherwise(record, now, ctx);
      else if (record.step === "restoring") return bringBack(record, ctx);
      return now;
    };
    /** Has Pi Roam restore a surface whose Restore is saved; gives how it then stands, "live" also for one archived before its Delete. Refused, the deletion is in force again. */
    const bringBack = async (record: Deletion, ctx: Context): Promise<Standing> => {
      let now: Standing = "live";
      if (!record.wasArchived) {
        try {
          await workerEnded(record.session, ctx);
          await setArchived({ ...record, person: record.restorer ?? record.person }, false, ctx);
        } catch (error) {
          // Pi Roam may have done it all the same, and only its answer be lost.
          now = await stands(record, ctx);
          if (isIts(now, record)) {
            await change(record, { step: "inForce" }, ctx);
            throw error;
          }
        }
      }
      await change(record, "drop", ctx);
      return now;
    };

    const purge = self.job(Purge, {
      run: async ({ session, deletion }, ctx) => {
        for (let wait = AGAIN_MS; ; wait = Math.min(2 * wait, LOOK_MS)) {
          const record = await recorded(session, ctx);
          if (record?.deletion !== deletion || record.step !== "ending") return {};
          try {
            await root(async (asServer) => {
              await assertNoHome(session, asServer);
              // Held first: nothing stands between the stamp and the removal.
              const move = withTicks(await asServer.get(Workspace, { workspace: record.place }), "move");
              if (move === undefined) throw new Error("Pi Roam gives its server no Move there");
              const now = await standing(record, root, asServer);
              if (!isIts(now, record)) {
                await endedOtherwise(record, now, asServer);
                return;
              }
              assertSession(now);
              if (record.until > epochNow()) throw new Error("the clock was set back to before its end");
              await move.removeWorkspace({ workspace: session }, asServer);
            }, ctx);
            // Removed: the next look finds it gone, or says why not.
            const left = await stands(record, ctx);
            if (left === "gone") await change(record, "drop", ctx);
            if (!isIts(left, record)) continue;
            throw new Error("Pi Roam did not remove it");
          } catch (error) {
            ctx.abortSignal?.throwIfAborted();
            await hold(record, reasonOf(error), ctx);
          }
          await sleep(wait, ctx);
        }
      },
      // Cut off five times in a row by a stop of the server: in force again, and decided anew at the next look.
      finish: async (outcome, tx) => {
        if (outcome.kind === "done") return;
        const { session, deletion } = outcome.args;
        const now = await tx.get(rows, { session });
        if (now?.deletion === deletion && now.step === "ending") tx.put(rows, { ...now, step: "inForce" });
      },
    });

    /** Decides whether the week of `record` is over and, in one save, that this very deletion ends. */
    const decide = async (record: Deletion, now: Standing, ctx: Context) => {
      if (record.step !== "inForce" || record.until > epochNow() || !isIts(now, record)) return;
      await root((asServer) => assertNoHome(record.session, asServer), ctx);
      assertSession(now);
      await change(record, { step: "ending" }, ctx, (tx) => {
        const { session, deletion } = record;
        tx.start(purge, { session, deletion }, { key: deletion });
      });
    };
    /** Looks at one deletion; false when something could not be told. */
    const lookAt = (session: SessionId, ctx: Context) =>
      inTurn(session, async () => {
        const record = await recorded(session, ctx);
        if (record === undefined) return true;
        try {
          const now = await settle(record, ctx);
          const settled = await recorded(session, ctx);
          if (settled !== undefined) await decide(settled, now, ctx);
          return true;
        } catch (error) {
          ctx.abortSignal?.throwIfAborted();
          if (record.step === "inForce" && record.until <= epochNow()) await hold(record, reasonOf(error), ctx);
          return false;
        }
      });
    const everyOne = async (ctx: Context) => {
      const found: Deletion[] = [];
      for (let after: string | undefined, more = true; more; more = after !== undefined) {
        const page = await deletions.all.page({}, 100, ctx, after === undefined ? {} : { after });
        found.push(...page.items);
        after = page.next;
      }
      return found;
    };
    self.onLive(async (ctx: ServerCtx) => {
      life.resolve(ctx);
      const due = await self.tx(async (tx) => {
        const all: SessionId[] = [];
        for await (const { session } of tx.rows(stops, query(Stops))) all.push(session);
        return all;
      }, ctx);
      due.forEach(follow);
    });
    self.onLive(async (ctx: ServerCtx) => {
      for (let again = AGAIN_MS; ; ) {
        let isTold = true;
        for (const { session } of await everyOne(ctx)) isTold = (await lookAt(session, ctx)) && isTold;
        again = isTold ? AGAIN_MS : Math.min(2 * again, LOOK_MS);
        // A new deletion's week is longer than `LOOK_MS`, so none is missed by not being told of it.
        const due = (await everyOne(ctx)).filter(({ step, until, held }) => step === "inForce" && held === "" && until > epochNow()).map(({ until }) => until - epochNow());
        await sleep(Math.max(1, Math.min(LOOK_MS, ...due, ...(isTold ? [] : [again]))), ctx);
      }
    });

    return {
      deletions,
      delete: ({ person, session }) =>
        inTurn(session, async () => {
          const ctx = BACKGROUND_CONTEXT;
          const last = await recorded(session, ctx);
          if (last !== undefined) await settle(last, ctx);
          const standsNow = await recorded(session, ctx);
          if (standsNow !== undefined) {
            if (standsNow.step === "inForce" && standsNow.person === person) return { deletion: standsNow.deletion, until: standsNow.until };
            if (!(await mayRestore(standsNow, person, root, ctx))) throw mayNotDelete();
            throw invalid("args", "exosurface: this surface is in Trash already", { message: messages.message("already") });
          }
          const found = await root((theirs) => findSurface(session, theirs), ctx, person);
          await root((asServer) => assertDeletable(session, found.place, asServer), ctx);
          const began = epochNow();
          const record: Deletion = { session, deletion: uuidv7(), person, place: found.place, name: found.name, step: "begun", wasArchived: found.stamp !== NO_TIME, began, stamp: NO_TIME, until: NO_TIME, held: "" };
          if (record.wasArchived) {
            const until = epochPlus(began, TRASH_MS);
            await stopActs(session, ctx);
            const isDue = await hadWorker(session, ctx);
            await save(session, (tx) => {
              tx.put(rows, { ...record, step: "inForce", stamp: found.stamp, until });
              if (isDue) tx.put(stops, { session, deletion: record.deletion });
              return Promise.resolve(null);
            }, ctx);
            if (isDue) follow(session);
            return { deletion: record.deletion, until };
          }
          const readers = await readersOf(session, ctx);
          await self.tx((tx) => { tx.put(rows, { ...record, readers }); return Promise.resolve(null); }, ctx);
          let refused: unknown;
          await setArchived(record, true, ctx).catch((error: unknown) => { refused = error; });
          // Pi Roam may have archived it all the same, and only its answer be lost.
          await settle(record, ctx, true);
          const now = await recorded(session, ctx);
          if (now?.step !== "inForce") throw refused instanceof Error ? refused : new Error("exosurface: the surface was restored at once");
          return { deletion: now.deletion, until: now.until };
        }),
      restore: ({ person, session, deletion }) =>
        inTurn(session, async () => {
          const ctx = BACKGROUND_CONTEXT;
          const record = await recorded(session, ctx);
          if (record?.deletion !== deletion || record.step !== "inForce" || record.until <= epochNow()) return "over";
          // One that is not archived any more, or anew, is settled below: nothing of it is restored here.
          if (isIts(await stands(record, ctx), record) && !(await mayRestore(record, person, root, ctx))) return "over";
          const isOurs = await self.tx(async (tx) => {
            const now = await tx.get(rows, { session });
            if (now?.deletion !== deletion || now.step !== "inForce" || now.until <= epochNow()) return false;
            tx.put(rows, { ...now, step: "restoring", restorer: person });
            return true;
          }, ctx);
          if (!isOurs) return "over";
          return (await settle({ ...record, step: "restoring", restorer: person }, ctx)) === "live" ? "restored" : "over";
        }),
      look: async ({ person, sessions }, ctx) => {
        for (const record of await everyOne(ctx)) if (record.person === person || sessions.includes(record.session)) await lookAt(record.session, ctx);
        return null;
      },
      due: ({ session }, ctx) => dueIn(session, ctx),
      stopped: async ({ session, deletion }, ctx) => {
        // Restored by Pi Roam's own Archive its record goes only at a look, and Exo is held for as long as it is there.
        await lookAt(session, ctx);
        return save(session, async (tx) => {
          if ((await tx.get(rows, { session })) !== undefined) return false;
          if ((await tx.get(stops, { session }))?.deletion === deletion) tx.delete(stops, { session });
          return true;
        }, ctx);
      },
      forget: ({ session }, ctx) =>
        save(session, (tx) => {
          tx.delete(rows, { session });
          tx.delete(stops, { session });
          return Promise.resolve(null);
        }, ctx),
    };
  });
}

const mayNotDelete = () => forbidden("exosurface: Pi Roam does not let this person delete here", { message: messages.message("mayNot") });

/** Where the surface is and what it is called, as the person of `ctx` sees it; its stamp when it is archived already. Refused where they have no Move. */
async function findSurface(session: SessionId, ctx: ServerCtx): Promise<{ readonly place: WorkspaceId; readonly name: string; readonly stamp: EpochMs }> {
  const live = await unlessRefused(ctx.get(Workspace, { workspace: session }));
  const row = live === undefined ? await unlessRefused(archivedRow(session, PI_WORKSPACE, ctx)) : undefined;
  const place = live?.info.value.parent ?? row?.parent;
  if (place === undefined) throw mayNotDelete();
  const above = await unlessRefused(ctx.get(Workspace, { workspace: place }));
  if (above === undefined || withTicks(above, "move") === undefined) throw mayNotDelete();
  return { place, name: live?.info.value.name ?? row?.name ?? "", stamp: row?.archivedAt ?? NO_TIME };
}

/** Refuses what is no surface, a session directly inside a person's place, and a Home. As the server. */
async function assertDeletable(session: SessionId, place: WorkspaceId, ctx: ServerCtx): Promise<void> {
  const { places } = await ctx.get(PlaceStore, {});
  const isSurface = (await places.at.page({ place }, 1, ctx)).items.some(({ home }) => home !== undefined && home !== session) && (await places.withHome.page({ home: session }, 1, ctx)).items.length === 0;
  if (!isSurface) throw forbidden("exosurface: this is no surface that can be deleted", { message: messages.message("mayNot") });
}
