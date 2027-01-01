// What stands on the surface, and the time, for Exo at each request to the model (#740, ADR 0011), on the session's worker. present.ts
// puts what is rendered here last in that one request and saves it nowhere, so Exo never reads an old state beside the new one. What was
// said stays in the conversation and is the same in every request, so that a provider's cache finds it again: `saidSteady` sees to that.
import { awaitWithContext, type Context, isChordError, type SessionId, sleep, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type ConversationId, chord, defineExtension, type EntryId, GenerationTask, hook, type HookApi } from "@earendil-works/pi-roam/v1/worker";
import { steadyAct } from "./act-data.ts";
import { SurfaceActs, type Viewed } from "./contract.ts";
import { CutEntry } from "./earlier-chat/contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { entriesOf, roundOf } from "./ending.ts";
import { KeptFromExo } from "./home/stays/contract.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { Render } from "./present.ts";
import { whenOf } from "./when.ts";

/** The longest it is asked whether this is a surface: less than a render has (present.ts), so a plain chat waits for no more. */
const ASK_MS = 1_000;
/** The longest a request waits for what the server says: one wait for both renders. A little less than a render has (present.ts), so the time still stands where no answer comes. */
const SEE_MS = 1_900;
/** How long after such a silence the server is asked again: short beside an answer of the model's, and at most some 38 times in one wait. */
const AGAIN_MS = 50;
/** So long it is told where a person typed last. Past that, where they were says no more what they are at. */
const RECENT_MS = 5 * 60_000;

/** Who types where, or typed there last; undefined when that is long ago, or not known. */
function typedLine({ typed }: Viewed): string | undefined {
  if (typed === undefined || typed.ago >= RECENT_MS) return undefined;
  const { ref, ago, isNow } = typed, seconds = Math.max(0, Math.floor(ago / 1_000));
  // A person gives their name as they like: here it stays within its line.
  const name = (typed.by ?? "").replace(/\s+/g, " ").trim(), by = name === "" ? "The person" : name;
  if (isNow) return `${by} is typing now, in ${ref}.`;
  return `${by} last typed ${seconds < 60 ? `${String(seconds)} s` : `${String(Math.floor(seconds / 60))} min`} ago, in ${ref}.`;
}

/** When Exo last answered before `round`, however that turn ended, as its conversation tells: what came after that request it has not seen. Undefined without a turn before. */
async function answeredBefore(round: EntryId, api: HookApi, context: Context): Promise<number | undefined> {
  // The round's own first entry is what was asked, never an answer.
  for await (const entry of entriesOf((next) => api.entries({ maxEntryId: round, order: "descending" }, 100, next, context))) {
    // Above it stands a chat brought from BB: no turn of Exo's here, and all that the import wrote came after it.
    if (CutEntry.is(entry)) return undefined;
    const said = entry.model?.findLast(({ role }) => role === "assistant");
    if (said !== undefined) return said.timestamp;
  }
  return undefined;
}

/** The renders, for the conversation `main` of a session with a surface alone: a helper's and a plain chat get none. */
export function viewNow(session: () => SessionId, main: () => ConversationId | undefined): { readonly now: Render; readonly surface: Render } {
  let isSurface = false;
  /** The turn under way with its acts, none for one that a surface's own chat began; undefined where there is no surface. The server's yes stays. */
  const turnHere = async (api: HookApi, context: Context): Promise<{ readonly round?: EntryId; readonly causes: CauseId[] } | undefined> => {
    if (api.conversationId !== main()) return undefined;
    const { round, causes } = await roundOf(api, context);
    isSurface ||= causes.length > 0;
    // Without an answer it throws, and Exo reads that the view could not be read (present.ts), not nothing.
    isSurface ||= await chord(async (ctx) => (await ctx.get(KeptFromExo, { session: session() })).isKept({}, ctx), withAbortSignal(AbortSignal.timeout(ASK_MS), context));
    return isSurface ? { ...(round !== undefined && { round }), causes } : undefined;
  };
  const see = async (api: HookApi, context: Context): Promise<Viewed | undefined> => {
    const turn = await turnHere(api, context);
    if (turn === undefined) return undefined;
    const { round, causes } = turn;
    const since = round === undefined ? undefined : await answeredBefore(round, api, context);
    for (;;) {
      try {
        return await chord(async (ctx) => (await ctx.get(SurfaceActs, { session: session() })).view({ round: round ?? 0, causes, ...(since !== undefined && { since }) }, ctx), context);
      } catch (error) {
        // Pi Roam does not say just now who Exo is, as while its sessions reload. A no is a no at once.
        if (!isChordError(error, "unavailable") || error.reason !== "busy") throw error;
        await sleep(AGAIN_MS, context);
      }
    }
  };
  /** What the server said for each request: both renders are of the same moment. */
  const seen = new WeakMap<object, Promise<Viewed | undefined>>();
  const seenFor = (request: object, api: HookApi, context: Context) => {
    const there = seen.get(request);
    if (there !== undefined) return there;
    const inTime = withAbortSignal(AbortSignal.timeout(SEE_MS), context);
    const asked = awaitWithContext(see(api, inTime), inTime);
    seen.set(request, asked);
    return asked;
  };
  return {
    now: async (request, api, context) => {
      const typed = seenFor(request, api, context).then((now) => now && typedLine(now), () => undefined);
      if ((await turnHere(api, context)) === undefined) return undefined;
      return [whenOf(Date.now()), await typed].filter((line) => line !== undefined).join("\n");
    },
    surface: async (request, api, context) => (await seenFor(request, api, context))?.view,
  };
}

/** Leaves the views that older builds saved with an act out of each request, and says beside each act when it was made. Nothing saved changes. */
export const saidSteady = defineExtension({
  name: surfacesPlugin.id("said-steady"),
  hooks: [
    hook(GenerationTask, {
      beforeRequest: ({ messages }) => ({
        messages: messages.map((message) =>
          message.role !== "user" || typeof message.content === "string"
            ? message
            : { ...message, content: message.content.map((part) => (part.type === "text" ? { ...part, text: steadyAct(part.text, whenOf(message.timestamp)) } : part)) }),
      }),
    }),
  ],
});
