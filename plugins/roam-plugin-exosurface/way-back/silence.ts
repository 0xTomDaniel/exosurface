// Tells the server when a surface's model has sent nothing for too long, on the session's worker. Only of a request that waits
// for its model: while the model sends anything, and while a tool is at work, there is nothing to tell.
import { BACKGROUND_CONTEXT, type Context, isChordError, reportError, sleep } from "@earendil-works/pi-roam/v1";
import { type ConversationId, defineExtension, type Extension, GenerationTask, type Harness, hook, type WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { silentIn } from "../ending.ts";
import { surfacesPlugin } from "../plugin.ts";
import { SurfaceModel } from "./contract.ts";
import { SILENT_MS } from "./silent-ms.ts";

/** How often it looks whether a silent model has begun to send. */
const LOOK_MS = 500;

type Durable = Pick<Harness, "commit" | "getTask">;

export function silenceExtension(worker: () => Pick<WorkerRuntime, "host" | "session">, main: () => ConversationId | undefined, durable: () => Durable | undefined): Extension {
  /** The requests that are watched. */
  const watched = new Set<number>();
  let isFirst = true;
  const tell = (now: { round: number; task: number; is: boolean }, context: Context) =>
    worker().host.root(async (ctx) => { await (await ctx.get(SurfaceModel, { session: worker().session })).silence(now, ctx); }, context);
  /** Follows a request from its start, whichever worker that was on, until its model sends or it is over. */
  const follow = async (harness: Durable, { round, task }: NonNullable<Awaited<ReturnType<typeof silentIn>>>, conversation: ConversationId, context: Context): Promise<void> => {
    const isSilent = async () => (await harness.commit((tx) => silentIn(tx, conversation), context))?.task === task;
    // A worker that died in a silence has not told its end.
    if (isFirst) await tell({ round, task, is: false }, context);
    isFirst = false;
    const began = (await harness.getTask(task, context))?.startedAt ?? Date.now();
    await sleep(Math.max(0, began + SILENT_MS - Date.now()), context);
    if (!(await isSilent())) return;
    await tell({ round, task, is: true }, context);
    while (await isSilent()) await sleep(LOOK_MS, context);
    await tell({ round, task, is: false }, context);
  };
  return defineExtension({
    name: surfacesPlugin.id("silence"),
    hooks: [
      hook(GenerationTask, {
        // Pi Roam's own next try is another request of the same task.
        beforeRequest: async (_request, api, context) => {
          const harness = durable();
          const { conversationId } = api;
          if (harness === undefined || conversationId !== main()) return undefined;
          const now = await harness.commit((tx) => silentIn(tx, conversationId), context);
          if (now === undefined || watched.has(now.task)) return undefined;
          watched.add(now.task);
          // Not of the request's own context, which ends with it.
          void follow(harness, now, conversationId, BACKGROUND_CONTEXT).catch((error: unknown) => {
            if (!isChordError(error)) reportError("exosurface: the silence of a model was not told", error);
          }).finally(() => { watched.delete(now.task); });
          return undefined;
        },
      }),
    ],
  });
}
