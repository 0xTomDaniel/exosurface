// #833: a surface made before there was any model gets one at its first request, and never another over the one it has. At the calls
// a page makes, on Pi Roam's offline test server with real session workers; only the models are scripted.
import assert from "node:assert/strict";
import { type EventEmitter, once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, it } from "node:test";
import { BACKGROUND_CONTEXT as context, idOf, type SessionId, sessionOf, ThingsList, until, withTicks, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { firstOffered } from "@earendil-works/pi-roam/v1/web/providers";
import { words } from "../demo/report-follower.ts";
import { Place } from "../home/contract.ts";
import { limited } from "../demo/limits.ts";
import { SETTLES, type Settling } from "./settling-server.ts";
import { pluginsWith } from "./start-server.ts";
import { providerOf } from "./support/compaction.ts";
import { clientOf } from "./support.ts";
import { chooseModel } from "./support/roam-window.ts";
import { twoModels } from "./support/two-models.ts";

// Awaited here, so that the server's start is in no test's time.
const roam = await twoModels({ isChosen: false });
after(() => roam.close());

void it("while nobody chose a default, a surface without a model answers its first request with the first one offered, stays on it and tells of no change", async () => {
  const surface = await roam.surfaceOn(null);
  await surface.ask("a");
  assert.deepEqual(words(await surface.ends("a")), ["nothingToAdd"]);
  await surface.ask("b");
  assert.deepEqual(words(await surface.ends("b")).at(-1), "nothingToAdd");
  assert.deepEqual([surface.asked(), surface.thinking()], [["other", "other"], ["medium", "medium"]]);
  assert.deepEqual(await surface.told(), []);
  assert.deepEqual(roam.server.errors, []);
});

void it("two first requests at once give a surface one model", async () => {
  const surface = await roam.surfaceOn(null);
  await Promise.all([surface.ask("a"), surface.ask("b")]);
  await Promise.all([surface.ends("a"), surface.ends("b")]);
  await surface.ask("c");
  assert.equal(words(await surface.ends("c")).at(-1), "nothingToAdd");
  assert.deepEqual([...new Set(surface.asked())], ["other"]);
  assert.deepEqual(await surface.told(), []);
  assert.deepEqual(roam.server.errors, []);
});

void it("a default somebody chose before the first request is what a surface without a model takes, and one that has a model keeps it", async () => {
  const [without, has] = [await roam.surfaceOn(null), await roam.surfaceOn("other")];
  await chooseModel(roam.server, roam.tom, "start", "off");
  for (const surface of [without, has]) {
    await surface.ask("a");
    await surface.ends("a");
  }
  // Each asked of its own requests: `has` was made before `without` was asked.
  assert.deepEqual(without.asked(), ["start", "other"]);
  assert.deepEqual([await without.told(), await has.told()], [[], []]);
  assert.deepEqual(roam.server.errors, []);
});

/** Of two providers with four models each, whose first by name is neither the first written nor the first by id. */
async function twoProviders() {
  const many = await twoModels({ isChosen: false });
  const models = (from: string) => [["z", "Zeta"], ["m", "Alpha"], ["a", "Omega"], ["b", "Beta"]].map(([id, name]) => ({ id: `${from}-${String(id)}`, name, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 }));
  await writeFile(join(many.server.dataDir, "models.json"), JSON.stringify({ providers: Object.fromEntries(["one", "two"].map((from) => [from, { api: "openai-completions", baseUrl: many.model.baseUrl, apiKey: "offline", models: models(from) }])) }));
  await Promise.all([providerOf(many.server, "one-m"), providerOf(many.server, "two-m")]);
  const by = { kind: "person", person: many.tom.person } as const;
  return {
    ...many,
    /** A place, with defaults of its own that name `model`. */
    place: (model?: ModelChoice): Promise<WorkspaceId> => many.server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const { workspace } = await makeWorkspace(things, Place, { workspace: await things.pi({}, ctx), name: "Place", input: {}, by }, ctx);
      if (model !== undefined) await makeThing(things, SessionDefaultsKind, { workspace, name: "Defaults", input: { defaults: { ...FIRST_DEFAULTS, model } }, by }, ctx);
      return workspace;
    }, context),
    /** What Pi Roam's own page gives a new session at `workspace` that has no default. */
    given: (workspace: WorkspaceId) => many.server.host.root(async (ctx) => {
      const offered = await ctx.get(SessionModels, { workspace, agents: "new" });
      await until(offered.complete, (complete) => complete, ctx);
      return firstOffered(await offered.list?.({}, ctx));
    }, context),
    /** A surface at `workspace` that was made without a model. */
    without: async (workspace: WorkspaceId) => {
      const session: SessionId = await many.server.host.root(async (ctx) => sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace, name: "Trip", input: { model: null }, by }, ctx)).workspace), context);
      await clientOf(many.server, many.tom, session);
      return many.surfaceAt(session);
    },
  };
}

void it("of two providers with several models a surface takes the one, with the thinking, that Pi Roam gives a new session there: the nearest default, else the first by name of the nearest provider", async () => {
  const many = await twoProviders();
  try {
    const place = await many.place();
    const given = await many.given(place);
    assert.match(given?.model ?? "", /^(?:one|two)-m$/u);
    const surface = await many.without(place);
    await surface.ask("a");
    await surface.ends("a");
    assert.deepEqual([surface.asked(), surface.thinking()], [[given?.model], [given?.thinking]]);

    const provider = await providerOf(many.server, "one-b");
    const nearer = await many.without(await many.place({ provider, model: "one-b" as ModelChoice["model"], thinking: "low" }));
    await nearer.ask("a");
    await nearer.ends("a");
    assert.deepEqual([nearer.asked(), nearer.thinking()], [["one-b"], ["low"]]);
    assert.deepEqual(many.server.errors, []);
  } finally {
    await many.close();
  }
});

void it("a model that is chosen while a surface is getting its first stays and answers, also when the server stops just then", async () => {
  const held = await twoModels({ isChosen: false, folder: await pluginsWith({ "server.ts": "./test/settling-server.ts" }) });
  try {
    const choice: ModelChoice = { provider: await providerOf(held.server, "start"), model: "start" as ModelChoice["model"], thinking: "low" };
    for (const stops of [false, true]) {
      const surface = await held.surfaceOn(null);
      const settles = once(process as EventEmitter, SETTLES) as Promise<[Settling]>;
      await surface.ask("a");
      // Its row, which names the first model offered, is kept, and nothing is chosen yet.
      const [{ goOn }] = await limited("the row", () => settles, undefined, 30_000);
      await (await held.server.client(held.tom, context)).root(async (ctx) => {
        const { list } = await ctx.get(ThingsList, { workspace: surface.session, kind: AgentKind.name, from: "" });
        const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
        const thing = row && idOf(AgentKind, row);
        assert.ok(thing);
        await withTicks(await ctx.get(AgentKind.contract, { workspace: surface.session, thing }), "configure")?.setModel({ model: choice }, ctx);
      }, context);
      if (stops) await held.restart();
      goOn();
      assert.equal(words(await surface.ends("a")).at(-1), "nothingToAdd");
      await surface.ask("b");
      await surface.ends("b");
      assert.deepEqual([surface.asked(), surface.thinking(), await surface.told()], [["start", "start"], ["low", "low"], []], stops ? "after a stop" : "at once");
    }
  } finally {
    await held.close();
  }
});

void it("a surface whose first model then fails goes on with the start model, and says so", async () => {
  const own = await twoModels();
  try {
    const surface = await own.surfaceOn(null);
    own.answers["other"] = [{ refuse: "No such model." }];
    await surface.ask("a");
    assert.deepEqual(words(await surface.ends("a")), ["nothingToAdd"]);
    assert.deepEqual([surface.asked(), await surface.told()], [["other", "start"], [{ why: "failed", from: "other", to: "start" }]]);
    assert.deepEqual(own.server.errors, []);
  } finally {
    await own.close();
  }
});
