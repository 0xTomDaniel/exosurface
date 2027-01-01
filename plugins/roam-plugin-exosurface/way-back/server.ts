// The way back when a surface's model fails or stays silent: the surface goes on with the start model, once, and stays on it.
// Its turn goes on from the last step that was finished, in the same conversation, so what Exo changed before stands once.
//
// A row is saved before anything is done and says what was done after it: a server or a worker that stops in between goes on
// with it, since the worker asks here about each turn that ended without an answer until it is told (`ending.ts`), and a server
// that starts says of each row left open whether its turn went on.
import { isDeepStrictEqual } from "node:util";
import { allow, and, arr, contribute, deny, EpochMs, epochNow, eq, forbidden, idOf, int, json, lit, map, method, nul, obj, opt, queries, query, SessionId, type Static, str, ThingsList, reportError, until, withTicks, type WorkspaceId, bool, nullable, union } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { isYes, letIn, mayLive } from "../access.ts";
import { ExoConversation } from "../contract.ts";
import { heldOf, isExos } from "../home/stays/server.ts";
import { startNow } from "../naming/models.ts";
import { isGone } from "../naming/server.ts";
import { surfacesPlugin } from "../plugin.ts";
import { endingAfter, type ServerCtx, type ServerHost } from "../server-host.ts";
import { Changed, Failure, Line, SurfaceModel, Why } from "./contract.ts";

/** A turn that went on. `task`: the request it ended at; `went`: whether it did, none while that is not known; `from`: empty when the surface had no model. */
const Went = obj({ do: lit("wentOn"), why: Why, round: int(), task: int(), from: str(), to: ModelChoice, went: opt(bool()) });
type Went = Static<typeof Went>;

/** What was done about a surface's model, and what Exo set from there, a row each. `shown`: its line stands on the surface. */
const Lines = surfacesPlugin.table("lines", {
  version: 1,
  columns: { session: SessionId, id: str(), at: EpochMs, what: json(union([Went, Changed]), { version: 1 }), shown: bool() },
  key: ["session", "id"],
  indexes: { by_shown: ["session", "shown", "at"] },
});

const Silence = obj({ round: int(), task: int() });

const change = { session: SessionId, id: str(), what: Changed };
const Change = obj(change);

/** The one place that sets a surface's model back, one at a time for each surface. */
export const WayBack = surfacesPlugin.local("way-back", {
  version: 1,
  params: {},
  members: {
    lines: queries(Line, { shown: obj({ session: SessionId }) }),
    /** The requests whose model is silent now, in memory alone: each worker tells it anew. */
    silent: map(Silence),
    failed: method(obj({ session: SessionId, failure: Failure }), bool()),
    silence: method(obj({ session: SessionId, round: int(), task: int(), is: bool() }), nul()),
    goOn: method(obj({ session: SessionId, task: int() }), bool()),
    /** Lets no turn of the surface go on that had not yet gone on: what Exo was at is stopped. */
    stop: method(obj({ session: SessionId }), nul()),
    hide: method(obj({ session: SessionId, id: str() }), nul()),
    /** Settles each row that a server which stopped left open. */
    takeUp: method(obj({}), nul()),
    /** Answers once nothing about the surface's model is being decided, and settles a row that was left open. */
    settled: method(obj({ session: SessionId }), nul()),
    /** Keeps what Exo is about to change of this Pi's settings from the surface; false: the surface was deleted, and nothing is kept. */
    changes: method(Change, bool()),
    /** It was changed, and has its line there; or not, when it does not stand, and nothing is left of it. */
    changed: method(obj({ ...change, stands: bool() }), nul()),
    /** What Exo was about to change when a server died. */
    unsettled: method(obj({}), arr(Change)),
    /** The newest change made from the surface that was not taken back, and is none that took one back; null: there is none. */
    lastChange: method(obj({ session: SessionId }), nullable(obj({ id: str(), what: Changed }))),
    forget: method(obj({ session: SessionId }), nul()),
  },
});

export function serveWayBack(host: ServerHost): void {
  serveSurfaceModel(host);
  // What it knows of silences is in memory alone, so it stays there.
  contribute(host, surfacesPlugin.id("way-back-held"), (self) => {
    const back = self.get(WayBack, {});
    const runtime = self.registry(ServerRuntime);
    self.onLive((context) => {
      void runtime.value.host.root((ctx) => back.takeUp({}, ctx), context).catch((error: unknown) => {
        if (context.abortSignal?.aborted !== true) reportError("exosurface: whether a turn went on is not known", error);
      });
    });
  });
  host.serve(WayBack, (_params, self) => {
    const rows = self.table(Lines);
    const runtime = self.registry(ServerRuntime);
    const silent = self.writable<Readonly<Record<string, { round: number; task: number }>>>({});
    const last = new Map<SessionId, Promise<unknown>>();
    const inTurn = async <T>(session: SessionId, work: (server: ServerCtx) => Promise<T>, ctx: ServerCtx): Promise<T> => {
      const run = () => endingAfter(ctx, (own) => runtime.value.host.root(work, own));
      const mine = (last.get(session) ?? Promise.resolve()).then(run, run);
      last.set(session, mine);
      try {
        return await mine;
      } finally {
        if (last.get(session) === mine) last.delete(session);
      }
    };
    const rowsOf = (session: SessionId, ctx: ServerCtx) => self.tx(async (tx) => {
      const all = [];
      for await (const row of tx.rows(rows, query(Lines).where((row) => eq(row.session, session)))) all.push(row);
      return all;
    }, ctx);
    const noSilence = (session: SessionId) => {
      const { [session]: before, ...others } = silent.value;
      if (before !== undefined) silent.set(others);
    };
    const isOpen = (what: Went | Changed): what is Went => what.do === "wentOn" && what.went === undefined;
    const forget = (session: SessionId, ctx: ServerCtx) => {
      noSilence(session);
      return self.tx((tx) => {
        tx.deleteWhere(rows, (row) => eq(row.session, session));
        return Promise.resolve(null);
      }, ctx);
    };
    /** Saves rows of `session` by `save`; false: it was deleted meanwhile, and nothing of it is kept. */
    const saves = async (session: SessionId, save: Parameters<typeof self.tx<void>>[0], ctx: ServerCtx): Promise<boolean> => {
      await self.tx(save, ctx);
      if (!(await isGone(session, ctx))) return true;
      await forget(session, ctx);
      return false;
    };
    const put = (session: SessionId, what: Went, shown: boolean, ctx: ServerCtx) => saves(session, async (tx) => {
      // One line about the surface's model: the newest.
      if (shown) for await (const row of tx.rows(rows, query(Lines).where((row) => and(eq(row.session, session), eq(row.shown, true))))) if (row.what.do === what.do) tx.update(rows, { session, id: row.id }, { shown: false });
      const id = `model ${String(what.task)}`;
      tx.put(rows, { session, id, at: (await tx.get(rows, { session, id }))?.at ?? epochNow(), what, shown });
    }, ctx);
    const drop = (session: SessionId, { task }: Went, ctx: ServerCtx) => self.tx((tx) => { tx.delete(rows, { session, id: `model ${String(task)}` }); return Promise.resolve(); }, ctx);
    /** Settles the row `what` by how its request stands, from wherever it was left. A surface's model is chosen only for a turn that can go on now. */
    const settle = async (session: SessionId, kept: Went, server: ServerCtx): Promise<boolean> => {
      let what = kept;
      const conversation = await server.get(ExoConversation, { session });
      const { is } = await conversation.standing({ task: what.task }, server);
      const isOther = what.why !== "changing" && what.from !== what.to.model;
      if (is === "over" && isOther && isDeepStrictEqual((await agentOf(session, server)).model, what.to)) {
        // A server stopped once the model was chosen, and another turn began since.
        await put(session, { ...what, went: false }, true, server);
        return false;
      }
      if (is === "running" || is === "over") {
        // Nothing was done for it, or nothing can be: a Stop stays one, and the button is there anew.
        await drop(session, what, server);
        return false;
      }
      if (is === "failed") {
        const exo = await agentOf(session, server);
        if (what.from === "" && exo.model !== null) {
          // It had none when the row was kept, and somebody chose one since: that one stays.
          what = { ...what, to: exo.model };
          await put(session, what, false, server);
        } else if (!isDeepStrictEqual(exo.model, what.to)) await exo.choose(what.to);
      }
      // `wentOn`: sent on by a server that stopped before it could say so here.
      const went = is === "wentOn" || (await conversation.wentOn({ task: what.task, model: what.to }, server)).went;
      // The surface stays on the model that was chosen, also when its turn did not go on.
      await put(session, { ...what, went }, isOther || (went && what.why !== "changing"), server);
      return went;
    };
    /** Does what `what` says, with its row kept first. */
    const go = async (session: SessionId, what: Went, server: ServerCtx): Promise<boolean> => {
      await put(session, what, false, server);
      return settle(session, what, server);
    };
    return {
      lines: self.queries(rows, { map: ({ id, what }): Line => (what.do === "set" ? { id, do: what.do, what: what.what, name: what.name, more: what.more, canUndo: what.back !== null && what.of === undefined } : { id, do: what.do, why: what.why, from: what.from, to: what.to.model }), reads: ["id", "what"] }, {
        shown: ({ session }: { session: SessionId }) => query(Lines).where((row) => and(eq(row.session, session), eq(row.shown, true))).orderBy((row) => row.at, "asc"),
      }),
      silent: self.derive([silent], ([now]) => now),
      silence: ({ session, round, task, is }) => {
        if (is) silent.set({ ...silent.value, [session]: { round, task } });
        else noSilence(session);
        return Promise.resolve(null);
      },
      failed: ({ session, failure: { task, round, why, detail } }, ctx) => inTurn(session, async (server) => {
        const all = (await rowsOf(session, server)).flatMap(({ what }) => (what.do === "wentOn" ? [what] : []));
        const known = all.find((what) => what.task === task);
        if (known !== undefined) return known.went ?? settle(session, known, server);
        if (why === "ended") return false;
        if (!(await isExos(await heldOf(session, server), session, server))) return false;
        const { model: own } = await agentOf(session, server);
        if (own === null) {
          const first = await firstFor(session, server);
          return first !== null && go(session, { do: "wentOn", round, task, from: "", why: "changing", to: first }, server);
        }
        const wasSent = (reason: Why) => all.some((what) => what.round === round && what.why === reason && what.from !== "");
        const step = { do: "wentOn", round, task, from: own.model } as const;
        if ((why === "none" || PASSING.some((one) => detail.includes(one))) && !wasSent("changing")) {
          await runtime.value.config.check(server);
          if (await isOffered(session, own, server)) return go(session, { ...step, why: "changing", to: own }, server);
        }
        const start = await startNow(server);
        if (start === null || isSame(start, own) || wasSent("failed") || !(await isOffered(session, start, server))) return false;
        return go(session, { ...step, why: "failed", to: start }, server);
      }, ctx),
      goOn: ({ session, task }, ctx) => inTurn(session, async (server) => {
        const now = silent.value[session];
        // A second press, before the worker has told that the silence is over.
        if (now?.task !== task || (await rowsOf(session, server)).some(({ what }) => what.do === "wentOn" && what.task === task && what.went !== undefined)) return false;
        const { model: own } = await agentOf(session, server);
        if (own === null) return false;
        const to = await instead(session, own, server);
        const what: Went = { do: "wentOn", why: "silent", round: now.round, task, from: own.model, to };
        await put(session, what, false, server);
        if ((await (await server.get(ExoConversation, { session })).endSilent({ task }, server)).ended) return settle(session, what, server);
        await drop(session, what, server);
        return false;
      }, ctx),
      takeUp: async (_asked, ctx) => {
        const open = await self.tx(async (tx) => {
          const all = [];
          for await (const { session, what } of tx.rows(rows, query(Lines))) if (isOpen(what)) all.push({ session, task: what.task });
          return all;
        }, ctx);
        await Promise.all(open.map(({ session, task }) => inTurn(session, async (server) => {
          const what = (await rowsOf(session, server)).map((row) => row.what).find((one) => one.do === "wentOn" && one.task === task);
          if (what !== undefined && isOpen(what)) await settle(session, what, server);
        }, ctx)));
        return null;
      },
      settled: ({ session }, ctx) => inTurn(session, async (server) => {
        for (const { what } of await rowsOf(session, server)) if (isOpen(what)) await settle(session, what, server);
        return null;
      }, ctx),
      stop: ({ session }, ctx) => self.tx(async (tx) => {
        for await (const { id, what } of tx.rows(rows, query(Lines).where((row) => eq(row.session, session)))) if (isOpen(what)) tx.update(rows, { session, id }, { what: { ...what, went: false } });
        return null;
      }, ctx),
      hide: ({ session, id }, ctx) => self.tx(async (tx) => {
        if ((await tx.get(rows, { session, id })) !== undefined) tx.update(rows, { session, id }, { shown: false });
        return null;
      }, ctx),
      changes: ({ session, id, what }, ctx) => saves(session, (tx) => {
        tx.put(rows, { session, id, at: epochNow(), what: { ...what, about: true }, shown: false });
        return Promise.resolve();
      }, ctx),
      unsettled: (_asked, ctx) => self.tx(async (tx) => {
        const all = [];
        for await (const { session, id, what } of tx.rows(rows, query(Lines))) if (what.do === "set" && what.about === true) all.push({ session, id, what });
        return all;
      }, ctx),
      changed: ({ session, id, what: noted, stands }, ctx) => saves(session, (tx) => {
        const what = { ...noted };
        delete what.about;
        if (!stands) {
          tx.delete(rows, { session, id });
          return Promise.resolve();
        }
        const { of } = what;
        // The change that was taken back has no line any more: this one's says it.
        if (of !== undefined) tx.update(rows, { session, id: of }, { shown: false });
        tx.put(rows, { session, id, at: epochNow(), what, shown: true });
        return Promise.resolve();
      }, ctx).then(() => null),
      lastChange: async ({ session }, ctx) => {
        const all = (await rowsOf(session, ctx)).flatMap(({ id, what }) => (what.do === "set" && what.about !== true ? [{ id, what }] : []));
        const over = new Set(all.map(({ what }) => what.of));
        // Its ids begin with their time.
        return all.filter(({ id, what }) => what.of === undefined && !over.has(id)).sort((one, two) => (one.id < two.id ? 1 : -1))[0] ?? null;
      },
      forget: ({ session }, ctx) => forget(session, ctx),
    };
  });
}

/** What Pi Roam says of a request made while it reads a changed models.json, and of one its closing server cut: it has no code for either here. */
const PASSING = ["kept-pending", "the link closed", "the host is closed"];
const isSame = (one: ModelChoice | null, other: ModelChoice) => one?.provider === other.provider && one.model === other.model;

/** Takes the lines of a session deleted for good away. It may run more than once. */
export async function forgetLines(session: SessionId, ctx: ServerCtx): Promise<void> {
  await (await ctx.get(WayBack, {})).forget({ session }, ctx);
}

/** The model of the session's main conversation, and how to choose another for it. `ctx` is the server's. */
async function agentOf(session: SessionId, ctx: ServerCtx) {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
  const thing = row && idOf(AgentKind, row);
  if (thing === undefined) throw new Error("exosurface: the session has no agent");
  const agent = withTicks(await ctx.get(AgentKind.contract, { workspace: session, thing }), "configure");
  if (agent?.settings === undefined) throw new Error("exosurface: the server may not read a surface's model");
  const main = await until(agent.main, (key) => key !== null, ctx);
  const { settings } = agent;
  const chosen = (now: { readonly rows: readonly { readonly conversation: string; readonly model?: ModelChoice | null | undefined }[] }) => now.rows.find(({ conversation }) => conversation === main)?.model;
  const model = chosen(await until(settings, () => true, ctx)) ?? (await until(agent.model, () => true, ctx));
  return {
    model,
    choose: async (to: ModelChoice) => { if (main !== null) await agent.setModel({ conversation: main, model: to }, ctx); },
    /** Ends once its model is another than `id`. */
    leaves: async (id: string) => { await until(settings, (now) => { const one = chosen(now); return one != null && one.model !== id; }, ctx); },
  };
}

/** What a surface goes on with when its model `own` is silent: the start model, or `own` again, as it is set there, when that is the start model or the start model is not to be had. */
async function instead(session: SessionId, own: ModelChoice, ctx: ServerCtx): Promise<ModelChoice> {
  const start = await startNow(ctx);
  return start !== null && !isSame(start, own) && (await isOffered(session, start, ctx)) ? start : own;
}

async function isOffered(session: SessionId, { provider, model }: ModelChoice, ctx: ServerCtx): Promise<boolean> {
  const models = await ctx.get(SessionModels, { workspace: session as string as WorkspaceId, agents: "own" });
  await until(models.complete, (complete) => complete, ctx);
  return (await models.list?.({}, ctx))?.some((row) => row.provider === provider && row.models.some((one) => one.model === model)) === true;
}

/** The model of a surface that has none, as Pi Roam gives a new session one: the default there, else `firstOffered`, which it has for pages alone. */
async function firstFor(session: SessionId, ctx: ServerCtx): Promise<ModelChoice | null> {
  const { model: chosen } = await nearestDefaults(session as string as WorkspaceId, ctx);
  if (chosen !== null) return (await isOffered(session, chosen, ctx)) ? chosen : null;
  const models = await ctx.get(SessionModels, { workspace: session as string as WorkspaceId, agents: "own" });
  await until(models.complete, (complete) => complete, ctx);
  const nearest = (await models.list?.({}, ctx))?.findLast((row) => row.models.length > 0);
  const [model] = nearest?.models ?? [];
  return nearest === undefined || model === undefined ? null : { provider: nearest.provider, model: model.model, thinking: "medium" };
}

/** The line that says what the surface stays on. */
const ofModel = ({ rows }: { readonly rows: readonly Line[] }) => rows.find((line) => line.do === "wentOn");

/** More lines than a surface has at once. */
const MANY = 100;

function serveSurfaceModel(host: ServerHost): void {
  host.serve(
    SurfaceModel,
    ({ session }, caller, _admitted, self) => {
      const back = self.get(WayBack, {});
      const shown = self.liveQuery(back.lines.shown, { session }, { first: MANY });
      const mayEdit = mayLive(self, session, caller, "edit");
      const names = self.writable<{ readonly task: number; readonly from: string; readonly to: string | null } | null>(null);
      const runtime = self.registry(ServerRuntime);
      const now = self.derive([back.silent], ([silent]) => silent[session] ?? null);
      // Which models it is about is asked once a silence is told.
      self.onLive((ctx) => endingAfter(ctx, (own) => runtime.value.host.root(async (server) => {
        for (let task = await until(now, (one) => one !== null, server); ; task = await until(now, (one) => one !== null && one.task !== task?.task, server)) {
          if (task === null) continue;
          const { model } = await agentOf(session, server);
          if (model !== null) names.set({ task: task.task, from: model.model, to: (await instead(session, model, server)).model });
        }
      }, own)));
      // A line that says what the surface stays on goes when somebody chooses another.
      self.onLive((ctx) => endingAfter(ctx, (own) => runtime.value.host.root(async (server) => {
        for (;;) {
          const line = ofModel(await until(shown, (now) => ofModel(now) !== undefined, server));
          if (line === undefined) continue;
          await (await agentOf(session, server)).leaves(line.to);
          await back.hide({ session, id: line.id }, server);
          await until(shown, (now) => ofModel(now)?.id !== line.id, server);
        }
      }, own)));
      const byWorker = () => { if (caller.kind !== "worker") throw forbidden("exosurface: only the session's own worker tells this"); };
      const byWriter = () => { if (caller.kind !== "person" || !isYes(mayEdit.value)) throw forbidden("exosurface: only a person who may write here does this"); };
      return {
        lines: self.derive([shown], ([{ rows }]) => [...rows]),
        silent: self.derive([now, names], ([silent, named]) => (silent !== null && named?.task === silent.task ? named : null)),
        hide: ({ id }, ctx) => { byWriter(); return back.hide({ session, id }, ctx); },
        goOn: async ({ task }, ctx) => { byWriter(); return { went: await back.goOn({ session, task }, ctx) }; },
        failed: async (failure, ctx) => { byWorker(); return { goesOn: await back.failed({ session, failure }, ctx) }; },
        silence: (told, ctx) => { byWorker(); return back.silence({ session, ...told }, ctx); },
      };
    },
    { admit: ({ session }, caller, self) => self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))) },
  );
}
