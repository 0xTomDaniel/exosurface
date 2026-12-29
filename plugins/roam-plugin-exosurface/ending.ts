// How a turn of Exo's begins and ends, on the session's worker, which tells the server for the live report. The person sees
// only the surface, so words Exo ends with outside it go back to Exo once, in the same turn, whatever it drew before them,
// with the acts that have no answer yet; when it replied to every comment it was asked and nothing else, they are nothing more
// to tell. That it was told is read from the transcript, which Pi Roam saves in one step with telling it, so a worker that
// starts again tells it no second time. The words go to the server first, which keeps them until Exo answers on the surface.
// Pi Roam takes no correction while another input waits: that turn ends, and
// its words stay kept for the visible fallback.
//
// Whoever asked for it, a round that changed the surface leaves one version when it is over (`Seal`).
//
// Only a turn that a person's act on the surface started (dispatch.ts) is judged: a session's own chat, its coding work and
// its subagents end in words as they should.
import { bool, type Context, int, isChordError, type JsonValue, lit, nullable, obj, oneOf, reportError, type SessionId, sleep, type Static, union } from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
  type AssistantMessage,
  chord,
  type Conversation,
  type ConversationId,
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
  type TaskId,
  type ToolExecutionApi,
  type Tx,
  UserEntry,
  type YieldDecision,
} from "@earendil-works/pi-roam/v1/worker";
import { ActEntry, Ended, Over, SurfaceActs } from "./contract.ts";
import { SurfaceDocument } from "./document-contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

/** Every correction begins so, and what follows names the acts that are open. */
const CORRECTION = "Error: the person did not get that answer. Answer only on this surface: put just the answer itself there, nothing about the press, the message or this error. Then end the turn without any words. Not answered yet: ";

const settles = obj({ phase: lit("settle") });
/**
 * What each task here keeps in the session's store while it runs, by its name. A build that starts after a stop goes on from
 * it, also a newer one: README.md, "Before you publish", before you change any of it.
 */
export const KEPT = {
  ending: { input: obj({ ended: Ended, told: bool() }), checkpoint: settles },
  over: { input: Over, checkpoint: settles },
  tell: { input: obj({ told: union([Ended, Over]), after: nullable(int<TaskId>()) }), checkpoint: obj({ phase: oneOf("queue", "tell") }) },
  seal: { input: obj({ round: int() }), checkpoint: union([obj({ phase: lit("wait") }), obj({ phase: lit("seal"), again: int() })]) },
};
type InputOf<Name extends keyof typeof KEPT> = Static<(typeof KEPT)[Name]["input"]>;
type CheckpointOf<Name extends keyof typeof KEPT> = Static<(typeof KEPT)[Name]["checkpoint"]>;

/** What Exo's turns end with, for every conversation of `session`. */
export function endingExtension(session: () => SessionId, seal: ReturnType<typeof sealTask>): Extension {
  /** The newest round whose begin the server has kept. */
  let begun: number | undefined;
  /** What is told outside a task, one after the other. */
  let telling: Promise<unknown> = Promise.resolve();

  /** Tells the words or the end of a turn until kept, each after the one before. Pi Roam saves it, stays up for it and holds no turn for it. */
  const Tell = defineTask<InputOf<"tell">, CheckpointOf<"tell">, null>({
    name: TELL,
    version: 1,
    initial: ({ after }) => ({ phase: after === null ? "tell" : "queue" }),
    phases: {
      queue: ({ input: { after } }, runtime, context) =>
        runtime.commit(() => ({ status: "waiting", checkpoint: { phase: "tell" }, on: after === null ? [] : [after], policy: "allSettled" }), context),
      tell: async ({ input: { told } }, runtime, context) => {
        await telling;
        const answer = await tell(session(), (acts, ctx) => ("text" in told ? acts.ended(told, ctx) : acts.over(told, ctx)), context);
        if (answer?.kept !== true) await runtime.sleepUntil(runtime.now() + AGAIN_MS, { phase: "tell" }, context);
        else await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context);
      },
    },
    abort,
  });
  const tellLater = async (tx: Tx, conversationId: ConversationId, told: Told): Promise<void> => {
    const [before] = (await tx.scanTasks({ conversationId, kind: TELL, order: "descending" }, 1)).items;
    await tx.createTask(Tell, { told, after: before?.id ?? null }, { conversationId, ownership: { kind: "conversation" }, background: true });
  };

  /** A task a turn that answered ends with; `settle` gives nothing while the server is away, and is asked again. */
  const lastOf = <Input extends JsonValue>(name: "ending" | "over", settle: (input: Input, context: Context) => Promise<{ later?: Told; result: YieldDecision } | undefined>) =>
    defineTask<Input, Static<typeof settles>, YieldDecision>({
      name: surfacesPlugin.id(name),
      version: 1,
      initial: () => ({ phase: "settle" }),
      phases: {
        settle: async ({ input }, runtime, context) => {
          const settled = await settle(input, context);
          if (settled === undefined) await runtime.sleepUntil(runtime.now() + AGAIN_MS, { phase: "settle" }, context);
          else await runtime.commit(async (tx) => {
            if (settled.later) await tellLater(tx, runtime.conversationId, settled.later);
            return { status: "terminal", outcome: { status: "completed", result: settled.result } };
          }, context);
        },
      },
      abort,
    });
  /** Tells the words a turn ends with and sends Exo back once. */
  const Settle = lastOf("ending", async ({ ended, told }: InputOf<"ending">, context) => {
    const late = sleep(HOLDS_MS, context).then(() => ({ kept: false, open: null }) as const);
    const answer = await Promise.race([tell(session(), (acts, ctx) => acts.ended(ended, ctx), context), late]);
    return answer && { ...(!answer.kept && { later: ended }), result: told || answer.open === null ? {} : { continue: CORRECTION + JSON.stringify(answer.open) } };
  });
  /** Hands the end over. The next turn needs the server for its model and breaks when it is just closing, so it waits a moment. */
  const Close = lastOf("over", async (over: InputOf<"over">, context) => {
    const late = sleep(HOLDS_MS, context).then(() => ({ kept: false }));
    if ((await Promise.race([tell(session(), () => Promise.resolve({ kept: true }), context), late])) === undefined) await late;
    return { later: over, result: {} };
  });
  return defineExtension({
    name: surfacesPlugin.id("ending"),
    tasks: [Settle, Close, Tell, seal],
    hooks: [
      hook(GenerationTask, {
        // Told at each request until it is kept. Exo waits for none of it, and the end counts without it.
        beforeRequest: async (_request, api, context) => {
          const { round, causes } = await roundOf(api, context);
          if (round === undefined || causes.length === 0 || begun === round) return undefined;
          telling = telling.then(async () => {
            if (begun !== round && (await tell(session(), (acts, ctx) => acts.began({ causes }, ctx), context))?.kept === true) begun = round;
          }).catch(untold("begin", context));
          return undefined;
        },
        // A task sees to the end of a turn that answered, so a stop of the server or the worker does not lose it.
        afterRun: async ({ first: round, last }, api, context) => {
          const causes = await causesIn(api, round, last, context);
          return causes.length === 0 ? undefined : { tasks: [hookTask(Close, { round, causes, how: "ended" })] };
        },
        // Pi Roam starts no task when a turn was stopped or broke: this is told for as long as the worker lives, then by `tellBroken`.
        onRunEnd: async (end, api, context) => {
          const { first: round, last } = end;
          const reason = end.kind === "answered" ? end.cut : end.reason;
          if (reason === undefined || round === undefined) return;
          const causes = await causesIn(api, round, last, context);
          if (causes.length === 0) return;
          const how = howOf(reason);
          telling = telling.then(async () => {
            while ((await tell(session(), (acts, ctx) => acts.over({ round, causes, how }, ctx), context))?.kept !== true) await sleep(AGAIN_MS, context);
          }).catch(untold("end", context));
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

const howOf = (reason: string): Over["how"] => (reason === "aborted" || reason === "reset" ? "stopped" : "broke");
/**
 * Tells how the last turn ended if it was stopped or broke, from what Pi Roam keeps of it until another begins: the worker
 * that saw the end may be gone with it untold, as when the server closed. Told again it changes nothing. `kept`: nothing is left to tell.
 */
export async function tellBroken(session: SessionId, conversation: Conversation, context: ActsCtx): Promise<{ kept: boolean; broke: boolean }> {
  const last = await conversation.commit(async (tx) => {
    const { run, runFailure } = await tx.doc(LiveDoc, conversation.id);
    if (run !== undefined || runFailure?.first === undefined) return undefined;
    const { first: round, reason } = runFailure;
    // In the same step: an act that comes after it is of another turn.
    const entries: HookApi["entries"] = (range, limit, next) => tx.scanEntries({ ...range, conversationId: conversation.id }, limit, next);
    return { round, how: howOf(reason), causes: await causesIn({ entries }, round, undefined, context) };
  }, context);
  const kept = last === undefined || last.causes.length === 0 || (await (await actsOf(session, context)).over(last, context)).kept;
  return { kept, broke: last?.how === "broke" };
}

/** The acts that the turn under way answers: none without one, or when it has an input that is not the plugin's. A turn that was not taken up again yet stays so. */
export const underWay = (durable: Pick<Conversation, "commit">, conversationId: ConversationId, context: Context): Promise<CauseId[]> =>
  durable.commit(async (tx) => {
    const { run } = await tx.doc(LiveDoc, conversationId);
    if (run?.first === undefined) return [];
    const range = { conversationId, minEntryId: run.first, order: "ascending" } as const;
    const causes: CauseId[] = [];
    for await (const entry of entriesOf((next) => tx.scanEntries(range, 100, next))) {
      const [cause, author] = [causeOf(entry), inputAuthor(entry)];
      if (cause !== undefined) causes.push(cause);
      else if (author !== undefined && !(author.kind === "plugin" && author.plugin === surfacesPlugin.name)) return [];
    }
    return causes;
  }, context);

/**
 * Has the version of a round made once Pi Roam has the round over, however it ended. Pi Roam tells a hook of a turn that was
 * stopped or broke only while that very worker lives, so this is saved before the round's first change goes out and waits on
 * the task that carries the round: a worker or a server that starts again goes on waiting. In the background it keeps no
 * worker up, shows nobody Exo at work and is not reached by Stop. When `watch` (dispatch.ts) gives a round's worker up for
 * good, the round stays open in Pi Roam; the next act stops it, and its version is made then.
 */
export const sealTask = (session: () => SessionId) => defineTask<InputOf<"seal">, CheckpointOf<"seal">, null>({
  name: SEAL,
  version: 1,
  initial: () => ({ phase: "wait" }),
  phases: {
    wait: ({ input: { round } }, runtime, context) =>
      runtime.commit(async (tx) => {
        const { run } = await tx.doc(LiveDoc, runtime.conversationId);
        // Each request of a round has a task of its own, which hands the round on to the next.
        return run?.first === round
          ? { status: "waiting", checkpoint: { phase: "wait" }, on: [run.taskId], policy: "allSettled" }
          : { status: "running", checkpoint: { phase: "seal", again: AGAIN_MS } };
      }, context),
    seal: async ({ input: { round }, state: { checkpoint: { again } } }, runtime, context) => {
      if (await isSealed(session(), round, context)) await runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: null } }), context);
      else await runtime.sleepUntil(runtime.now() + again, { phase: "seal", again: Math.min(again * 2, LONGEST_MS) }, context);
    },
  },
  abort,
});
/** Keeps the seal of the round a tool is about to change the surface in: one, however many changes. A round that goes on after its end gets another. */
export const keepSeal = (seal: ReturnType<typeof sealTask>, round: number, api: ToolExecutionApi, context: Context): Promise<void> =>
  api.commit(async (tx) => {
    const { conversationId } = api;
    const [last] = (await tx.scanTasks({ conversationId, kind: SEAL, order: "descending" }, 1)).items;
    // Casts: only the task above has this kind.
    const waits = last !== undefined && (last.input as { round: number }).round === round && "checkpoint" in last.state && (last.state.checkpoint as { phase: string }).phase === "wait";
    if (!waits) await tx.createTask(seal, { round }, { conversationId, ownership: { kind: "conversation" }, background: true });
  }, context);
/** Whether nothing is left to do for the round's version: it is made, none is due, or none can ever be. Else it is to be asked again. */
async function isSealed(session: SessionId, round: number, context: Context): Promise<boolean> {
  try {
    const told = await chord(async (ctx) => (await ctx.get(SurfaceDocument, { session })).endRound({ round }, ctx), context);
    if (told.ok) return true;
    if (told.code === "busy") return false;
    reportError("exosurface: a round of Exo's leaves no version", new Error(told.say), context);
    return true;
  } catch (error) {
    if (context.abortSignal?.aborted === true) throw error;
    // Pi Roam's no to the session itself stays one; the server away, or a save the disk refused, may pass.
    if (!isAway(error)) reportError("exosurface: the version of a round of Exo's was not made", error, context);
    return isChordError(error, "forbidden") || isChordError(error, "invalid") || isChordError(error, "gone");
  }
}

/** How long it waits to tell again a server that is away or could not save it. */
const AGAIN_MS = 1_000;
/** The longest the next turn waits for a server that is there: past it the words and the end are told later, without a correction. */
const HOLDS_MS = 2_000;
/** The longest it waits between two tries for a version. */
const LONGEST_MS = 60_000;
const TELL = surfacesPlugin.id("tell");
const SEAL = surfacesPlugin.id("seal");
/** What is told of a turn that is over. */
type Told = Ended | Over;
/** A task here that is stopped has nothing to clear away. */
const abort = async (_task: unknown, runtime: { commit(decide: () => { status: "terminal"; outcome: { status: "aborted" } }, context: Context): Promise<unknown> }, context: Context): Promise<void> => {
  await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
};

/** Reports what could not be told, unless the request was over before the server answered or the worker is closing. */
const untold = (what: "begin" | "end", context: Context) => (error: unknown): void => {
  if (context.abortSignal?.aborted !== true) reportError(`exosurface: the ${what} of a turn was not told`, error);
};

type ActsCtx = Parameters<Parameters<typeof chord>[0]>[0];
type Acts = Awaited<ReturnType<typeof actsOf>>;
const actsOf = (session: SessionId, ctx: ActsCtx) => ctx.get(SurfaceActs, { session });
/** The server's answer, not `kept` when it was busy; none when it is away. In both it is to be told again. A refusal throws. */
async function tell<Told extends { kept: boolean }>(session: SessionId, send: (acts: Acts, ctx: ActsCtx) => Promise<Told>, context: Context): Promise<Told | undefined> {
  try {
    return await chord(async (ctx) => send(await actsOf(session, ctx), ctx), context);
  } catch (error) {
    if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
    return undefined;
  }
}

/** Whether a call failed because the server, or this worker's link to it, is going or gone: not a refusal, which stays one. */
const isAway = (error: unknown): boolean =>
  isChordError(error, "unavailable") || isChordError(error, "released") || isChordError(error, "aborted") || isChordError(error, "not_ready");

type Entries = Awaited<ReturnType<HookApi["entries"]>>;
/** Every entry of a round so far, oldest first; `pageAt` reads a page of them. */
export async function* entriesOf(pageAt: (next: Entries["next"]) => Promise<Entries>): AsyncGenerator<EntryRecord> {
  for (let page = await pageAt(undefined); ; page = await pageAt(page.next)) {
    yield* page.items;
    if (page.next === undefined) return;
  }
}
/** The act an entry is, if it is one. Cast: only dispatch.ts writes this kind, always with its cause. */
export const causeOf = (entry: EntryRecord): CauseId | undefined =>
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
 * Whether someone asked for the round under way; undefined when Pi Roam names no round. Only one with a finished change in it,
 * which the plugin sends (dispatch.ts), and no input that counts as asked is not. Such an input is mostly the round's first
 * entry, so that is read alone, and nothing after the first of them.
 */
export async function isAskedFor(api: HookApi, context: Context): Promise<boolean | undefined> {
  const round = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  if (round === undefined) return undefined;
  let hasLook = false;
  for await (const entry of entriesOf((next) => api.entries({ minEntryId: round, order: "ascending" }, next === undefined ? 1 : 100, next, context))) {
    const author = inputAuthor(entry);
    if (author !== undefined && countsAsAsked(author)) return true;
    hasLook ||= author?.kind === "plugin" && causeOf(entry) !== undefined;
  }
  return !hasLook;
}
/**
 * A person; a subagent's report, as a turn nobody asked for starts none and gives none work; and the main agent's words to a
 * subagent, whose conversation no finished change comes into.
 */
const countsAsAsked = (author: NonNullable<ReturnType<typeof inputAuthor>>): boolean =>
  author.kind === "person" || author.kind === "subagent" || (author.kind === "conversation" && author.main === true);

/**
 * The round a tool is called in, and the acts it answers so far. A change names one of them: `cause`, the first, unless Exo
 * says which; the first stays the same however the round goes on.
 */
export async function roundIn(api: ToolExecutionApi, context: Context): Promise<{ readonly round: number; readonly cause?: CauseId; readonly causes: CauseId[] } | undefined> {
  const { conversationId } = api;
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first;
  if (round === undefined) return undefined;
  const pageAt = (next: Entries["next"]) =>
    api.commit((tx) => tx.scanEntries({ conversationId, minEntryId: round, order: "ascending" }, 100, next), context);
  const causes: CauseId[] = [];
  for await (const entry of entriesOf(pageAt)) {
    const cause = causeOf(entry);
    if (cause !== undefined) causes.push(cause);
  }
  const [cause] = causes;
  return { round, ...(cause !== undefined && { cause }), causes };
}

/** Pi Roam places a hook's words, and nobody else's, as a `UserEntry`. */
const isCorrection = (entry: EntryRecord): boolean =>
  entry.kind === UserEntry.kind && entry.model?.[0]?.role === "user" && typeof entry.model[0].content === "string" && entry.model[0].content.startsWith(CORRECTION);

const wordsOf = ({ content }: AssistantMessage): string =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
