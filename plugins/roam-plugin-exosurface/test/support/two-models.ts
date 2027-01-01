// A Pi Roam server whose scripted provider has two models, `start` and `other`, and surfaces that use one of them; `start` is
// what a surface goes on with (way-back/).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../../contract.ts";
import { TOOLS } from "../../demo/estimate.ts";
import { follow } from "../../demo/report-follower.ts";
import { type Answer, type Script, scriptedModel } from "../../demo/scripted-model.ts";
import type { ExoOnSurface } from "../../editor/exo-on-surface.ts";
import { SurfaceModel } from "../../way-back/contract.ts";
import { insert, plain } from "../every-kind.ts";
import type { screenOf } from "../comments/screen.ts";
import { startServer } from "../start-server.ts";
import { clientOf } from "../support.ts";
import { providerOf } from "./compaction.ts";
import { modelsSetting } from "./naming.ts";

/** Exo puts a line at the end, whose ref and words are `ref`. */
export const inserts = (ref: string): Answer => ({
  run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "${ref}", type: "text", value: { as: "plain" }, words: { "": "${ref}" } }] });`,
});
export const isOver = (cause: string) => ({ causes }: ExoOnSurface) => causes.some((one) => one.cause === cause && one.ended !== undefined);

/** Waits until the foot of a page says just this about the surface's model and what Exo set, and has these buttons for it. */
export const foot = ({ wait }: Awaited<ReturnType<typeof screenOf>>, ...said: readonly string[]) =>
  wait(`JSON.stringify([...document.querySelectorAll(".foot .answered")].flatMap((row) => [row.querySelector("[role=status]").textContent, ...[...row.querySelectorAll("button")].map((one) => one.ariaLabel ?? one.textContent)])) === ${JSON.stringify(JSON.stringify(said))}`);

/**
 * `folder`: other plugins than this package's own. `aside`: what a model answers to a request without tools. `dataDir`: that of such a
 * server, which may have been killed, to go on with; or an empty one, for one that will be. `isChosen`: whether an Admin chose the start model.
 */
export async function twoModels({ folder, aside, dataDir, isChosen = true }: { readonly folder?: string; readonly aside?: Script; readonly dataDir?: string; readonly isChosen?: boolean } = {}) {
  /** What each model answers to its next requests; with none left it ends the turn. */
  const answers: Record<string, (Answer | Promise<Answer> | (() => Promise<Answer>))[]> = {};
  const model = await scriptedModel(({ model: id = "" }) => {
    const next = answers[id]?.shift() ?? { say: "" };
    return typeof next === "function" ? next() : next;
  }, aside);
  let server: TestServer;
  let tom: PagePerson;
  let provider: ProviderId;
  const offers = (...ids: readonly string[]) => writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
    api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: ids.map((id) => ({ id, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 })),
  } } }));
  const choice = (id: string, thinking: "off" | "low" = "off") => ({ provider, model: id as ModelId, thinking });
  const close = async () => { try { await server.close(context); } finally { await model.close(); } };
  const kept = dataDir === undefined ? undefined : join(dataDir, "models.json");
  const isKept = kept !== undefined && existsSync(kept);
  // The model of the server before is gone with it.
  if (isKept) await writeFile(kept, (await readFile(kept, "utf8")).replace(/http:\/\/127\.0\.0\.1:\d+\/v1/u, model.baseUrl));
  try { server = await startServer({ ...(folder !== undefined && { folder }), ...(dataDir !== undefined && { dataDir }) }); } catch (error) { await model.close(); throw error; }
  try {
    if (!isKept) await offers("other", "start");
    tom = await owner(server, context);
    provider = await providerOf(server, "start");
    if (isChosen) await modelsSetting(server, tom, async (held) => { await withTicks(held, "edit")?.setStart({ choice: choice("start") }, context); });
  } catch (error) { await close(); throw error; }
  /** Tom's surface `session`, as a caller sees it. */
  const surfaceAt = (session: SessionId) => {
    const from = model.requests.length;
    const held = async () => (await server.client(tom, context)).get(SurfaceModel, { session }, context);
    const lines = async () => until((await held()).lines, () => true, context);
    return {
      session, held,
      /** The models asked since, by their ids. */
      asked: () => model.requests.slice(from).map((request) => request.model),
      /** How much each was to think. */
      thinking: () => model.requests.slice(from).map((request) => request.reasoning_effort),
      lines: async () => (await (await clientOf(server, tom, session)).read()).blocks.map(({ ref }) => ref).filter((ref) => ref !== "first").sort(),
      ask: async (cause: string, text = `Do ${cause}.`) => {
        const acts = await (await server.client(tom, context)).get(SurfaceActs, { session }, context);
        assert.deepEqual(await acts.request({ cause, page: "a page", text, ref: null }, context), { ok: true });
      },
      ends: async (cause: string) => (await follow(server, tom, session)).hears(`the end of ${cause}`, isOver(cause)),
      told: async () => (await lines()).flatMap((line) => (line.do === "wentOn" ? [{ why: line.why, from: line.from, to: line.to }] : [])),
      /** What Exo set from here, as its lines say. */
      set: async () => (await lines()).flatMap((line) => (line.do === "set" ? [[line.what, line.name, line.more]] : [])),
    };
  };
  return {
    answers, close, model, offers, surfaceAt, tom,
    /** Pi Roam as it runs now. */
    get server() { return server; },
    /** Tom sets the model of his surface `session` itself, as its settings do; `of`: another provider's. */
    setOwn: async (session: SessionId, id: string, of = provider) => {
      await (await server.client(tom, context)).root(async (ctx) => {
        const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
        const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
        const thing = row && idOf(AgentKind, row);
        const agent = thing && withTicks(await ctx.get(AgentKind.contract, { workspace: session, thing }), "configure");
        assert.ok(agent);
        await agent.setModel({ model: { ...choice(id), provider: of } }, ctx);
      }, context);
    },
    restart: async () => { server = await server.restart(context); },
    /** A surface of Tom's whose Exo uses the model `id`; null: it has none, as one made before there was any. */
    surfaceOn: async (id: string | null, thinking?: "low") => {
      const { pi } = await thingsStore(server.host, context);
      const session: SessionId = await server.host.root(async (ctx) => {
        const made = await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace: pi, name: "Trip", input: id === null ? {} : { model: choice(id, thinking) }, by: { kind: "person", person: tom.person } }, ctx);
        return sessionOf(made.workspace);
      }, context);
      await (await clientOf(server, tom, session)).act(insert("first", plain, { "": "first" }));
      return surfaceAt(session);
    },
  };
}
