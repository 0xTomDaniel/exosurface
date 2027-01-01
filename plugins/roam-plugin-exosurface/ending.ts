// How a turn of Exo's begins and ends, on the session's worker, which tells the server for the live report. The person sees
// only the surface, so words Exo ends with outside it go back to Exo once, in the same turn, whatever it drew before them,
// with the acts that have no answer yet; when it replied to every comment it was asked and nothing else, they are nothing more
// to tell. In a turn of finished edits alone nobody asked: its words go back once too, but none are kept, and silence is right.
// That it was told is read from the transcript, which Pi Roam saves in one step with telling it, so a worker that starts again
// tells it no second time. The words go to the server first, which keeps them until Exo answers on the surface.
// Pi Roam takes no correction while another input waits: that turn ends, and
// its words stay kept for the visible fallback.
//
// Whoever asked for it, a round that changed the surface leaves one version when it is over (`Seal`).
//
// A turn that goes on by itself, as when a helper of Exo's reports, is for the acts the helper was sent for (asked-for.ts): one
// answer settles a report, whichever of its acts it is for. With no act behind it nobody asked. A session's own chat, its coding
// work and its subagents end in words as they should.
import { bool, type Context, int, isChordError, type JsonValue, lit, nullable, obj, oneOf, reportError, type SessionId, sleep, type Static, union, withCancel } from "@earendil-works/pi-roam/v1";
import { inputAuthor, inputDraft } from "@earendil-works/pi-roam/v1/harness";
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
  type Harness,
  hook,
  type HookApi,
  hookTask,
  InboxDoc,
  LiveDoc,
  type TaskId,
  type ToolExecutionApi,
  type Tx,
  UserEntry,
  type YieldDecision,
} from "@earendil-works/pi-roam/v1/worker";
import { askedFor, type AskedFor, causeOf, entriesOf } from "./asked-for.ts";
import { Ended, Over, type Standing, SurfaceActs } from "./contract.ts";
import { SurfaceDocument } from "./document-contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { KeptFromExo } from "./home/stays/contract.ts";
import { surfacesPlugin } from "./plugin.ts";
import { SurfaceModel } from "./way-back/contract.ts";

/** What words come back with when someone asked for an answer; what follows names the acts that are open. */
const CORRECTION = "Error: the person did not get that answer. Answer only on this surface: put just the answer itself there, nothing about the press, the message or this error. Then end the turn without any words. Not answered yet: ";
/** What they come back with when only finished edits are in the turn, or no act is behind it: to say nothing is right too. */
const UNASKED = "Nobody asked for an answer in this turn, and the person sees only this surface. If they would miss these words, put them there; if not, end the turn without any words.";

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
export function endingExtension(session: () => SessionId, main: () => ConversationId | undefined, seal: ReturnType<typeof sealTask>): Extension {
  /** The newest round whose begin the server has kept, with the number of its acts: one that goes on after its end may get more. */
  let begun: string | undefined;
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
    const isNoAct = ended.causes.length === 0;
    const answer = await Promise.race([tell(session(), (acts, ctx) => (isNoAct ? unaskedOn(session(), ctx) : acts.ended(ended, ctx)), context), late]);
    return answer && { ...(!answer.kept && !isNoAct && { later: ended }), result: told || answer.open === null ? {} : { continue: answer.open === "unasked" ? UNASKED : CORRECTION + JSON.stringify(answer.open) } };
  });
  /** Hands the end over. The next turn needs the server for its model and breaks when it is just closing, so it waits a moment. */
  const Close = lastOf("over", async (over: InputOf<"over">, context) => {
    const late = sleep(HOLDS_MS, context).then(() => ({ kept: false }));
    if ((await Promise.race([tell(session(), () => Promise.resolve({ kept: true }), context), late])) === undefined) await late;
    return { later: over, result: {} };
  });
  /** What a turn is for; a helper's own conversation is for no act. */
  const behind = (api: Pick<HookApi, "conversationId" | "entries">, round: EntryId, last: EntryId | undefined, context: Context): Promise<AskedFor> =>
    api.conversationId === main() ? askedFor((range, next) => api.entries(range, 100, next, context), round, last) : Promise.resolve({ asked: [], late: [], isInChat: false, isUnasked: false });
  /** The same of a turn that is over, in whichever conversation. */
  const actsIn = async (api: Pick<HookApi, "entries">, round: EntryId, last: EntryId | undefined, context: Context): Promise<CauseId[][]> =>
    actsOfTurn(await askedFor((range, next) => api.entries(range, 100, next, context), round, last));
  /** The acts a turn's words are for, one for each report. Not told in time it is the first that asked: the turn waits for no more. */
  const owed = async (asked: AskedFor["asked"], context: Context): Promise<CauseId[]> => {
    const late = sleep(HOLDS_MS, context).then(() => undefined);
    const told = tell(session(), async (acts, ctx) => ({ kept: true, ...(await acts.owed({ asked: asked.map((one) => (typeof one === "string" ? one : [...one])) }, ctx)) }), context);
    return (await Promise.race([told, late]))?.causes ?? [...new Set(asked.flatMap((one) => (typeof one === "string" ? one : one.slice(0, 1))))];
  };
  return defineExtension({
    name: surfacesPlugin.id("ending"),
    tasks: [Settle, Close, Tell, seal],
    hooks: [
      hook(GenerationTask, {
        // Told at each request until it is kept. Exo waits for none of it, and the end counts without it.
        beforeRequest: async (_request, api, context) => {
          const { round, causes } = await roundOf(api, context);
          const now = `${String(round)} ${String(causes.length)}`;
          if (round === undefined || causes.length === 0 || begun === now) return undefined;
          telling = telling.then(async () => {
            if (begun !== now && (await tell(session(), (acts, ctx) => acts.began({ causes }, ctx), context))?.kept === true) begun = now;
          }).catch(untold("begin", context));
          return undefined;
        },
        // A task sees to the end of a turn that answered, so a stop of the server or the worker does not lose it.
        afterRun: async ({ first: round, last }, api, context) => {
          const its = await actsIn(api, round, last, context);
          return its.length === 0 ? undefined : { tasks: its.map((causes) => hookTask(Close, { round, causes, how: "ended" })) };
        },
        // Pi Roam starts no task when a turn was stopped or broke: this is told for as long as the worker lives, then by `tellBroken`.
        onRunEnd: async (end, api, context) => {
          const { first: round, last } = end;
          const reason = end.kind === "answered" ? end.cut : end.reason;
          if (reason === undefined || round === undefined) return;
          const its = await actsIn(api, round, last, context);
          const mayGoOn = end.kind === "unanswered" && api.conversationId === main();
          if (its.length === 0 && !mayGoOn) return;
          const how = howOf(reason);
          telling = telling.then(async () => {
            if (mayGoOn && (await heard((ctx) => goesOn(session(), end, ctx), context))) return;
            for (const causes of its) while ((await tell(session(), (acts, ctx) => acts.over({ round, causes, how }, ctx), context))?.kept !== true) await sleep(AGAIN_MS, context);
          }).catch(untold("end", context));
        },
        onYield: async (answer, api, context) => {
          const text = wordsOf(answer);
          if (text.trim() === "") return undefined;
          const { round, causes, told } = await roundOf(api, context);
          if (round === undefined) return undefined;
          const { asked, late, isInChat, isUnasked } = await behind(api, round, undefined, context);
          // Words to somebody who wrote in the chat itself are not for whom a report goes back to.
          const isLate = late.length > 0 && !isInChat;
          if (!isLate && causes.length === 0 && (told || !isUnasked)) return undefined;
          return { kind: "tasks", tasks: [hookTask(Settle, { ended: { round, causes: isLate ? await owed(asked, context) : causes, text }, told })] };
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
  let failure: Failure | undefined;
  const last = await conversation.commit(async (tx) => {
    const { run, runFailure } = await tx.doc(LiveDoc, conversation.id);
    if (run !== undefined || runFailure?.first === undefined) return undefined;
    const { first: round, reason } = runFailure;
    failure = { ...runFailure };
    // In the same step: an act that comes after it is of another turn.
    const turn = await askedFor((range, next) => tx.scanEntries({ ...range, conversationId: conversation.id }, 100, next), round);
    return { round, how: howOf(reason), its: actsOfTurn(turn), own: ownOf(turn) };
  }, context);
  if (failure !== undefined && !(await wereTold(session, last?.own ?? [], context)) && (await goesOn(session, failure, context))) return { kept: false, broke: false };
  let kept = true;
  if (last !== undefined) for (const causes of last.its) kept = (await (await actsOf(session, context)).over({ round: last.round, how: last.how, causes }, context)).kept && kept;
  return { kept, broke: last?.how === "broke" };
}

/** The acts that a turn is for by itself, without those that its reports go back to. */
const ownOf = ({ asked }: AskedFor): CauseId[] => asked.filter((one) => typeof one === "string");
/**
 * Whether the person was told how each of these acts of a turn ended. Told as failed it stays so, also when the turn could go on by now: only
 * its person asks again. A server that is busy is asked until it knows. Of a turn with no act of its own nobody was told.
 */
async function wereTold(session: SessionId, own: readonly CauseId[], context: ActsCtx): Promise<boolean> {
  if (own.length === 0) return false;
  for (;;) {
    const { kept, open } = await (await actsOf(session, context)).isOpen({ causes: [...own] }, context);
    if (kept) return !open;
    await sleep(AGAIN_MS, context);
  }
}

/** What a turn ends with when its model is why. */
const OF_MODEL: ReadonlySet<string> = new Set(["model_error", "no_model"]);
/** Has the round that ended at `task` go on from there: once, by the id Pi Roam keeps of it. Not when another began since. */
export const wentOn = (conversation: Conversation, task: number, context: Context): Promise<boolean> =>
  conversation.commit(async (tx) => {
    const { run, runFailure } = await tx.doc(LiveDoc, conversation.id);
    const requestId = `${WENT_ON}:${String(task)}`;
    if (run !== undefined || runFailure?.taskId !== task || (await tx.submissionByRequest(conversation.id, requestId)) !== undefined) return false;
    await conversation.admit(tx, { type: "continue", requestId });
    return true;
  }, context);

/**
 * How the request `task` stands: it is `running`; it is the one the last turn `failed` at, which can go on; that turn `wentOn` from it; or it is `over`, and
 * nothing goes on from it, as from one whose acts were told as failed. One that is being ended is waited for.
 */
export async function standingOf(session: SessionId, durable: Pick<Harness, "commit" | "waitForTask">, conversationId: ConversationId, task: number, context: ActsCtx): Promise<Standing> {
  for (;;) {
    const now = await durable.commit(async (tx) => {
      if ((await tx.submissionByRequest(conversationId, `${WENT_ON}:${String(task)}`)) !== undefined) return "wentOn";
      const { run, runFailure } = await tx.doc(LiveDoc, conversationId);
      if (run?.taskId === task) return (await tx.task(task as TaskId))?.abortRequested === true ? "ending" : "running";
      if (run !== undefined || runFailure?.taskId !== task) return "over";
      const { first } = runFailure;
      return first === undefined ? [] : ownOf(await askedFor((range, next) => tx.scanEntries({ ...range, conversationId }, 100, next), first));
    }, context);
    if (typeof now !== "string") return (await wereTold(session, now, context)) ? "over" : "failed";
    if (now !== "ending") return now;
    await durable.waitForTask(task as TaskId, context);
  }
}

/** The round under way and the task of its request, when its model has sent nothing for that; undefined when it sends or has answered, or a tool is at work. */
export const silentIn = async (tx: Pick<Tx, "doc">, conversationId: ConversationId): Promise<{ readonly round: number; readonly task: TaskId } | undefined> => {
  const { run, generation, tools } = await tx.doc(LiveDoc, conversationId);
  return run?.first !== undefined && generation !== undefined && generation.message === undefined && tools === undefined ? { round: run.first, task: run.taskId } : undefined;
};
/** Ends that request alone: the round is then Pi Roam's last failed one, with all that waits behind it. */
export async function endSilent(durable: Pick<Harness, "commit" | "abortTask" | "waitForTask">, conversationId: ConversationId, task: number, ctx: Context): Promise<boolean> {
  // Pi Roam takes the two one after the other with nothing between. An answer that came before them is kept: the first then calls the second off.
  const { context, cancel } = withCancel(ctx);
  const still = durable.commit(async (tx) => {
    const isSilent = (await silentIn(tx, conversationId))?.task === task && (await tx.task(task as TaskId))?.abortRequested !== true;
    if (!isSilent) cancel();
    return isSilent;
  }, ctx);
  const ended = durable.abortTask(task as TaskId, context).then(async (how) => {
    if (how !== "marked") return false;
    // Marked is not over: only then has Pi Roam the round as one that failed, which can go on.
    await durable.waitForTask(task as TaskId, ctx);
    return true;
  }).catch((error: unknown) => {
    if (context.abortSignal?.aborted === true && ctx.abortSignal?.aborted !== true) return false;
    throw error;
  });
  return (await Promise.all([still, ended])).every(Boolean);
}

/** The server's answer to a turn that ended without one: whether it goes on (way-back/). Only of the session's main conversation, and not when Exo or a person began another. */
const goesOn = async (session: SessionId, { taskId: task, first: round, reason, detail }: Failure, ctx: ActsCtx): Promise<boolean> =>
  (OF_MODEL.has(reason) || reason === "aborted") && round !== undefined
    && (await (await ctx.get(SurfaceModel, { session })).failed({ task, round, why: reason === "aborted" ? "ended" : reason === "no_model" ? "none" : "error", detail: detail ?? "" }, ctx)).goesOn;
interface Failure { readonly taskId: TaskId; readonly first?: EntryId; readonly reason: string; readonly detail?: string }

/** Pi Roam starts the acts behind a turn that was stopped or broke only with another input. */
const GO_ON = "The turn before this one broke and is over. Answer only what is new here.";
/** Has Exo go on with what waits behind a turn that is over. Looked at and asked in one step: an act that Pi Roam has begun by then is not waiting. */
export const goOn = (conversation: Conversation, next: CauseId, context: Context): Promise<"asked" | "busy" | "nothing"> =>
  conversation.commit(async (tx) => {
    if ((await tx.doc(LiveDoc, conversation.id)).run !== undefined) return "busy";
    if ((await tx.doc(InboxDoc, conversation.id)).items.length === 0) return "nothing";
    const author = { kind: "plugin", plugin: surfacesPlugin.name, name: "Exosurface" } as const;
    await conversation.admit(tx, { ...inputDraft(author, GO_ON, []), requestId: `${surfacesPlugin.id("go-on")}:${next}`, whenBusy: "reject" });
    return "asked";
  }, context);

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
const WENT_ON = surfacesPlugin.id("went-on");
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
/** What the server says to `ask`, asked again for as long as it is away. */
async function heard<T>(ask: (ctx: ActsCtx) => Promise<T>, context: Context): Promise<T> {
  for (;;) {
    try {
      return await chord(ask, context);
    } catch (error) {
      if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
    }
    await sleep(AGAIN_MS, context);
  }
}
/** The server's answer, not `kept` when it was busy; none when it is away. In both it is to be told again. A refusal throws. */
async function tell<Told extends { kept: boolean }>(session: SessionId, send: (acts: Acts, ctx: ActsCtx) => Promise<Told>, context: Context): Promise<Told | undefined> {
  try {
    return await chord(async (ctx) => send(await actsOf(session, ctx), ctx), context);
  } catch (error) {
    if (context.abortSignal?.aborted === true || !isAway(error)) throw error;
    return undefined;
  }
}

/** What `ended` answers for a turn with no act behind it: nobody asked, on a surface. Any other session's Exo speaks in its chat. Nothing is saved. */
const unaskedOn = async (session: SessionId, ctx: ActsCtx) =>
  ({ kept: true, open: (await (await ctx.get(KeptFromExo, { session })).isKept({}, ctx)) ? "unasked" : null } as const);

/** Whether a call failed because the server, or this worker's link to it, is going or gone: not a refusal, which stays one. */
const isAway = (error: unknown): boolean =>
  isChordError(error, "unavailable") || isChordError(error, "released") || isChordError(error, "aborted") || isChordError(error, "not_ready");

export { causeOf, entriesOf } from "./asked-for.ts";

/** The acts whose ends a turn that is over tells of: its own, and by themselves those its reports go back to. */
const actsOfTurn = ({ asked, late }: AskedFor): CauseId[][] =>
  [asked.filter((one) => typeof one === "string"), [...new Set(late.flat())]].filter((causes) => causes.length > 0);

/** The round under way: its name, the acts it answers, and whether Exo was sent back in it already since the newest of them came. */
export async function roundOf(api: HookApi, context: Context): Promise<{ round?: EntryId; causes: CauseId[]; told: boolean }> {
  const round = (await api.snapshot(LiveDoc, api.conversationId, context))?.run?.first;
  const causes: CauseId[] = [];
  let told = false;
  if (round === undefined) return { causes, told };
  for await (const entry of entriesOf((next) => api.entries({ minEntryId: round, order: "ascending" }, 100, next, context))) {
    const cause = causeOf(entry);
    if (cause !== undefined) causes.push(cause);
    told = cause === undefined && (told || isCorrection(entry));
  }
  return { round, causes, told };
}

/**
 * The round a tool is called in, and the acts it answers so far. A change names one of them: `cause`, the first, unless Exo
 * says which; the first stays the same however the round goes on. `late`: the acts that its reports go back to, by report.
 */
export async function roundIn(api: ToolExecutionApi, context: Context): Promise<{ readonly round: number; readonly cause?: CauseId; readonly causes: CauseId[]; readonly late?: CauseId[][] } | undefined> {
  const { conversationId } = api;
  const round = (await api.snapshot(LiveDoc, conversationId, context))?.run?.first;
  if (round === undefined) return undefined;
  const { asked, late } = await askedFor((range, next) => api.commit((tx) => tx.scanEntries({ ...range, conversationId }, 100, next), context), round);
  const causes = asked.filter((one) => typeof one === "string");
  const [cause] = causes;
  return { round, ...(cause !== undefined && { cause }), causes, ...(late.length > 0 && { late: late.map((acts) => [...acts]) }) };
}

/** Pi Roam places a hook's words, and nobody else's, as a `UserEntry`. */
const isCorrection = (entry: EntryRecord): boolean => {
  const said = entry.kind === UserEntry.kind ? entry.model?.[0] : undefined;
  const words = said?.role === "user" && typeof said.content === "string" ? said.content : "";
  return words.startsWith(CORRECTION) || words.startsWith(UNASKED);
};

const wordsOf = ({ content }: AssistantMessage): string =>
  content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
