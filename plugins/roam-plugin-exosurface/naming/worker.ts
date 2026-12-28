// Asks one model one question beside the session's own work, outside its conversation.
//
// A model the session uses is asked as the session asks it. Any other, which Pi Roam's harness does not hold, is asked with a
// request put together from what Pi Roam gives plugins: the model's definition, its provider's key for this one request, and its
// provider kind's request code. A provider set up with settings of its own gives no key that way, and the ask fails.
import { allow, awaitWithContext, constant, contribute, deny, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type Api, type AssistantMessage, defineExtension, GenerationTask, hook, type Model, type Models, normalizeContext, type SimpleStreamOptions } from "@earendil-works/pi-roam/v1/worker";
import { type InterfaceHeld, SessionSettings, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { pointsOf } from "../compaction.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerHost } from "../server-host.ts";
import { Asking, uses } from "./ask-contract.ts";

/** The session's models as its last request had them: Pi Roam shows them to a hook only. */
const seen: { models?: Models; readonly first: PromiseWithResolvers<undefined> } = { first: Promise.withResolvers() };

export const seeingModels = defineExtension({
  name: surfacesPlugin.id("seeing-models"),
  hooks: [
    hook(GenerationTask, {
      beforeRequest: (_request, api) => {
        seen.models = api.models;
        seen.first.resolve(undefined);
        return undefined;
      },
    }),
  ],
});

type Provider = InterfaceHeld<typeof ModelProvider>;
type Question = Parameters<Models["completeSimple"]>[1];

export function serveAsking(host: ServerHost): void {
  contribute(host, surfacesPlugin.id("asked-providers"), (self) => {
    const points = pointsOf(self);
    // The providers the session's agents may use, for the keys of requests; and, as a plugin has one part on them, for the
    // points of compaction, which alone a turn waits for.
    thingHarness(self, ModelProvider, (things, objects) => {
      providers.now = things;
      return { ready: points(things, objects) };
    });
  });
  host.serve(
    Asking,
    ({ session }, _principal, _admitted, self) => {
      const settings = self.registry(SessionSettings);
      const code = self.registry(ModelProviderCode);
      const usedNow = async (ctx: Parameters<typeof until>[2]) => {
        const known = await until(settings, (now) => now !== undefined, ctx);
        if (known?.known !== true) return { own: null, used: [] };
        const conversations = [...known.conversations.values()].map(({ model }) => model);
        const used = [known.model, ...conversations].filter((model) => model !== null && model !== undefined);
        return { own: known.conversations.get(known.main)?.model ?? known.model, used };
      };
      return {
        models: (_input, ctx) => usedNow(ctx),
        ask: async ({ choice, system, prompt }, ctx) => {
          const question: Question = { systemPrompt: system, messages: [{ role: "user", content: prompt, timestamp: Date.now() }] };
          const options: SimpleStreamOptions = {
            maxRetries: 0,
            ...(choice.thinking === "off" ? {} : { reasoning: choice.thinking }),
            ...(ctx.abortSignal === undefined ? {} : { signal: ctx.abortSignal }),
          };
          if (uses(await usedNow(ctx), choice)) {
            await awaitWithContext(seen.first.promise, ctx);
            const model = seen.models?.getModel(choice.provider, choice.model);
            if (seen.models === undefined || model === undefined) throw new Error("the surface's own model is not there to ask");
            const { models } = seen;
            return { words: wordsOf(await requested(() => models.completeSimple(model, question, options))) };
          }
          const held = providers.now.find(({ thing }) => thing === choice.provider);
          if (held?.ref.authorize === undefined) throw new Error("this surface may not use the model's provider");
          const requests = await code.value.get(held.kind)?.value.load();
          if (requests === undefined) throw new Error("the model's provider has no request code here");
          const models = await ctx.get(SessionModels, { workspace: asWorkspace(session), agents: "own" });
          if (models.definition === undefined) throw new Error("Pi Roam does not give this surface the model");
          // Pi Roam documents it as pi-ai's `Model`, plain JSON, and types it unknown.
          const model = (await models.definition({ provider: choice.provider, model: choice.model }, ctx)) as Model<Api>;
          const { authorize } = held.ref;
          const { auth, env } = await requested(() => authorize({}, ctx));
          return {
            words: wordsOf(
              await requested(() =>
                requests
                  .streamSimple({ ...model, baseUrl: auth.baseUrl ?? model.baseUrl, provider: requests.id }, normalizeContext(question), {
                    ...options,
                    ...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
                    ...(auth.headers === undefined ? {} : { headers: auth.headers }),
                    ...(env === undefined ? {} : { env }),
                  })
                  .result(),
              ),
            ),
          };
        },
      };
    },
    { admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : deny("exosurface: only the server asks a model")) },
  );
}

const providers: { now: readonly Provider[] } = { now: [] };
const asWorkspace = (session: SessionId) => session as string as WorkspaceId;

/** What a provider's code answers. Its own words for a failure stay out: they may quote its address, a key, or what the person wrote. */
async function requested<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch {
    throw new Error("the request to the naming model failed");
  }
}

/** The answer's words, or the kind of failure alone, as `requested` says why. */
function wordsOf({ content, stopReason }: AssistantMessage): string {
  if (stopReason !== "stop") throw new Error(`the naming model gave no whole answer (${stopReason})`);
  return content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}
