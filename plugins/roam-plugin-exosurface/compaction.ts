// Hands Pi Roam's own compaction the points config/defaults.toml ships, for every model the session may use. Pi Roam does the
// rest: docs/specs/model-routing.spec.html#compaction.
import { awaitWithContext, BACKGROUND_CONTEXT, contribute, reportError, until, withCancel } from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { DEFAULT_COMPACTION_POLICY as ROAM, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessSettings, HeldThings, type InterfaceHeld, interfaceSlot, type RunSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { compactionPoint } from "../roam-page-code/built/compaction-point.js";
import { SurfaceTextsKind } from "./document-contract.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";

type Provider = InterfaceHeld<typeof ModelProvider>;
type Overrides = NonNullable<NonNullable<RunSettings["compaction"]>["modelOverrides"]>;

const NONE: readonly never[] = [];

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

export function serveCompaction(host: ServerHost): void {
  contribute(host, surfacesPlugin.id("compaction"), (self) => {
    const settings = self.writable<RunSettings>({});
    self.contribute(HarnessSettings, settings);
    const held = self.registry(HeldThings);
    const runtime = self.registry(WorkerRuntime);
    const { context: life, cancel: end } = withCancel(BACKGROUND_CONTEXT);
    /** Reads the models the session may use now and sets the points of all of them. */
    const know = async (): Promise<void> => {
      const { value: now } = held;
      if (now === undefined || now === null) return;
      // As Pi Roam's own plugin for providers holds them. A plugin may have one part on them, and naming/worker.ts is this one's.
      const providers = (now.things.get(interfaceSlot(ModelProvider.name, "providers")) ?? NONE) as unknown as readonly Provider[];
      const types = new Map(providers.map(({ thing, ref }) => [thing, ref.info.value.providerType]));
      try {
        await runtime.value.host.root(async (ctx) => {
          const models = await ctx.get(SessionModels, { workspace: now.here.info.value.workspace, agents: "own" });
          await until(models.complete, (complete) => complete, ctx);
          const rows = (await models.list?.({}, ctx)) ?? NONE;
          const modelOverrides = Object.fromEntries(rows.flatMap(({ provider, models: offered }) => offered.flatMap(({ model, contextWindow }) => {
            const type = types.get(provider);
            const begins = type === undefined ? undefined : beginningAt(compactionPoint(type, model), contextWindow);
            return begins === undefined ? [] : [[`${provider}/${model}`, begins] as const];
          })));
          settings.set({ compaction: { modelOverrides } });
        }, life);
      } catch (error) {
        if (life.abortSignal?.aborted !== true && now.here.state.value.kind === "live") reportError("exosurface: the compaction points of the session's models are not known", error);
      }
    };
    // Outside the commit that tells of it: nothing is let go inside one.
    self.on(held, () => { queueMicrotask(() => { void know(); }); });
    self.open(() => Promise.resolve(), () => { queueMicrotask(end); });
    // A part's `ready` is what Pi Roam waits for, 10 seconds at most, before a message starts a turn and before a worker that
    // starts goes on with one, anew when the session's choice of models changed. A part has to be some kind's: this one has
    // nothing an agent may hold, and Pi Roam asks its part all the same.
    thingHarness(self, SurfaceTextsKind, () => ({ ready: (context) => awaitWithContext(know(), context) }));
  });
}
