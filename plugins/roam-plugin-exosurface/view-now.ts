// What stands on the surface, and the time, for Exo at each request to the model (#740, ADR 0011), on the session's worker. present.ts
// puts what is rendered here last in that one request and saves it nowhere, so Exo never reads an old state beside the new one. What was
// said stays in the conversation and is the same in every request, so that a provider's cache finds it again: `saidSteady` sees to that.
import { type Context, type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type ConversationId, chord, defineExtension, GenerationTask, hook, type HookApi } from "@earendil-works/pi-roam/v1/worker";
import { steadyAct } from "./act-data.ts";
import { SurfaceActs } from "./contract.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { roundOf } from "./ending.ts";
import { KeptFromExo } from "./home/stays/contract.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { Render } from "./present.ts";
import { whenOf } from "./when.ts";

/** The longest it is asked whether this is a surface: less than a render has (present.ts), so a plain chat waits for no more. */
const ASK_MS = 1_000;

/** The renders, for the conversation `main` of a session with a surface alone: a helper's and a plain chat get none. */
export function viewNow(session: () => SessionId, main: () => ConversationId | undefined): { readonly now: Render; readonly surface: Render } {
  let isSurface = false;
  /** The turn under way with its acts, none for one that a surface's own chat began; undefined where there is no surface. The server's yes stays. */
  const turnHere = async (api: HookApi, context: Context): Promise<{ readonly round: number; readonly causes: CauseId[] } | undefined> => {
    if (api.conversationId !== main()) return undefined;
    const { round = 0, causes } = await roundOf(api, context);
    isSurface ||= causes.length > 0;
    // Without an answer it throws, and Exo reads that the view could not be read (present.ts), not nothing.
    isSurface ||= await chord(async (ctx) => (await ctx.get(KeptFromExo, { session: session() })).isKept({}, ctx), withAbortSignal(AbortSignal.timeout(ASK_MS), context));
    return isSurface ? { round, causes } : undefined;
  };
  return {
    now: async (_request, api, context) => ((await turnHere(api, context)) === undefined ? undefined : whenOf(Date.now())),
    surface: async (_request, api, context) => {
      const turn = await turnHere(api, context);
      if (turn === undefined) return undefined;
      return (await chord(async (ctx) => (await ctx.get(SurfaceActs, { session: session() })).view(turn, ctx), context)).view;
    },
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
