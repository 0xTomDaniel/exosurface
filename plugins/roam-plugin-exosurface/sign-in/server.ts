// What keeps Exo from a model on a surface. No provider there is signed in: the page is told, and which one to sign in to again. And
// nobody pays for a model that nobody chose: whether a surface has a model, or a default for new sessions that reaches it, and what
// holds back an act there until one of the two is so. A surface is given the default just before its first turn, not when the default
// is chosen: until then another choice still reaches it.
import { allow, awaitWithContext, type Context, deny, idOf, PI_WORKSPACE, reportError, type SessionId, sleep, ThingPlace, ThingsList, until, withAbortSignal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, thingAs } from "@earendil-works/pi-roam/v1/server";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { letIn } from "../access.ts";
import { endingAfter, type ServerCtx, type ServerHost } from "../server-host.ts";
import { agentOf, isOffered } from "../way-back/server.ts";
import { ModelWanted, type SignedOut } from "./contract.ts";
import { Asks, Ready, type Source, waitsForModel } from "./ready.ts";

/** So long Pi Roam may take to say a surface's own model, or to take its first, before an act goes on without that: a turn without a model asks none. */
const SLOW_MS = 5_000;
const AGAIN_MS = 1_000;
const withinSlow = <T>(work: Promise<T>, ctx: Context): Promise<T> => awaitWithContext(work, withAbortSignal(AbortSignal.timeout(SLOW_MS), ctx));

export function serveFirstModel(host: ServerHost): void {
  host.serve(Asks, ({ session }, self) => {
    const known = self.writable<Source | null>(null);
    const runtime = self.registry(ServerRuntime);
    const tell = (now: Source) => { known.set(now); };
    self.onLive((ctx) => endingAfter(ctx, (own) => looking((again) => runtime.value.host.root((look) => lookAt(session, tell, look), again), (error, isSecond) => {
      // Not known to be without one: then nothing waits for it.
      if (known.value !== "none") tell("has");
      if (isSecond) reportError("exosurface: whether a surface has a model is not known", error);
    }, own)));
    return { now: self.derive([known], ([now]) => now) };
  });
  host.serve(Ready, ({ session }, self) => {
    /** The default was given, or could not be: the turn then ends as broken, and the person hears so. */
    const tried = self.writable(false);
    const { now } = self.get(Asks, { session });
    const runtime = self.registry(ServerRuntime);
    self.onLive((ctx) => endingAfter(ctx, (own) => runtime.value.host.root(async (server) => {
      for (;;) {
        await until(now, (source) => source === "default", server);
        await withinSlow(giveFirst(session, server), server).catch((error: unknown) => {
          if (server.abortSignal?.aborted === true) throw error;
          reportError("exosurface: a surface did not get its first model", error);
        });
        tried.set(true);
        await until(now, (source) => source !== "default", server);
        tried.set(false);
      }
    }, own)));
    return { is: self.derive([now, tried], ([source, isTried]) => source === "has" || (source === "default" && isTried)) };
  });
  host.serve(
    ModelWanted,
    ({ session }, _caller, _admitted, self) => {
      /** Null: one that is signed in lists a model, or that is not known. */
      const lacks = self.writable<{ readonly signedOut: SignedOut | null } | null>(null);
      const runtime = self.registry(ServerRuntime);
      const asProvider = thingAs(self, ModelProvider);
      self.onLive((ctx) => endingAfter(ctx, (own) => looking((again) => runtime.value.host.root((look) => lookAtProviders(session, asProvider, (now) => { lacks.set(now); }, look), again), (error, isSecond) => {
        if (isSecond) reportError("exosurface: whether a provider is signed in is not known", error);
      }, own)));
      return {
        step: self.derive([lacks, waitsForModel(self, session)], ([now, waits]) => (now !== null ? "signIn" as const : waits ? "choose" as const : null)),
        signedOut: self.derive([lacks], ([now]) => now?.signedOut ?? null),
      };
    },
    { admit: ({ session }, caller, self) => self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))) },
  );
}

/** Looks again and again: at once when a look has ended, and a moment after one that failed. `isSecond`: so had the one before, and none before that; one alone is no error, as when the surface is just going. */
async function looking(look: (ctx: Context) => Promise<void>, failed: (error: unknown, isSecond: boolean) => void, own: Context): Promise<void> {
  for (let failures = 0; ;) {
    try {
      await look(own);
      failures = 0;
    } catch (error) {
      if (own.abortSignal?.aborted === true) return;
      failures += 1;
      failed(error, failures === 2);
      await sleep(AGAIN_MS, own);
    }
  }
}

async function giveFirst(session: SessionId, ctx: ServerCtx): Promise<void> {
  const { model: first } = await nearestDefaults(session as string as WorkspaceId, ctx);
  if (first === null || !(await isOffered(session, first, ctx))) return;
  const { model, choose } = await agentOf(session, ctx);
  if (model === null) await choose(first);
}

/** Tells once what the surface's next turn would ask, and ends when something it saw is another. */
async function lookAt(session: SessionId, tell: (now: Source) => void, ctx: ServerCtx): Promise<void> {
  const changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); return Promise.resolve(); };
  const { model, changes } = await withinSlow(agentOf(session, ctx), ctx);
  await changes(wake);
  tell(model !== null ? "has" : (await hasDefault(session, wake, ctx)) ? "default" : "none");
  await awaitWithContext(changed.promise, ctx);
}

/** Tells once whether a provider that reaches the surface is signed in and lists a model, and ends when something it saw is another. */
async function lookAtProviders(session: SessionId, asProvider: ReturnType<typeof thingAs<typeof ModelProvider>>, tell: (lacks: { readonly signedOut: SignedOut | null } | null) => void, ctx: ServerCtx): Promise<void> {
  const changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); return Promise.resolve(); };
  const workspace = session as string as WorkspaceId;
  const models = await ctx.get(SessionModels, { workspace, agents: "own" });
  await until(models.complete, (complete) => complete, ctx);
  const listed = await models.listed.watch(ctx);
  listed.start(wake);
  const all = await Promise.all(listed.value.rows.map(async ({ provider, name }) => {
    const one = await asProvider({ workspace: PI_WORKSPACE, thing: provider }, ctx);
    const [info, offers] = await Promise.all([one.info.watch(ctx), one.models.watch(ctx)]);
    info.start(wake);
    offers.start(wake);
    return { provider, name, isIn: info.value.status === "signedIn", isEmpty: offers.value.rows.length === 0 };
  }));
  if (all.some(({ isIn, isEmpty }) => isIn && !isEmpty)) tell(null);
  else {
    // That of the model Exo would ask, else the nearest.
    const wanted = (await withinSlow(agentOf(session, ctx), ctx)).model ?? (await nearestDefaults(workspace, ctx)).model;
    const out = all.filter(({ isIn }) => !isIn);
    const one = out.find(({ provider }) => provider === wanted?.provider) ?? out.at(-1);
    tell({ signedOut: one === undefined ? null : { provider: one.provider, name: one.name, at: await until((await ctx.get(ThingPlace, { thing: one.provider })).workspace, () => true, ctx) } });
  }
  await awaitWithContext(changed.promise, ctx);
}

async function hasDefault(session: SessionId, wake: () => Promise<void>, ctx: ServerCtx): Promise<boolean> {
  const workspace = session as string as WorkspaceId;
  const list = await (await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" })).list.watch(ctx);
  list.start(wake);
  const nearest = list.value.rows.findLast((row) => !row.hidden);
  const thing = nearest && idOf(SessionDefaultsKind, nearest);
  if (thing === undefined) return false;
  const { defaults } = await ctx.get(SessionDefaultsKind.contract, { workspace, thing });
  if (defaults === undefined) throw new Error("exosurface: the server may not read the defaults of new sessions");
  const chosen = await defaults.watch(ctx);
  chosen.start(wake);
  return chosen.value.model !== null;
}
