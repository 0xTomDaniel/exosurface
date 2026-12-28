// Hands Pi Roam's own compaction the points config/defaults.toml ships, for every model the session may use. Pi Roam does the
// rest: docs/specs/model-routing.spec.html#compaction.
import { BACKGROUND_CONTEXT, type Context, type contribute, until, withCancel } from "@earendil-works/pi-roam/v1";
import { type ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { DEFAULT_COMPACTION_POLICY as ROAM, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, type InterfaceHeld, type RunSettings, type SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { compactionPoint } from "../roam-page-code/built/compaction-point.js";

/** What a contribution is made with: read off Pi Roam, as in server-host.ts. */
type Self = Parameters<Parameters<typeof contribute>[2]>[0];
type Overrides = NonNullable<NonNullable<RunSettings["compaction"]>["modelOverrides"]>;

/**
 * Compaction begins above `point`, beside the work. The next request waits for it only Pi Roam's usual distance further up,
 * and never later than Pi Roam's own bound. Nothing for a window without room for the point: Pi Roam's own settings hold.
 */
function beginningAt(point: number | undefined, window: number): Overrides[string] | undefined {
  const last = window - ROAM.reserveTokens;
  if (point === undefined || last <= point) return undefined;
  const waits = Math.min(point + ROAM.backgroundTokens, last);
  return { reserveTokens: window - waits, backgroundTokens: waits - point };
}

/**
 * What a part on the session's model providers returns as its `ready`: it resolves once the points of all their models are set.
 * Pi Roam waits for it, 10 seconds at most, before a message starts a turn and before a worker that starts goes on with one. It
 * asks anew once the providers or the choice of models changed, and ends the one before.
 */
export function pointsOf(self: Self) {
  const settings = self.writable<RunSettings>({});
  self.contribute(HarnessSettings, settings);
  const runtime = self.registry(WorkerRuntime);
  return (providers: readonly InterfaceHeld<typeof ModelProvider>[], { here }: SessionObjects) => async (context: Context): Promise<void> => {
    const types = new Map(providers.map(({ thing, ref }) => [thing, ref.info.value.providerType]));
    // Ended just after `context`: that may end inside a commit, where Pi Roam lets nothing go.
    const { context: own, cancel } = withCancel(BACKGROUND_CONTEXT);
    context.abortSignal?.addEventListener("abort", () => { queueMicrotask(cancel); }, { once: true });
    await runtime.value.host.root(async (ctx) => {
      const models = await ctx.get(SessionModels, { workspace: here.info.value.workspace, agents: "own" });
      await until(models.complete, (complete) => complete, ctx);
      const rows = (await models.list?.({}, ctx)) ?? [];
      if (context.abortSignal?.aborted === true) return; // The one after it knows better.
      const modelOverrides = Object.fromEntries(rows.flatMap(({ provider, models: offered }) => offered.flatMap(({ model, contextWindow }) => {
        const type = types.get(provider);
        const begins = type === undefined ? undefined : beginningAt(compactionPoint(type, model), contextWindow);
        return begins === undefined ? [] : [[`${provider}/${model}`, begins] as const];
      })));
      settings.set({ compaction: { modelOverrides } });
    }, own);
  };
}
