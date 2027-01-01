// What Exo's conversation keeps of an act that failed and is asked again, on the session's worker. A person who tries again
// asks the same words under a new act, and the failed one still stands in the conversation: Exo would read them twice.
// And how its last turn ended, for a server that was away then, and which turn is under way.
import { isDeepStrictEqual } from "node:util";
import { allow, constant, deny, sleep, until, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import type { ContextEdit, Conversation, EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ExoConversation, type Repeated } from "./contract.ts";
import { causeOf, endSilent, endTurnOf, goOn, standingOf, tellBroken, underWay, wentOn } from "./ending.ts";
import type { Held } from "./home/trash/worker.ts";
import { callLooksBack } from "./looks-back.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerCtx, ServerHost } from "./server-host.ts";

/** Stands in place of the failed act's words. A note on the conversation, so that it does not read as a request itself. */
const ASKED_AGAIN = "(An earlier message stood here. Its turn stopped early. Its words are in a later message.)";
/** Only what the model is given changes by it: it says nothing itself. */
export const ASKED_AGAIN_ENTRY = surfacesPlugin.id("asked-again");

/** How soon it looks again whether the conversation has a model that was chosen for it. */
const AGAIN_MS = 20;
/** The longest it waits for that. */
const CHOSEN_MS = 30_000;

/** `found`: the turn that was under way as this worker started. */
export function serveConversation(host: ServerHost, free: Held["free"], found: Promise<EntryId | undefined>): void {
  host.serve(
    ExoConversation,
    ({ session }, _caller, _admitted, self) => {
      const [harness, settings] = [self.registry(SessionHarness), self.registry(SessionSettings)];
      const opened = async (ctx: ServerCtx) => {
        // A worker this call just started is still opening them.
        const open = await until(harness, (one) => one !== undefined, ctx);
        const known = await until(settings, (one) => one !== undefined, ctx);
        return open === undefined || !known?.known ? undefined : { open, id: conversationId(known.main) };
      };
      const main = async (ctx: ServerCtx): Promise<Conversation | undefined> => {
        const own = await opened(ctx);
        await own?.open.ready(ctx);
        return own?.open.durable.conversation(own.id, ctx);
      };
      return {
        tellBroken: async (_asked, ctx) => {
          const conversation = await main(ctx);
          return conversation === undefined ? { kept: true, broke: false } : tellBroken(session, conversation, ctx);
        },
        goOn: async ({ next }, ctx) => {
          const conversation = await main(ctx);
          return { did: conversation === undefined ? "nothing" : await goOn(conversation, next, ctx) };
        },
        free: async (_asked, ctx) => { await free(ctx, true); return {}; },
        looksBack: async (_asked, ctx) => {
          await callLooksBack(session, async () => {
            const own = await opened(ctx);
            return own && { durable: own.open.durable, id: own.id };
          }, ctx);
          return {};
        },
        underWay: async (_asked, ctx) => {
          const own = await opened(ctx);
          return { causes: own === undefined ? [] : await underWay(own.open.durable, own.id, ctx) };
        },
        endTurnOf: async ({ causes }, ctx) => {
          const own = await opened(ctx);
          await own?.open.ready(ctx); // Pi Roam takes all of the session's work up with it.
          if (own !== undefined) await endTurnOf(own.open.durable, own.id, causes, await found, ctx);
          return {};
        },
        wentOn: async ({ task, model }, ctx) => {
          const late = AbortSignal.timeout(CHOSEN_MS);
          const soon = withAbortSignal(late, ctx);
          try {
            await until(settings, (now) => now !== undefined && (!now?.known || isDeepStrictEqual(now.conversations.get(now.main)?.model ?? now.model, model)), soon);
            const conversation = await main(ctx);
            if (conversation === undefined) return { went: false };
            for (;;) {
              const has = await conversation.agent(soon);
              if (has.model?.provider === model.provider && has.model.modelId === model.model) break;
              await sleep(AGAIN_MS, soon);
            }
            return { went: await wentOn(conversation, task, ctx) };
          } catch (error) {
            // Somebody chose another meanwhile, or the model is gone: whoever waits behind this is not held up by it.
            if (late.aborted && ctx.abortSignal?.aborted !== true) return { went: false };
            throw error;
          }
        },
        standing: async ({ task }, ctx) => {
          const own = await opened(ctx);
          return { is: own === undefined ? "over" : await standingOf(own.open.durable, own.id, task, ctx) };
        },
        endSilent: async ({ task }, ctx) => {
          const own = await opened(ctx);
          return { ended: own !== undefined && (await endSilent(own.open.durable, own.id, task, ctx)) };
        },
        askedAgain: async ({ cause, acts }, ctx) => {
          const conversation = await main(ctx);
          // Without a conversation nothing is in it, and whether the act itself can go is Pi Roam's to say.
          if (conversation === undefined || acts.length === 0) return {};
          const edits = await editsOf(conversation, acts, ctx);
          if (edits.length > 0) await conversation.submit({ type: "write", requestId: `${ASKED_AGAIN_ENTRY}:${cause}`, entry: { kind: ASKED_AGAIN_ENTRY, edits } }, ctx);
          return {};
        },
      };
    },
    { admit: (_params, caller) => constant(caller.kind === "server" ? allow({}) : deny("exosurface: only the server asks this")) },
  );
}

/** Puts `ASKED_AGAIN` in place of each act's words, with what its person had finished before it, found from the newest entry back. */
async function editsOf(conversation: Conversation, acts: readonly Repeated[], ctx: Parameters<Conversation["entries"]>[3]): Promise<ContextEdit[]> {
  const wanted = new Map(acts.map(({ cause, changes }) => [cause, changes]));
  const edits: ContextEdit[] = [];
  for (let page = await conversation.entries({}, 100, undefined, ctx); ; page = await conversation.entries({}, 100, page.next, ctx)) {
    for (const entry of page.items) {
      const cause = causeOf(entry);
      const changes = cause === undefined ? undefined : wanted.get(cause);
      if (cause === undefined || changes === undefined) continue;
      wanted.delete(cause);
      edits.push({ target: entry.id, action: "replace", messages: withoutWords(entry, changes) });
    }
    if (wanted.size === 0 || page.next === undefined) return edits;
  }
}
/** An act's message has who sent it as its first part, and the act as its second (Pi Roam's `inputDraft`). */
const withoutWords = ({ model = [] }: EntryRecord, changes: string): NonNullable<ContextEdit["messages"]> =>
  model.map((message) => (message.role === "user" ? { ...message, content: [...(typeof message.content === "string" ? [] : message.content.slice(0, 1)), { type: "text", text: ASKED_AGAIN + changes }] } : message));
