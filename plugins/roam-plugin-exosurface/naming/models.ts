// The setting of Exo's models on the server: which model names surfaces, and whether Exo can ask it.
import { awaitWithContext, BACKGROUND_CONTEXT, constant, idOf, type NativeWatchable, nul, obj, reportError, type SessionId, type ThingId, ThingsList, union, until, withCancel, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf, CompatibleKind, NO_CONFIG, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { OneThing, ServerRuntime, Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { shippedNamer } from "../../roam-page-code/built/shipped-models.js";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerCtx, ServerHost } from "../server-host.ts";
import { type CanAsk, ModelsKind } from "./contract.ts";

const Models = surfacesPlugin.thingValue(ModelsKind, "chosen", { version: 1, schema: obj({ namer: union([ModelChoice, nul()]) }), empty: { namer: null } });

/** A value of its own, so that an older build still reads the one above. */
const Start = surfacesPlugin.thingValue(ModelsKind, "start", { version: 1, schema: obj({ model: union([ModelChoice, nul()]) }), empty: { model: null } });

export function serveModels(host: ServerHost): void {
  thingServer(host, ModelsKind, {
    values: [Models, Start],
    implement: ({ thing, self }) => {
      const chosen = Models.at(self, thing);
      const start = Start.at(self, thing);
      const namer = self.derive([chosen.value], ([now]) => now.namer);
      const shipped = constant(`${shippedNamer.provider}/${shippedNamer.model}, ${shippedNamer.thinking}`);
      const canAsk = self.writable<CanAsk | null>(null);
      const known = self.derive([canAsk], ([now]) => now);
      const runtime = self.registry(ServerRuntime);
      // As the server: a routine's own context names no caller, and Pi Roam lists models for one only.
      self.onLive((ctx) => {
        // Ended just after `ctx`: that may end inside a commit, where Pi Roam lets nothing go.
        const { context: own, cancel } = withCancel(BACKGROUND_CONTEXT);
        ctx.abortSignal?.addEventListener("abort", () => { queueMicrotask(cancel); }, { once: true });
        if (start.value.value.model === null) void runtime.value.host.root(async (server) => {
          const model = await firstDefault(server);
          await start.update((now) => (now.model === null ? { model } : now), server);
        }, own).catch((error: unknown) => {
          if (own.abortSignal?.aborted !== true) reportError("exosurface: there is no start model", error);
        });
        return runtime.value.host.root((server) => followCanAsk(namer, (round) => runtime.value.host.root(round, own), server, (now) => { canAsk.set(now); }), own);
      });
      return {
        namer: () => namer,
        shippedNamer: () => shipped,
        namerCanBeAsked: () => known,
        start: () => self.derive([start.value], ([now]) => now.model),
        setStart: async ({ choice }, ctx) => {
          await start.update(() => ({ model: choice }), ctx);
          return null;
        },
        setNamer: ({ choice }, ctx) => chosen.update((now) => ({ ...now, namer: choice }), ctx),
      };
    },
  });
}

/** Whose models: one session's, or those of sessions made in the Pi. */
type At = { readonly session: SessionId } | "new surfaces";
const placeOf = async (at: At, ctx: ServerCtx) => (at === "new surfaces" ? piOf(ctx) : (at.session as string as WorkspaceId));

/** The model that names surfaces as the setting stands now: a person's choice; null: the shipped one. `ctx` is the server's. */
export const namerNow = (ctx: ServerCtx) => settingNow("namer", ctx);
/** The model a surface goes on with when its own does not work; null: none is known yet. `ctx` is the server's. */
export const startNow = (ctx: ServerCtx) => settingNow("start", ctx);
async function settingNow(which: "namer" | "start", ctx: ServerCtx): Promise<ModelChoice | null> {
  const { thing: known } = await ctx.get(OneThing, { kind: ModelsKind.name });
  const thing = await until(known, (id) => id !== "", ctx);
  const setting = (await ctx.get(ModelsKind.contract, { workspace: await piOf(ctx), thing }))[which];
  if (setting === undefined) throw new Error("exosurface: the server may not read the setting of Exo's models");
  return until(setting, () => true, ctx);
}

/** The Pi's default model for new sessions, once it has one. `ctx` is the server's. */
async function firstDefault(ctx: ServerCtx): Promise<ModelChoice> {
  const pi = await piOf(ctx);
  const { list } = await ctx.get(ThingsList, { workspace: pi, kind: SessionDefaultsKind.name, from: "" });
  const row = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows.at(-1);
  const thing = row && idOf(SessionDefaultsKind, row);
  const held = thing && (await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing })).defaults;
  const model = held && (await until(held, (now) => now.model !== null, ctx)).model;
  if (!model) throw new Error("Pi Roam does not say what new sessions start with");
  return model;
}

/** `namer` with its provider, among those the agents of `at` may use; undefined when none of them offers exactly that model. */
export async function choiceOf(namer: ModelChoice | null, at: At, ctx: ServerCtx): Promise<ModelChoice | undefined> {
  const models = await ctx.get(SessionModels, { workspace: await placeOf(at, ctx), agents: at === "new surfaces" ? "new" : "own" });
  await until(models.complete, (complete) => complete, ctx);
  if (models.list === undefined) throw new Error("exosurface: Pi Roam does not say which models there are");
  const rows = await models.list({}, ctx);
  const offers = (id: string) => rows.filter(({ models: offered }) => offered.some(({ model }) => model === id)).map(({ provider }) => provider);
  if (namer !== null) return offers(namer.model).includes(namer.provider) ? namer : undefined;
  const kind = builtInKindOf(shippedNamer.provider)?.name;
  const things = await ctx.get(Things, {});
  for (const provider of offers(shippedNamer.model))
    if ((await things.kindOf({ thing: provider }, ctx)) === kind) {
      const found = rows.find((row) => row.provider === provider)?.models.find(({ model }) => model === shippedNamer.model);
      if (found !== undefined) return { provider, model: found.model, thinking: shippedNamer.thinking };
    }
  return undefined;
}

const piOf = async (ctx: ServerCtx) => (await ctx.get(Things, {})).pi({}, ctx);

/** Whether Exo can ask `choice`, one that is offered at `at`, beside a surface's own work. Nothing is sent to its provider. */
export async function canBeAsked(choice: ModelChoice, at: At, ctx: ServerCtx): Promise<CanAsk> {
  const provider = await configurable(choice.provider, at, ctx);
  if (provider === undefined) return "yes";
  return reachOf(await until(provider.info, () => true, ctx), provider.config && (await until(provider.config, () => true, ctx)));
}
const reachOf = (info: { readonly status: string }, config: { readonly revision: unknown } | undefined): CanAsk =>
  info.status === "signInAgain" ? "signIn" : config !== undefined && config.revision !== NO_CONFIG ? "ownOnly" : "yes";

/**
 * Tells `publish` whether Exo can ask the naming model, at every change of the setting, of the providers there are and of its
 * provider's own settings, until `ctx` ends. Each look runs through `asServer`, which lets go of what the look took hold of.
 */
async function followCanAsk(namer: Pick<NativeWatchable<ModelChoice | null>, "value" | "watch">, asServer: (look: (ctx: ServerCtx) => Promise<void>) => Promise<void>, ctx: ServerCtx, publish: (can: CanAsk) => void): Promise<void> {
  let changed = Promise.withResolvers<undefined>();
  const wake = () => {
    changed.resolve(undefined);
    return Promise.resolve();
  };
  (await namer.watch(ctx)).start(wake);
  const offered = await ctx.get(SessionModels, { workspace: await piOf(ctx), agents: "new" });
  (await offered.providers.watch(ctx)).start(wake);
  for (;;) {
    changed = Promise.withResolvers();
    const next = changed.promise;
    await asServer(async (look) => {
      const choice = await choiceOf(namer.value, "new surfaces", look);
      const provider = choice === undefined ? undefined : await configurable(choice.provider, "new surfaces", look);
      if (choice === undefined) publish("notOffered");
      else if (provider === undefined) publish("yes");
      else {
        const [info, config] = [await provider.info.watch(look), await provider.config?.watch(look)];
        info.start(wake);
        config?.start(wake);
        publish(reachOf(info.value, config?.value));
      }
      await awaitWithContext(next, look);
    });
  }
}

/** Provider `thing` of a kind of Pi Roam's own, which alone take settings of their own; undefined for any other. */
async function configurable(thing: ModelChoice["provider"], at: At, ctx: ServerCtx) {
  const kind = await (await ctx.get(Things, {})).kindOf({ thing: thing as string as ThingId }, ctx);
  const Kind = kind === CompatibleKind.name ? CompatibleKind : builtInKindOf(kind?.split(".").at(-1) ?? "");
  if (Kind?.name !== kind) return undefined;
  return ctx.get(Kind.contract, { workspace: await placeOf(at, ctx), thing });
}
