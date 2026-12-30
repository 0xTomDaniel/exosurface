// After Restore, on the session's worker: what Exo was at when the surface went to Trash is stopped before any of it runs again.
//
// Pi Roam has a new worker take up a cut turn and what waits behind it by itself. So the worker first asks the server whether
// work is to be stopped (`TrashedWork`), and until that is answered and done, no request goes to a model and no tool begins:
// a server that is away is waited for. Pi Roam itself waits at most 10 s before it takes the work up; the hooks here hold
// after that too. What they cannot hold is a call that ran as the worker was cut and that its tool declares safe to run again:
// that reads anew, and nothing goes on from it.
import { type Context, type SessionId, sleep, withAbortSignal, withCancel } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, CompactionTask, type ConversationId, defineExtension, type Extension, GenerationTask, type Harness, hook, InboxDoc, LiveDoc, type TaskId, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { emptyQueue, stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { surfacesPlugin } from "../../plugin.ts";
import { TrashedWork } from "./contract.ts";

/** How soon the server is asked again. */
const AGAIN_MS = 500;
/** The longest one call waits for the server. */
const ANSWER_MS = 10_000;
const PAGE = 100;

export interface Held {
  /** Holds every conversation of the session. */
  readonly extension: Extension;
  /** Resolves once nothing of before a Delete can go on. `anew`: asks also when it was free before. */
  free(context: Context, anew?: boolean): Promise<void>;
}

export function heldAfterTrash({ session, life, opened }: { readonly session: () => SessionId; /** One that ends with the worker. */ readonly life: () => Context; readonly opened: (context: Context) => Promise<OpenHarness | undefined> }): Held {
  let freeing: Promise<void> | undefined;
  const asked = <T>(ask: (work: Awaited<ReturnType<typeof workOf>>, ctx: ServerSide) => Promise<T>) =>
    chord(async (ctx) => ask(await workOf(session(), ctx), ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), life()));
  const stopWhatIsDue = async (): Promise<void> => {
    for (;;) {
      try {
        const due = await asked((work, ctx) => work.due({}, ctx));
        if (due === null) return;
        const open = await opened(life());
        if (open !== undefined) await stopAll(open, life());
        if (await asked((work, ctx) => work.stopped({ deletion: due }, ctx))) return;
      } catch {
        // No answer is never read as "nothing is to be stopped": asked again for as long as this worker lives.
      }
      await sleep(AGAIN_MS, life());
    }
  };
  const free = async (context: Context, anew = false): Promise<void> => {
    if (anew || freeing === undefined) {
      const before = freeing;
      freeing = (async () => { await before; await stopWhatIsDue(); })();
    }
    const { context: mine, cancel } = withCancel(context);
    const now = freeing;
    try {
      await Promise.race([now, ended(mine)]);
    } finally {
      cancel();
    }
  };
  /** For a hook whose throw Pi Roam passes over: a request that was called off goes out nowhere. */
  const waits = async (context: Context): Promise<undefined> => {
    await free(context).catch((error: unknown) => { if (context.abortSignal?.aborted !== true) throw error; });
    return undefined;
  };
  return {
    free,
    extension: defineExtension({
      name: surfacesPlugin.id("held-after-trash"),
      hooks: [
        hook(GenerationTask, { beforeRequest: (_request, _api, context) => waits(context) }),
        hook(CompactionTask, { beforeCompact: (_compaction, _api, context) => waits(context) }),
        hook(ToolTask, { beforeTool: async (_call, _api, context) => { await free(context); return undefined; } }),
      ],
    }),
  };
}

type ServerSide = Parameters<Parameters<typeof chord>[0]>[0];
const workOf = (session: SessionId, ctx: ServerSide) => ctx.get(TrashedWork, { session });

const ended = (context: Context): Promise<never> =>
  new Promise((_, reject) => { context.abortSignal?.addEventListener("abort", () => { reject(new Error("called off")); }, { once: true }); });

/** Ends every turn of the session's conversations, a subagent's too, and all that waits behind them. What a person typed in the chat itself Pi Roam gives back to them. */
async function stopAll(open: OpenHarness, context: Context): Promise<void> {
  const { durable } = open;
  // First each is marked, which starts nothing: taken up after that, it only ends.
  const marked = await othersTasks(durable, context);
  for (const id of marked) await durable.abortTask(id, context);
  for (const id of await conversations(durable, context)) {
    const isAtWork = await durable.commit(async (tx) => (await tx.doc(LiveDoc, id)).run !== undefined || (await tx.doc(InboxDoc, id)).items.length > 0, context);
    if (!isAtWork) continue;
    await stopConversation(open, conversationKey(id), context);
    await emptyQueue(open, conversationKey(id), context);
  }
  for (const id of marked) await durable.waitForTask(id, context);
}

async function conversations(durable: Harness, context: Context): Promise<ConversationId[]> {
  const all: ConversationId[] = [];
  await durable.commit(async (tx) => {
    for (let page = await tx.scanConversations({}, PAGE); ; page = await tx.scanConversations({}, PAGE, page.next)) {
      all.push(...page.items.map(({ id }) => id));
      if (page.next === undefined) return;
    }
  }, context);
  return all;
}

/** Every task that is not over, but for those of ours in the background, which only tell the server what was. */
async function othersTasks(durable: Harness, context: Context): Promise<TaskId[]> {
  const all: TaskId[] = [];
  await durable.commit(async (tx) => {
    for (let page = await tx.scanTasks({}, PAGE); ; page = await tx.scanTasks({}, PAGE, page.next)) {
      all.push(...page.items.filter(({ state, background, kind }) => state.status !== "terminal" && !(background && kind.startsWith(surfacesPlugin.id("")))).map(({ id }) => id));
      if (page.next === undefined) return;
    }
  }, context);
  return all;
}
