// What Exo is doing, told from the session's worker for the live line: the kind of each step, by the name of its tool alone, never
// its arguments, and Exo's own words by the tool `doing`. The line is beside the work: no step waits for it or fails with it.
import { agentTool, type Context, contribute, isChordError, reportError, type SessionId, sleep } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { chord, CODEMODE_TOOL_NAME, defineExtension, type Extension, hook, type HookApi, LiveDoc, ToolTask, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins, type OpenHarness, SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type SURFACE_TOOLS, SurfaceActs, SurfaceToolsKind } from "./contract.ts";
import { Doing, SAYS_DOING, Told } from "./doing-form.ts";
import type { CauseId, Step } from "./editor/exo-on-surface.ts";
import { causeOf, entriesOf, roundIn } from "./ending.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";

/** Of the surface's own tools; null: no step by itself. */
const OWN: Readonly<Record<(typeof SURFACE_TOOLS)[number], Step | null>> = {
  read: "reads", search: "reads",
  insert: "writes", change: "writes", remove: "writes", move: "writes", value: "writes", write: "writes", mark: "writes", reply: "writes", comment: "writes",
  doing: null,
};
const STEPS: ReadonlyMap<string, Step | null> = new Map<string, Step | null>([
  ...Object.entries(OWN).map(([tool, step]) => [agentTool(SurfaceToolsKind.name, tool), step] as const),
  // A script is no step: each call in it is.
  [CODEMODE_TOOL_NAME, null],
  ["bash", "runs"],
  ["pi__subagents__tools__spawn", "helper"],
]);

/** The first act of the turn under way in this conversation. None in a turn that nobody on the surface asked for, and none in a helper's. */
async function causeNow(api: HookApi, context: Context): Promise<CauseId | undefined> {
  const first = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  if (first === undefined) return undefined;
  for await (const entry of entriesOf((next) => api.entries({ minEntryId: first, order: "ascending" }, 100, next, context))) {
    const cause = causeOf(entry);
    if (cause !== undefined) return cause;
  }
  return undefined;
}

/** All of this on a session's worker but the tool, which is one of the surface's (worker.ts). */
export function serveDoing(host: ServerHost): void {
  contribute(host, surfacesPlugin.id("doing"), (self) => {
    const runtime = self.registry(WorkerRuntime);
    const [harness, settings] = [self.registry(SessionHarness), self.registry(SessionSettings)];
    self.contribute(HarnessPlugins, [doingExtension(() => runtime.value.session)]);
    self.onLive(async (ctx) => {
      const { note, telling } = tellingShortens(runtime.value, ctx);
      let followed: { readonly open: OpenHarness; readonly main: string; readonly stop: () => void } | undefined;
      const follow = () => {
        const [open, known] = [harness.value, settings.value];
        const main = known?.known === true ? known.main : undefined;
        if (followed?.open === open && followed?.main === main) return;
        followed?.stop();
        followed = open === undefined || main === undefined ? undefined : { open, main, stop: followShortens(open, main, note, ctx) };
      };
      const watches = [await harness.watch(ctx), await settings.watch(ctx)];
      for (const watch of watches) watch.start(() => { follow(); return Promise.resolve(); });
      follow();
      await Promise.all(watches.map(({ closed }) => closed));
      followed?.stop();
      await telling;
    });
  });
}

/** Tells `tell` whether the conversation is being compacted, now and at each change, from Pi Roam's own state of it: however one ends, it is gone there. Gives what stops it. */
function followShortens(open: OpenHarness, main: Parameters<typeof conversationId>[0], tell: (now: boolean) => void, context: Context): () => void {
  let isStopped = false, isNewer = false;
  let watch: { detach(): void } | undefined;
  const see = (docs: Readonly<Record<string, unknown>>) => {
    // Cast: Pi Roam keeps its live state under this kind.
    if (!isStopped) tell((docs[LiveDoc.definition.kind] as { readonly compactions?: unknown } | undefined)?.compactions !== undefined);
  };
  const advance = (call: Parameters<Parameters<OpenHarness["durable"]["observeConversation"]>[1]["advance"]>[0]) => {
    if (call.kind !== "value") return;
    isNewer = true;
    see(call.value.docs);
  };
  // Of its entries only the newest: none is read.
  open.durable.observeConversation(conversationId(main), { advance, end: () => undefined }, context, { min: 1, max: 2 }).then((watched) => {
    if (isStopped) { watched.detach(); return; }
    watch = watched;
    if (!isNewer) see(watched.value.docs);
  }, (error: unknown) => {
    if (context.abortSignal?.aborted !== true && !open.closing) reportError("exosurface: whether Exo's conversation is compacted is not followed", error);
  });
  return () => { isStopped = true; watch?.detach(); };
}

/**
 * Tells the server the newest, one after the other, and again while it is away. The first is told too: a worker before this one may
 * have ended without. While one goes on
 * it is told again. `note` only records: it is called inside a commit of Pi Roam's, which lets no call go. `telling` ends with `context`.
 */
function tellingShortens({ host, session }: Pick<WorkerRuntime, "host" | "session">, context: Context): { readonly note: (now: boolean) => void; readonly telling: Promise<void> } {
  let wanted: boolean | undefined;
  let changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); };
  context.abortSignal?.addEventListener("abort", wake, { once: true });
  const isOver = () => context.abortSignal?.aborted === true;
  const tellAll = async () => {
    let told: boolean | undefined;
    while (!isOver()) {
      if (wanted === undefined || wanted === told) {
        // What goes on is told again: a page takes one that has gone silent for over.
        const again = wanted === true ? setTimeout(() => { told = undefined; wake(); }, STILL_MS) : undefined;
        await changed.promise;
        clearTimeout(again);
        changed = Promise.withResolvers();
        continue;
      }
      const now = wanted;
      try {
        await host.root(async (ctx) => (await ctx.get(SurfaceActs, { session })).shortens({ now }, ctx), context);
        told = now;
      } catch (error) {
        if (isOver()) return;
        // The server away may be back; anything else is no better the next time.
        if ((["unavailable", "released", "aborted", "not_ready"] as const).some((code) => isChordError(error, code))) await sleep(AGAIN_MS, context).catch(() => undefined);
        else {
          reportError("exosurface: whether Exo's conversation is compacted was not told", error);
          told = now;
        }
      }
    }
  };
  return {
    note: (now) => {
      if (now === wanted) return;
      wanted = now;
      wake();
    },
    telling: tellAll(),
  };
}
const AGAIN_MS = 1_000;
/** How often a compaction that goes on is told: a fourth of what a page waits for it (editor/doing-line.tsx). */
const STILL_MS = 15_000;

function doingExtension(session: () => SessionId): Extension {
  /** The newest step that was told, with its act: the same again is nothing new. */
  let told = "";
  /** One after the other, so that the newest is kept. */
  let telling: Promise<unknown> = Promise.resolve();
  const tell = (cause: CauseId, step: Step, context: Context) => {
    const now = `${cause} ${step}`;
    if (told === now) return;
    told = now;
    telling = telling.then(() => chord(async (ctx) => (await ctx.get(SurfaceActs, { session: session() })).step({ cause, step }, ctx), context)).catch((error: unknown) => {
      told = "";
      if (context.abortSignal?.aborted !== true && !isChordError(error)) reportError("exosurface: what Exo is doing was not told", error);
    });
  };
  return defineExtension({
    name: surfacesPlugin.id("doing"),
    hooks: [
      hook(ToolTask, {
        beforeTool: async ({ name }, api, context) => {
          const step = STEPS.get(name) ?? (STEPS.has(name) ? null : "other");
          if (step === null) return undefined;
          // A hook that throws here would block the call.
          try {
            const cause = await causeNow(api, context);
            if (cause !== undefined) tell(cause, step, context);
          } catch (error) {
            if (context.abortSignal?.aborted !== true) reportError("exosurface: what Exo is doing was not told", error);
          }
          return undefined;
        },
      }),
    ],
  });
}

/** Exo's own words for the line. Not for subagents, as every tool that belongs to Exo's turn. */
export const doingTool = (session: () => SessionId) =>
  defineTool({
    name: agentTool(SurfaceToolsKind.name, "doing"),
    description: SAYS_DOING,
    parameters: Doing,
    structuredOutputSchema: Told,
    scope: "main",
    execute: async ({ words }, api, context) => {
      try {
        const cause = (await roundIn(api, context))?.cause;
        // A turn that nobody on the surface asked for has no line.
        if (cause !== undefined) await chord(async (ctx) => (await ctx.get(SurfaceActs, { session: session() })).doing({ cause, words }, ctx), context);
      } catch (error) {
        if (context.abortSignal?.aborted === true) throw error;
        if (!isChordError(error)) reportError("exosurface: what Exo is doing was not told", error);
      }
      return answered({});
    },
  });
