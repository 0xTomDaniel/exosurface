// Pause, on the session's worker: a look that Exo has not begun is taken out of Pi Roam's queue. What waits there and what is in a
// turn already only Pi Roam knows, in one step: so a look is either taken out and never comes, or was begun and goes on to its end.
import { type Context, isChordError, reportError, type SessionId, sleep, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { chord, type ConversationId, type Harness } from "@earendil-works/pi-roam/v1/worker";
import { SurfaceActs } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { surfacesPlugin } from "./plugin.ts";

type ServerSide = Parameters<Parameters<typeof chord>[0]>[0];
/** The conversation the looks wait in. */
interface Main { readonly durable: Pick<Harness, "commit" | "abortSubmission">; readonly id: ConversationId }

/** How soon the server is asked again. */
const AGAIN_MS = 50;
const AWAY_MS = 500;
/** The longest one call waits for the server. */
const ANSWER_MS = 10_000;

/** Takes out every look the server names, until it names none, which is mostly at once. */
export async function callLooksBack(session: SessionId, main: (ctx: ServerSide) => Promise<Main | undefined>, ctx: ServerSide): Promise<void> {
  const acts = await ctx.get(SurfaceActs, { session });
  for (;;) {
    const { looks } = await acts.looksToCallBack({}, ctx);
    if (looks?.length === 0) return;
    if (looks !== null) {
      const own = await main(ctx);
      if (own === undefined) return;
      const found = { back: [] as CauseId[], begun: [] as CauseId[], over: [] as CauseId[] };
      for (const cause of looks) found[await takeOut(own, cause, ctx)].push(cause);
      await acts.looksFound(found, ctx);
    }
    await sleep(AGAIN_MS, ctx);
  }
}

/** The same before a worker that starts takes up what waits there, asked again for as long as the server is away. */
export async function callLooksBackFirst(session: SessionId, main: Parameters<typeof callLooksBack>[1], life: Context): Promise<void> {
  for (;;) {
    try {
      await chord((ctx) => callLooksBack(session, main, ctx), withAbortSignal(AbortSignal.timeout(ANSWER_MS), life));
      return;
    } catch (error) {
      if (life.abortSignal?.aborted === true) return;
      if (isChordError(error, "forbidden") || isChordError(error, "invalid") || isChordError(error, "gone")) {
        reportError("exosurface: whether a look is to be called back was not answered", error, life);
        return;
      }
    }
    await sleep(AWAY_MS, life);
  }
}

/** Takes the look out of the queue. `back`: it is, or never was in it; `begun`: a turn under way has it; `over`: one had it. */
async function takeOut({ durable, id }: Main, cause: CauseId, ctx: Context): Promise<"back" | "begun" | "over"> {
  // As Pi Roam names an input of a plugin's (its `SessionControl.send`): by that alone it is found without reading the conversation.
  const sent = await durable.commit((tx) => tx.submissionByRequest(id, `inputs:plugin:${surfacesPlugin.name}:${cause}`), ctx);
  if (sent === undefined || (sent.status === "unanswered" && sent.reason === "aborted")) return "back";
  const how = await durable.abortSubmission(sent.id, ctx, id);
  return how === "aborted" ? "back" : how === "already_placed" ? "begun" : "over";
}
