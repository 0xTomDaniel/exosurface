// How a turn of Exo's ends, on the session's worker. The person sees only the surface, so words Exo ends with outside it go
// back to Exo once, in the same turn, whatever it drew before them, with the acts that have no answer yet; when it replied to
// every comment it was asked and nothing else, they are nothing more to tell. That it was told is read from the transcript,
// which Pi Roam saves in one step with telling it, so a worker that starts again tells it no second time. The words go to the
// server first, which keeps them until Exo answers on the surface. Pi Roam takes no correction while another input waits: that turn ends, and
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
  type ToolExecutionApi,
  UserEntry,
  type YieldDecision,
} from "@earendil-works/pi-roam/v1/worker";
import { ActEntry, type Ended, type OpenAct, SurfaceActs } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** Every correction begins so, and what follows names the acts that are open. */
const CORRECTION = "Error: the person did not get that answer. Answer only on this surface: put just the answer itself there, nothing about the press, the message or this error. Then end the turn without any words. Not answered yet: ";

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

/** How long the words wait to be sent again to a server that is away or could not save them. */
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
        let kept = false;
        let open: readonly OpenAct[] | null = null;
        try {
          ({ kept, open } = await chord(async (ctx) => (await ctx.get(SurfaceActs, { session: session() })).ended(ended, ctx), context));
        } catch (error) {
          if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
        }
        if (!kept) {
          await runtime.sleepUntil(runtime.now() + AGAIN_MS, { phase: "settle" }, context);
          return;
        }
        const result: YieldDecision = told || open === null ? {} : { continue: CORRECTION + JSON.stringify(open) };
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

type Entries = Awaited<ReturnType<HookApi["entries"]>>;
/** Every entry of a round so far, oldest first; `pageAt` reads a page of them. */
async function* entriesOf(pageAt: (next: Entries["next"]) => Promise<Entries>): AsyncGenerator<EntryRecord> {
  for (let page = await pageAt(undefined); ; page = await pageAt(page.next)) {
    yield* page.items;
    if (page.next === undefined) return;
  }
}
/** The act an entry is, if it is one. Cast: only dispatch.ts writes this kind, always with its cause. */
const causeOf = (entry: EntryRecord): CauseId | undefined =>
  entry.kind === ActEntry.kind ? (drawnInput(entry)?.data as { cause: CauseId }).cause : undefined;

/** The round under way: its name, the acts it answers, and whether Exo was sent back in it already. */
async function roundOf(api: HookApi, context: Context): Promise<{ round?: number; causes: CauseId[]; told: boolean }> {
  const round = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  const causes: CauseId[] = [];
  let told = false;
  if (round === undefined) return { causes, told };
  for await (const entry of entriesOf((next) => api.entries({ minEntryId: round, order: "ascending" }, 100, next, context))) {
    const cause = causeOf(entry);
    if (cause !== undefined) causes.push(cause);
    told ||= isCorrection(entry);
  }
  return { round, causes, told };
}

/**
 * The round a tool is called in, and the act its changes name. An operation names one act, and a round can answer several:
 * the first, since it stays the same however the round goes on, so every change of a round names the same one. The others are
 * found by the round, which each operation names too.
 */
export async function roundIn(api: ToolExecutionApi, context: Context): Promise<{ readonly round: number; readonly cause?: CauseId } | undefined> {
  const { conversationId } = api;
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first;
  if (round === undefined) return undefined;
  const pageAt = (next: Entries["next"]) =>
    api.commit((tx) => tx.scanEntries({ conversationId, minEntryId: round, order: "ascending" }, 100, next), context);
  for await (const entry of entriesOf(pageAt)) {
    const cause = causeOf(entry);
    if (cause !== undefined) return { round, cause };
  }
  return { round };
}

/** Pi Roam places a hook's words, and nobody else's, as a `UserEntry`. */
const isCorrection = (entry: EntryRecord): boolean =>
  entry.kind === UserEntry.kind && entry.model?.[0]?.role === "user" && typeof entry.model[0].content === "string" && entry.model[0].content.startsWith(CORRECTION);

const wordsOf = ({ content }: AssistantMessage): string =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
