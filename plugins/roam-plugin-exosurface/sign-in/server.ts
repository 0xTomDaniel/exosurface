// What keeps Exo from a model on a surface. No provider there is signed in, or not that of the model it would ask: the page is told,
// and which one to sign in to again. And nobody pays for a model that nobody chose: whether a surface has a model, or a default for
// new sessions that reaches it. An act there is held back until there is one that can be asked. A read that fails or hangs holds nothing back. A surface is given the default just before its first turn, not when the default
// is chosen: until then another choice still reaches it.
import { allow, awaitWithContext, type Context, deny, idOf, PI_WORKSPACE, reportError, type SessionId, sleep, ThingPlace, ThingsList, until, withAbortSignal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider, type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ServerRuntime, Things, thingAs } from "@earendil-works/pi-roam/v1/server";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { letIn } from "../access.ts";
import { startNow } from "../naming/models.ts";
import { endingAfter, type ServerCtx, type ServerHost } from "../server-host.ts";
import { agentOf, isOffered } from "../way-back/server.ts";
import { ModelWanted, type SignedOut } from "./contract.ts";
import { Asks, Ready, readyBy, type Source } from "./ready.ts";

/** So long Pi Roam may take to say what a surface would ask, or to take its first model, before an act goes on without that: a turn without a model asks none. */
const SLOW_MS = 5_000;
const AGAIN_MS = 1_000;
const withinSlow = <T>(work: Promise<T>, ctx: Context): Promise<T> => awaitWithContext(work, withAbortSignal(AbortSignal.timeout(SLOW_MS), ctx));

export function serveFirstModel(host: ServerHost): void {
  host.serve(Asks, ({ session }, self) => {
    const known = self.writable<Asked | null>(null);
    const runtime = self.registry(ServerRuntime);
    const asProvider = thingAs(self, ModelProvider);
    const tell = (now: Asked) => { known.set(now); };
    self.onLive((ctx) => endingAfter(ctx, (own) => looking((again) => runtime.value.host.root((look) => lookAt(session, asProvider, tell, look), again), (error, isSecond) => {
      const before = known.value?.now;
      // A provider known to be out is so until two looks in a row failed.
      if (error instanceof SignInUnknown) {
        if (before !== "signedOut" || isSecond) tell({ now: error.source, signedOut: null });
      } else if (before !== "none" && (before !== "signedOut" || isSecond)) tell({ now: "has", signedOut: null }); // Not known to be without one: then nothing waits for it.
      if (isSecond) reportError(error instanceof SignInUnknown ? "exosurface: whether a surface's model can be asked is not known" : "exosurface: whether a surface has a model is not known", error);
    }, own)));
    return { now: self.derive([known], ([asked]) => asked?.now ?? null), signedOut: self.derive([known], ([asked]) => asked?.signedOut ?? null) };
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
    return { is: self.derive([now, tried], ([source, isTried]) => readyBy(source, isTried)) };
  });
  host.serve(
    ModelWanted,
    ({ session }, _caller, _admitted, self) => {
      /** Null: one that is signed in lists a model, or that is not known. */
      const lacks = self.writable<{ readonly signedOut: SignedOut | null } | null>(null);
      const runtime = self.registry(ServerRuntime);
      const asProvider = thingAs(self, ModelProvider);
      const asks = self.get(Asks, { session });
      self.onLive((ctx) => endingAfter(ctx, (own) => looking((again) => runtime.value.host.root((look) => lookAtProviders(session, asProvider, (now) => { lacks.set(now); }, look), again), (error, isSecond) => {
        if (!isSecond) return;
        lacks.set(null);
        reportError("exosurface: whether a provider is signed in is not known", error);
      }, own)));
      return {
        step: self.derive([lacks, asks.now], ([now, source]) => (now !== null || source === "signedOut" ? "signIn" as const : source === "none" ? "choose" as const : null)),
        signedOut: self.derive([asks.signedOut, lacks], ([ofModel, now]) => ofModel ?? now?.signedOut ?? null),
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

interface Asked { readonly now: Source; readonly signedOut: SignedOut | null }
type AsProvider = ReturnType<typeof thingAs<typeof ModelProvider>>;
/** The surface has the model that `source` says; whether that can be asked is not known. */
class SignInUnknown extends Error {
  readonly source: "has" | "default";
  constructor(source: "has" | "default", cause: unknown) {
    super("its provider's sign-in is not known", { cause });
    this.source = source;
  }
}

/** Tells once what the surface's next turn would ask, and ends when something it saw is another. */
async function lookAt(session: SessionId, asProvider: AsProvider, tell: (now: Asked) => void, ctx: ServerCtx): Promise<void> {
  const changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); return Promise.resolve(); };
  const { own, model } = await withinSlow((async () => {
    const { model, changes } = await agentOf(session, ctx);
    await changes(wake);
    return { own: model, model: model ?? (await defaultOf(session, wake, ctx)) };
  })(), ctx);
  if (model === null) tell({ now: "none", signedOut: null });
  else {
    const source = own === null ? "default" : "has";
    const signedOut = await withinSlow(outOf(session, model.provider, asProvider, wake, ctx), ctx).catch((error: unknown) => { throw new SignInUnknown(source, error); });
    tell({ now: signedOut === null ? source : "signedOut", signedOut });
  }
  await awaitWithContext(changed.promise, ctx);
}

/** The providers that reach the surface, once all are there: while the list fills each new one would call `wake`. */
async function listedOn(session: SessionId, wake: () => Promise<void>, ctx: ServerCtx) {
  const models = await ctx.get(SessionModels, { workspace: session as string as WorkspaceId, agents: "own" });
  await until(models.complete, (complete) => complete, ctx);
  const listed = await models.listed.watch(ctx);
  listed.start(wake);
  return listed.value.rows;
}

/** The provider `id`, when it is not signed in and no start model of another one can be asked in its place (way-back/). Null too when it is gone: no sign-in would help then, and the request fails as any does. */
async function outOf(session: SessionId, id: ProviderId, asProvider: AsProvider, wake: () => Promise<void>, ctx: ServerCtx): Promise<SignedOut | null> {
  const isIn = async (provider: ProviderId): Promise<boolean> => {
    const info = await (await asProvider({ workspace: PI_WORKSPACE, thing: provider }, ctx)).info.watch(ctx);
    info.start(wake);
    return info.value.status === "signedIn";
  };
  // Of a model that can be asked this is all that is read.
  if ((await (await ctx.get(Things, {})).kindOf({ thing: id }, ctx)) === null || (await isIn(id))) return null;
  const listed = await listedOn(session, wake, ctx);
  const start = await startNow(ctx, wake);
  if (start !== null && start.provider !== id && (await isOffered(session, start, ctx)) && (await isIn(start.provider))) return null;
  const name = listed.find(({ provider }) => provider === id)?.name;
  return name === undefined ? null : signedOutAs(id, name, ctx);
}
const signedOutAs = async (provider: ProviderId, name: string, ctx: ServerCtx): Promise<SignedOut> => ({ provider, name, at: await until((await ctx.get(ThingPlace, { thing: provider })).workspace, () => true, ctx) });

/** Tells once whether a provider that reaches the surface is signed in and lists a model, and ends when something it saw is another. */
async function lookAtProviders(session: SessionId, asProvider: AsProvider, tell: (lacks: { readonly signedOut: SignedOut | null } | null) => void, ctx: ServerCtx): Promise<void> {
  const changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); return Promise.resolve(); };
  tell(await withinSlow((async () => {
    const all = await Promise.all((await listedOn(session, wake, ctx)).map(async ({ provider, name }) => {
      const one = await asProvider({ workspace: PI_WORKSPACE, thing: provider }, ctx);
      const [info, offers] = await Promise.all([one.info.watch(ctx), one.models.watch(ctx)]);
      info.start(wake);
      offers.start(wake);
      return { provider, name, isIn: info.value.status === "signedIn", isEmpty: offers.value.rows.length === 0 };
    }));
    if (all.some(({ isIn, isEmpty }) => isIn && !isEmpty)) return null;
    // The nearest. That of the model Exo would ask comes before it (`Asks`).
    const one = all.findLast(({ isIn }) => !isIn);
    return { signedOut: one === undefined ? null : await signedOutAs(one.provider, one.name, ctx) };
  })(), ctx));
  await awaitWithContext(changed.promise, ctx);
}

/** The model of the nearest defaults for new sessions. As Pi Roam's `nearestDefaults`, which tells it once and of no change. */
async function defaultOf(session: SessionId, wake: () => Promise<void>, ctx: ServerCtx): Promise<ModelChoice | null> {
  const workspace = session as string as WorkspaceId;
  const list = await (await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name, from: "" })).list.watch(ctx);
  list.start(wake);
  const nearest = list.value.rows.findLast((row) => !row.hidden);
  const thing = nearest && idOf(SessionDefaultsKind, nearest);
  if (thing === undefined) return null;
  const { defaults } = await ctx.get(SessionDefaultsKind.contract, { workspace, thing });
  if (defaults === undefined) throw new Error("exosurface: the server may not read the defaults of new sessions");
  const chosen = await defaults.watch(ctx);
  chosen.start(wake);
  return chosen.value.model;
}
