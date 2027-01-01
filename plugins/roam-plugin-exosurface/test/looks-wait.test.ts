// #836: while no model can be asked on a surface, as nobody chose one or the sign-in of its model's provider ran out, what a person
// asked waits and is answered once; of the looks at finished changes one is left at most. At the calls a page makes, on Pi Roam's
// offline test server with real session workers; only the models are scripted. What they received is what came.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { StatementSync } from "node:sqlite";
import { after, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { CompatibleKind, type ModelId } from "@earendil-works/pi-roam/v1/providers";
import { SurfaceActs } from "../contract.ts";
import { follow } from "../demo/report-follower.ts";
import { wordsOf } from "../demo/scripted-model.ts";
import { ModelWanted } from "../sign-in/contract.ts";
import { insert, plain } from "./every-kind.ts";
import { pressedSurface } from "./removal.ts";
import { providerOf } from "./support/compaction.ts";
import { modelsSetting } from "./support/naming.ts";
import { clientOf } from "./support.ts";
import { chooseModel } from "./support/roam-window.ts";
import { twoModels } from "./support/two-models.ts";

/** Requests for a surface's name. */
let names = 0;
/** What the newest of them was asked with. */
let namedFrom = "";
const roam = await twoModels({ aside: ({ messages }) => { names += 1; namedFrom = messages.map(wordsOf).join("\n"); return { say: "Trip plan" }; } });
after(() => roam.close());
type Surface = Awaited<ReturnType<typeof roam.surfaceOn>>;

/** The Pi's provider `scripted`, signed in or as when its sign-in ran out, and `beside`, which is signed in, or none; once Pi Roam says so. */
const provide = async (isIn: boolean, isBeside = false) => {
  const provider = (key: boolean, ...ids: readonly string[]) => ({ api: "openai-completions", baseUrl: roam.model.baseUrl, ...(key && { apiKey: "offline" }), models: ids.map((id) => ({ id, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 })) });
  await writeFile(join(roam.server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: provider(isIn, "other", "start"), ...(isBeside && { beside: provider(true, "elsewhere") }) } }));
  const scripted = await (await roam.server.client(roam.tom, context)).get(CompatibleKind.contract, { workspace: PI_WORKSPACE, thing: await providerOf(roam.server, "start") }, context);
  await until(scripted.info, ({ status }) => (status === "signedIn") === isIn, within("the sign-in", context));
  if (isBeside) await providerOf(roam.server, "elsewhere");
};
/** Why no model can be asked on a surface, and how that ends. */
const WAYS = {
  "nobody chose a model": { own: null, begins: () => chooseModel(roam.server, roam.tom, null, "off"), ends: () => chooseModel(roam.server, roam.tom, "start", "off") },
  "the sign-in of its model's provider ran out": { own: "other", begins: () => provide(false), ends: () => provide(true) },
  "that ran out and another provider is signed in": { own: "other", begins: () => provide(false, true), ends: () => provide(true, true) },
} as const;
beforeEach(async () => { await provide(true); await chooseModel(roam.server, roam.tom, "start", "off"); });

const actsOf = async ({ session }: Surface, who: PagePerson) => (await roam.server.client(who, context)).get(SurfaceActs, { session }, context);
/** `who` finishes `count` changes, one after the other, and Exo is told of each. */
async function finishes(surface: Surface, count: number, name: string, who: PagePerson = roam.tom): Promise<void> {
  const [page, acts] = [await clientOf(roam.server, who, surface.session), await actsOf(surface, who)];
  for (let n = 1; n <= count; n++) {
    const ref = `${name}${String(n)}`;
    assert.ok((await page.act(insert(ref, plain, { "": `Line ${ref}` }))).ok);
    assert.deepEqual(await acts.look({ cause: `look ${ref}`, page: "a page", at: (await page.read()).revision, finished: [ref] }, context), { ok: true });
  }
}
const waits = async (surface: Surface) => (await follow(roam.server, roam.tom, surface.session)).hears("that it waits for a model", ({ waitsForModel, working }) => waitsForModel === true && !working);
/** The acts in every request since `from`, each where Exo first read it. */
const actsSince = (from: number) => [...new Set(roam.model.requests.slice(from).flatMap(({ messages }) => messages.filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/<surface-act>\{"act":"([^"]+)"/g)].flatMap(([, act]) => act ?? []))))];
const isLook = (act: string) => act.startsWith("look ");
/** Waits until nothing was asked for a while. */
async function rests(): Promise<void> {
  for (let seen = -1; seen !== roam.model.requests.length + names;) {
    seen = roam.model.requests.length + names;
    await sleep(3_000);
  }
}

for (const [why, way] of Object.entries(WAYS))
  for (const isStopped of [false, true])
    void it(`while ${why}, 30 finished changes and two requests ask nothing${isStopped ? ", also over a stop of the server" : ""}; then both are answered, once each and in their order, with one request more at most`, async () => {
      await way.begins();
      const surface = await roam.surfaceOn(way.own);
      await waits(surface);
      const [from, named] = [roam.model.requests.length, names];
      await surface.ask("a");
      await finishes(surface, 15, "x");
      await surface.ask("b");
      await finishes(surface, 15, "y");
      if (isStopped) await roam.restart();
      await waits(surface);
      await sleep(2_000);
      assert.deepEqual([roam.model.requests.length, names], [from, named], "no model is asked before");
      await way.ends();
      for (const cause of ["a", "b"]) await surface.ends(cause);
      await rests();
      const acts = actsSince(from), asked = roam.model.requests.length - from + names - named;
      assert.deepEqual(acts.filter((act) => !isLook(act)), ["a", "b"]);
      assert.ok(asked <= 3, `${String(asked)} requests`);
      assert.deepEqual(acts.filter(isLook), ["look y15"], "the newest");
      const { causes } = await (await follow(roam.server, roam.tom, surface.session)).hears("the report", () => true);
      assert.ok(causes.every(({ state }) => state === "nothingToAdd"), JSON.stringify(causes));
      assert.deepEqual(roam.server.errors, []);
    });

void it("of what two people finished on two surfaces one look is left for each surface, and no name is asked for; the next request gives the name", async () => {
  await chooseModel(roam.server, roam.tom, null, "off");
  const mia = await person(roam.server, { name: "Mia" }, context);
  const things = await thingsStore(roam.server.host, context);
  const by = { kind: "person", person: roam.tom.person } as const;
  // The first is made as the page makes one, so Exo may name it.
  const surfaces = [roam.surfaceAt((await pressedSurface(roam.server, roam.tom)).session), await roam.surfaceOn(null)] as const;
  for (const { session } of surfaces) await things.setRole({ workspace: session as string as WorkspaceId, party: { kind: "person", person: mia.person }, role: "editor", source: by, by }, context);
  for (const [n, surface] of surfaces.entries()) {
    await Promise.all([finishes(surface, 10, `tom${String(n)}n`), finishes(surface, 10, `mia${String(n)}n`, mia)]);
    await waits(surface);
  }
  await surfaces[0].ask("a");
  const [from, named] = [roam.model.requests.length, names];
  await chooseModel(roam.server, roam.tom, "start", "off");
  await surfaces[0].ends("a");
  await rests();
  const looks = actsSince(from).filter(isLook);
  assert.deepEqual([looks.length, names - named], [2, 0], JSON.stringify(looks));
  assert.ok(roam.model.requests.length - from <= 3);
  await surfaces[0].ask("later");
  await surfaces[0].ends("later");
  await rests();
  assert.equal(names - named, 1);
  assert.deepEqual([namedFrom.includes("Do a."), namedFrom.includes("Do later.")], [true, false], "by the first words there, which waited");
});

void it("while it waits nothing in the store is looked at by the clock", async (t) => {
  await chooseModel(roam.server, roam.tom, null, "off");
  const surface = await roam.surfaceOn(null);
  await surface.ask("a");
  await waits(surface);
  await sleep(2_000);
  // The server runs in this process, and every read or write of its store is one of these.
  const calls = (["get", "all", "iterate", "run"] as const).map((name) => t.mock.method(StatementSync.prototype, name));
  await sleep(5_000);
  assert.equal(calls.reduce((sum, { mock }) => sum + mock.callCount(), 0), 0);
  await chooseModel(roam.server, roam.tom, "start", "off");
  await surface.ends("a");
  assert.ok(calls.some(({ mock }) => mock.callCount() > 0), "they are counted");
});

void it("paused while it waits, no look comes by the choice, and what was asked does", async () => {
  await chooseModel(roam.server, roam.tom, null, "off");
  const surface = await roam.surfaceOn(null);
  await finishes(surface, 3, "before");
  await surface.ask("a");
  await waits(surface);
  const from = roam.model.requests.length, acts = await actsOf(surface, roam.tom);
  assert.deepEqual(await acts.pause({ page: "a page", paused: true }, context), { ok: true });
  await finishes(surface, 3, "after");
  await chooseModel(roam.server, roam.tom, "start", "off");
  await surface.ends("a");
  await rests();
  assert.deepEqual(actsSince(from), ["a"]);
  assert.deepEqual(await acts.pause({ page: "a page", paused: false }, context), { ok: true });
  await rests();
  assert.deepEqual(actsSince(from), ["a"]);
});

void it("the line names the provider of the surface's model, though another is signed in; another model chosen on the surface ends it and the wait for a sign-in that ran out", async () => {
  const surface = await roam.surfaceOn("other");
  await provide(false, true);
  await surface.ask("a");
  await waits(surface);
  const line = await (await roam.server.client(roam.tom, context)).get(ModelWanted, { session: surface.session }, context);
  await until(line.step, (step) => step === "signIn", within("the line above the surface", context));
  assert.equal((await until(line.signedOut, (out) => out !== null, within("its provider", context)))?.name, "scripted");
  const provider = await providerOf(roam.server, "elsewhere");
  await roam.setOwn(surface.session, "elsewhere", provider);
  await surface.ends("a");
  assert.deepEqual(surface.asked(), ["elsewhere"]);
  await until(line.step, (step) => step === null, within("the end of the line", context));
});

void it("a surface whose model's sign-in ran out goes on with a start model that can be asked, and waits for nobody", async () => {
  await provide(true, true);
  const surface = await roam.surfaceOn("other");
  const choice = { provider: await providerOf(roam.server, "elsewhere"), model: "elsewhere" as ModelId, thinking: "off" } as const;
  const before = { ...choice, provider: await providerOf(roam.server, "start"), model: "start" as ModelId };
  const start = (to: typeof choice) => modelsSetting(roam.server, roam.tom, async (held) => { await withTicks(held, "edit")?.setStart({ choice: to }, context); });
  await start(choice);
  try {
    await provide(false, true);
    await surface.ask("a");
    await surface.ends("a");
    assert.deepEqual([surface.asked().at(-1), (await surface.told()).map(({ to }) => to)], ["elsewhere", ["elsewhere"]]);
  } finally {
    await start(before);
  }
});

void it("on a surface with a model and a good sign-in each finished change is looked at, as ever", async () => {
  const surface = await roam.surfaceOn("other");
  const from = roam.model.requests.length;
  await finishes(surface, 4, "z");
  await rests();
  assert.deepEqual(actsSince(from), ["look z1", "look z2", "look z3", "look z4"]);
});
