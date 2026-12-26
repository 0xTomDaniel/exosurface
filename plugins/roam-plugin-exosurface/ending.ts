// How a turn of Exo's ends, on the session's worker. The person sees only the surface, so words Exo ends with outside it go
// back to Exo once, in the same turn, whatever it drew before them. That it was told is read from the transcript, which Pi Roam
// saves in one step with telling it, so a worker that starts again tells it no second time. The words go to the server first,
// which keeps them until Exo answers on the surface. Pi Roam takes no correction while another input waits: that turn ends, and
// its words stay kept for the visible fallback.
//
// Only a turn that a person's act on the surface started (dispatch.ts) is judged: a session's own chat, its coding work and
// its subagents end in words as they should.
import { type Context, isChordError, type SessionId } from "@earendil-works/pi-roam/v1";
import { drawnInput } from "@earendil-works/pi-roam/v1/harness";
import {
  type AssistantMessage,
  chord,
  defineExtension,
  defineTask,
  type EntryRecord,
  type Extension,
  GenerationTask,
  hook,
  type HookApi,
  hookTask,
  LiveDoc,
  UserEntry,
  type YieldDecision,
} from "@earendil-works/pi-roam/v1/worker";
import { ActEntry, type Ended, Surface } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

const CORRECTION = "Error: the person did not get that answer. Answer only on this surface.";

/** What Exo's turns end with, for every conversation of `session`. */
export function endingExtension(session: () => SessionId): Extension {
  const Settle = settleTask(session);
  return defineExtension({
    name: surfacesPlugin.id("ending"),
    tasks: [Settle],
    hooks: [
      hook(GenerationTask, {
        onYield: async (answer, api, context) => {
          const text = wordsOf(answer);
          if (text.trim() === "") return undefined;
          const { round, causes, told } = await roundOf(api, context);
          if (round === undefined || causes.length === 0) return undefined;
          return { kind: "tasks", tasks: [hookTask(Settle, { ended: { round, causes, text }, told })] };
        },
      }),
    ],
  });
}

/** How long the words wait to be sent again to a server that is away. */
const AGAIN_MS = 1_000;

/**
 * Has the server keep the words, then lets the ending stand or sends Exo back. A task that sleeps while the server is away, so
 * neither the worker's end nor the server's loses them.
 */
function settleTask(session: () => SessionId) {
  return defineTask<{ ended: Ended; told: boolean }, { phase: "settle" }, YieldDecision>({
    name: surfacesPlugin.id("ending"),
    version: 1,
    initial: () => ({ phase: "settle" }),
    phases: {
      settle: async ({ input: { ended, told } }, runtime, context) => {
        try {
          await chord(async (ctx) => (await ctx.get(Surface, { session: session() })).ended(ended, ctx), context);
        } catch (error) {
          if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
          await runtime.sleepUntil(runtime.now() + AGAIN_MS, { phase: "settle" }, context);
          return;
        }
        const result: YieldDecision = told ? {} : { continue: CORRECTION };
        await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result } }), context);
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** Whether a call failed because the server, or this worker's link to it, is going or gone: not a refusal, which stays one. */
const isAway = (error: unknown): boolean =>
  isChordError(error, "unavailable") || isChordError(error, "released") || isChordError(error, "aborted") || isChordError(error, "not_ready");

/** The round under way: its name, the acts it answers, and whether Exo was sent back in it already. */
async function roundOf(api: HookApi, context: Context): Promise<{ round?: number; causes: CauseId[]; told: boolean }> {
  const round = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  const causes: CauseId[] = [];
  let told = false;
  if (round === undefined) return { causes, told };
  const range = { minEntryId: round, order: "ascending" } as const;
  let page = await api.entries(range, 100, undefined, context);
  for (;;) {
    for (const entry of page.items) {
      // Cast: only dispatch.ts writes this kind, always with its cause.
      if (entry.kind === ActEntry.kind) causes.push((drawnInput(entry)?.data as { cause: CauseId }).cause);
      told ||= isCorrection(entry);
    }
    if (page.next === undefined) return { round, causes, told };
    page = await api.entries(range, 100, page.next, context);
  }
}

/** Pi Roam places a hook's words, and nobody else's, as a `UserEntry`. */
const isCorrection = (entry: EntryRecord): boolean =>
  entry.kind === UserEntry.kind && entry.model?.[0]?.role === "user" && entry.model[0].content === CORRECTION;

const wordsOf = ({ content }: AssistantMessage): string =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
