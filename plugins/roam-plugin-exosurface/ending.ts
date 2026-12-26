// How a turn of Exo's ends, on the session's worker. The person sees only the surface, so words Exo ends with outside it go
// back to Exo once, in the same turn, unless it changed the surface in that turn: then its answer is there. That it was told is
// read from the transcript, which Pi Roam saves in one step with telling it, so a worker that starts again tells it no second
// time. The words go to the server first, which keeps them until Exo answers on the surface. Pi Roam takes no correction while
// another input waits: that turn ends, and its words stay kept for the visible fallback.
//
// Only a turn that a person's act on the surface started (dispatch.ts) is judged: a session's own chat, its coding work and
// its subagents end in words as they should.
import type { Context, SessionId } from "@earendil-works/pi-roam/v1";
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
          const { turn, causes, told } = await turnOf(api, context);
          if (turn === undefined || causes.length === 0) return undefined;
          return { kind: "tasks", tasks: [hookTask(Settle, { ended: { turn, causes, text }, told })] };
        },
      }),
    ],
  });
}

/** Has the server keep the words, then lets the ending stand or sends Exo back. A task, so a worker's end does not lose it. */
function settleTask(session: () => SessionId) {
  return defineTask<{ ended: Ended; told: boolean }, { phase: "settle" }, YieldDecision>({
    name: surfacesPlugin.id("ending"),
    version: 1,
    initial: () => ({ phase: "settle" }),
    phases: {
      settle: async ({ input: { ended, told } }, runtime, context) => {
        const { onSurface } = await chord(
          async (ctx) => (await ctx.get(Surface, { session: session() })).ended(ended, ctx),
          context,
        );
        const result: YieldDecision = onSurface || told ? {} : { continue: CORRECTION };
        await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result } }), context);
      },
    },
    abort: (_task, runtime, context) =>
      runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
  });
}

/** The turn under way: its name, the acts it answers, and whether Exo was sent back in it already. */
async function turnOf(api: HookApi, context: Context): Promise<{ turn?: number; causes: CauseId[]; told: boolean }> {
  const turn = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  const causes: CauseId[] = [];
  let told = false;
  if (turn === undefined) return { causes, told };
  const range = { minEntryId: turn, order: "ascending" } as const;
  let page = await api.entries(range, 100, undefined, context);
  for (;;) {
    for (const entry of page.items) {
      // Cast: only dispatch.ts writes this kind, always with its cause.
      if (entry.kind === ActEntry.kind) causes.push((drawnInput(entry)?.data as { cause: CauseId }).cause);
      told ||= isCorrection(entry);
    }
    if (page.next === undefined) return { turn, causes, told };
    page = await api.entries(range, 100, page.next, context);
  }
}

/** Pi Roam places a hook's words, and nobody else's, as a `UserEntry`. */
const isCorrection = (entry: EntryRecord): boolean =>
  entry.kind === UserEntry.kind && entry.model?.[0]?.role === "user" && entry.model[0].content === CORRECTION;

const wordsOf = ({ content }: AssistantMessage): string =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
