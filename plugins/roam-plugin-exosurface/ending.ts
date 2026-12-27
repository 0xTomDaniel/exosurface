// How a turn of Exo's begins and ends, on the session's worker, which tells the server for the live report. The person sees
// only the surface, so words Exo ends with outside it go back to Exo once, in the same turn, whatever it drew before them,
// with the acts that have no answer yet; when it replied to every comment it was asked and nothing else, they are nothing more
// to tell. That it was told is read from the transcript, which Pi Roam saves in one step with telling it, so a worker that
// starts again tells it no second time. The words go to the server first, which keeps them until Exo answers on the surface.
// Pi Roam takes no correction while another input waits: that turn ends, and
// its words stay kept for the visible fallback.
//
// Only a turn that a person's act on the surface started (dispatch.ts) is judged: a session's own chat, its coding work and
// its subagents end in words as they should.
import { type Context, isChordError, type JsonValue, reportError, type SessionId, sleep } from "@earendil-works/pi-roam/v1";
import { drawnInput } from "@earendil-works/pi-roam/v1/harness";
import {
  type AssistantMessage,
  chord,
  defineExtension,
  defineTask,
  type EntryId,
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
import { ActEntry, type Ended, type Over, SurfaceActs } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** Every correction begins so, and what follows names the acts that are open. */
const CORRECTION = "Error: the person did not get that answer. Answer only on this surface: put just the answer itself there, nothing about the press, the message or this error. Then end the turn without any words. Not answered yet: ";

/** What Exo's turns end with, for every conversation of `session`. */
export function endingExtension(session: () => SessionId): Extension {
  const Settle = tellingTask("ending", session, (acts, { ended }: { ended: Ended; told: boolean }, ctx) => acts.ended(ended, ctx),
    ({ told }, { open }) => (told || open === null ? {} : { continue: CORRECTION + JSON.stringify(open) }));
  const Close = tellingTask("over", session, (acts, over: Over, ctx) => acts.over(over, ctx), () => ({}));
  /** The newest round whose begin the server has kept. */
  let begun: number | undefined;
  /** What is told outside a task, one after the other. */
  let telling: Promise<unknown> = Promise.resolve();
  return defineExtension({
    name: surfacesPlugin.id("ending"),
    tasks: [Settle, Close],
    hooks: [
      hook(GenerationTask, {
        // Told at each request until it is kept. Exo waits for none of it, and the end counts without it.
        beforeRequest: async (_request, api, context) => {
          const { round, causes } = await roundOf(api, context);
          if (round === undefined || causes.length === 0 || begun === round) return undefined;
          telling = telling.then(async () => {
            if (begun !== round && (await tell(session(), (acts, ctx) => acts.began({ causes }, ctx), context)) !== undefined) begun = round;
          }).catch((error: unknown) => { reportError("exosurface: the begin of a turn was not told", error); });
          return undefined;
        },
        // A task tells the end of a turn that answered, so a stop of the server or the worker does not lose it.
        afterRun: async ({ first: round, last }, api, context) => {
          const causes = await causesIn(api, round, last, context);
          return causes.length === 0 ? undefined : { tasks: [hookTask(Close, { round, causes, how: "ended" })] };
        },
        // Pi Roam starts no task when a turn was stopped or broke: this is told for as long as the worker lives.
        onRunEnd: async (end, api, context) => {
          const { first: round, last } = end;
          const reason = end.kind === "answered" ? end.cut : end.reason;
          if (reason === undefined || round === undefined) return;
          const causes = await causesIn(api, round, last, context);
          if (causes.length === 0) return;
          const how = reason === "aborted" || reason === "reset" ? "stopped" : "broke";
          telling = telling.then(async () => {
            while ((await tell(session(), (acts, ctx) => acts.over({ round, causes, how }, ctx), context)) === undefined) await sleep(AGAIN_MS, context);
          }).catch((error: unknown) => { reportError("exosurface: the end of a turn was not told", error); });
        },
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

/** How long it waits to tell again a server that is away or could not save it. */
const AGAIN_MS = 1_000;

type ActsCtx = Parameters<Parameters<typeof chord>[0]>[0];
type Acts = Awaited<ReturnType<typeof actsOf>>;
const actsOf = (session: SessionId, ctx: ActsCtx) => ctx.get(SurfaceActs, { session });
/** The server's answer once it kept it; none when it is away or busy, and then it is to be told again. A refusal throws. */
async function tell<Told extends { kept: boolean }>(session: SessionId, send: (acts: Acts, ctx: ActsCtx) => Promise<Told>, context: Context): Promise<Told | undefined> {
  try {
    const told = await chord(async (ctx) => send(await actsOf(session, ctx), ctx), context);
    return told.kept ? told : undefined;
  } catch (error) {
    if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
    return undefined;
  }
}

/**
 * A task that tells the server something of a turn until it is kept, then ends with what `then` gives. It sleeps while the
 * server is away, so neither the worker's end nor the server's loses it.
 */
function tellingTask<Input extends JsonValue, Told extends { kept: boolean }>(
  name: string,
  session: () => SessionId,
  send: (acts: Acts, input: Input, ctx: ActsCtx) => Promise<Told>,
  then: (input: Input, told: Told) => YieldDecision,
) {
  return defineTask<Input, { phase: "settle" }, YieldDecision>({
    name: surfacesPlugin.id(name),
    version: 1,
    initial: () => ({ phase: "settle" }),
    phases: {
      settle: async ({ input }, runtime, context) => {
        const told = await tell(session(), (acts, ctx) => send(acts, input, ctx), context);
        if (told === undefined) {
          await runtime.sleepUntil(runtime.now() + AGAIN_MS, { phase: "settle" }, context);
          return;
        }
        await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: then(input, told) } }), context);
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

/** The acts a round that is over answered. */
async function causesIn(api: Pick<HookApi, "entries">, first: EntryId, last: EntryId | undefined, context: Context): Promise<CauseId[]> {
  const causes: CauseId[] = [];
  const range = { minEntryId: first, ...(last !== undefined && { maxEntryId: last }), order: "ascending" } as const;
  for await (const entry of entriesOf((next) => api.entries(range, 100, next, context))) {
    const cause = causeOf(entry);
    if (cause !== undefined) causes.push(cause);
  }
  return causes;
}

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
