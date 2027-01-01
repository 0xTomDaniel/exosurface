// #836 and #833: a surface without a model waits for one that somebody chose, asks none before, and then takes the default, never
// another over the one it has. At the calls a page makes, on Pi Roam's offline test server with real session workers; only the
// models are scripted.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { FIRST_DEFAULTS, SessionDefaultsKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { person, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { follow, words } from "../demo/report-follower.ts";
import { wordsOf } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { Place } from "../home/contract.ts";
import { Trash } from "../home/trash/contract.ts";
import { ModelWanted } from "../sign-in/contract.ts";
import { pressedSurface, removeSession } from "./removal.ts";
import { eventually } from "./rounds.ts";
import { providerOf } from "./support/compaction.ts";
import { clientOf } from "./support.ts";
import { chooseModel, copyStoppingBefore } from "./support/roam-window.ts";
import { twoModels } from "./support/two-models.ts";

/** Requests beside Exo's turns, as for a surface's name. */
let asides = 0;
// Awaited here, so that the server's start is in no test's time.
const roam = await twoModels({ isChosen: false, aside: () => { asides += 1; return { say: "Trip plan" }; } });
beforeEach(() => chooseModel(roam.server, roam.tom, null, "off"));
after(() => roam.close());
type Surface = Awaited<ReturnType<typeof roam.surfaceOn>>;

/** Waits until the report says that these acts wait for a model, and a while longer than an act takes to its turn; gives how many requests there were meanwhile, of any kind. */
async function waits(surface: Surface, ...causes: readonly string[]): Promise<number> {
  const from = roam.model.requests.length + asides;
  const report = await follow(roam.server, roam.tom, surface.session);
  const isSo = (now: ExoOnSurface) => now.waitsForModel === true && !now.working && causes.every((cause) => now.causes.some((one) => one.cause === cause && one.state === "saved"));
  await report.hears("that they wait for a model", isSo);
  await sleep(3_000);
  assert.ok(isSo(await report.hears("the report", () => true)));
  return roam.model.requests.length + asides - from;
}
/** The words of a person's in the newest request, by their acts. */
const told = () => (roam.model.requests.at(-1)?.messages ?? []).filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/Do (\w+)\./g)].map(([, act]) => act));

void it("while nobody chose a model a request waits and no model is asked; once one is chosen it is answered by that, and nothing tells of a change", async () => {
  const surface = await roam.surfaceOn(null);
  await surface.ask("a");
  assert.equal(await waits(surface, "a"), 0);
  await chooseModel(roam.server, roam.tom, "start", "low");
  assert.deepEqual(words(await surface.ends("a")), ["nothingToAdd"]);
  assert.deepEqual([surface.asked(), surface.thinking(), await surface.told()], [["start"], ["low"], []]);
  assert.deepEqual(roam.server.errors, []);
});

void it("requests that waited over a stop of the server go in their order, each once, and all are answered", async () => {
  const surface = await roam.surfaceOn(null);
  for (const cause of ["a", "b", "c"]) await surface.ask(cause);
  assert.equal(await waits(surface, "a", "b", "c"), 0);
  await roam.restart();
  assert.equal(await waits(surface, "a", "b", "c"), 0);
  await chooseModel(roam.server, roam.tom, "start", "off");
  for (const cause of ["a", "b", "c"]) await surface.ends(cause);
  const { causes } = await (await follow(roam.server, roam.tom, surface.session)).hears("the report", () => true);
  assert.ok(causes.every(({ state }) => state === "nothingToAdd"), JSON.stringify(causes));
  assert.deepEqual(told(), ["a", "b", "c"]);
  const { length } = surface.asked();
  await sleep(3_000);
  assert.equal(surface.asked().length, length);
  assert.deepEqual([...new Set(surface.asked())], ["start"]);
  assert.deepEqual(roam.server.errors, []);
});

void it("a model that somebody sets on the surface itself ends the wait too, without a default", async () => {
  const surface = await roam.surfaceOn(null);
  await surface.ask("a");
  assert.equal(await waits(surface, "a"), 0);
  await roam.setOwn(surface.session, "other");
  await surface.ends("a");
  assert.deepEqual(surface.asked(), ["other"]);
  assert.deepEqual(roam.server.errors, []);
});

void it("a surface that has a model keeps it and waits for no choice", async () => {
  const surface = await roam.surfaceOn("other");
  await surface.ask("a");
  await surface.ends("a");
  await chooseModel(roam.server, roam.tom, "start", "off");
  await surface.ask("b");
  await surface.ends("b");
  assert.deepEqual(surface.asked(), ["other", "other"]);
  assert.deepEqual(roam.server.errors, []);
});

void it("while it waits, a request of somebody who lost the right is dropped, and one on a deleted surface goes nowhere after the choice", async () => {
  const [left, gone] = [await roam.surfaceOn(null), await roam.surfaceOn(null)];
  const mia = await person(roam.server, { name: "Mia" }, context);
  const things = await thingsStore(roam.server.host, context);
  const by = { kind: "person", person: roam.tom.person } as const;
  const gives = (role: "editor" | "viewer") => things.setRole({ workspace: left.session as string as WorkspaceId, party: { kind: "person", person: mia.person }, role, source: by, by }, context);
  await gives("editor");
  await clientOf(roam.server, mia, left.session);
  const acts = await (await roam.server.client(mia, context)).get(SurfaceActs, { session: left.session }, context);
  assert.deepEqual(await acts.request({ cause: "hers", page: "a page", text: "Do hers.", ref: null }, context), { ok: true });
  await gone.ask("a");
  assert.equal(await waits(left, "hers") + await waits(gone, "a"), 0);
  await gives("viewer");
  assert.deepEqual(words(await left.ends("hers")), ["failed: notStarted"]);
  await removeSession(roam.server, gone.session);
  const from = roam.model.requests.length + asides;
  await chooseModel(roam.server, roam.tom, "start", "off");
  await sleep(4_000);
  assert.equal(roam.model.requests.length + asides, from);
});

void it("what waited as its surface went to Trash is over: brought back and with a model chosen it does not go", async () => {
  const { session } = await pressedSurface(roam.server, roam.tom);
  const surface = roam.surfaceAt(session);
  await clientOf(roam.server, roam.tom, session);
  await surface.ask("a");
  assert.equal(await waits(surface, "a"), 0);
  const trash = await (await roam.server.client(roam.tom, context)).get(Trash, {}, context);
  const { deletion } = await trash.delete({ session }, context);
  assert.equal(await trash.restore({ session, deletion }, context), "restored");
  const from = roam.model.requests.length + asides;
  await chooseModel(roam.server, roam.tom, "start", "off");
  const { causes } = await surface.ends("a");
  assert.deepEqual(causes.map(({ state }) => state), [{ failed: "notStarted", say: "Exo did not get this: Pi Roam did not take it. Try again." }]);
  await sleep(4_000);
  assert.equal(roam.model.requests.length + asides, from);
  assert.deepEqual(roam.server.errors, []);
});

/** The statements at which Pi Roam is asked for a surface's own model, for changes of it, and for the default. */
const OWN = ["a surface's own model", "way-back/server.ts", "  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name"] as const;
const CHANGES = ["changes of a surface's own model", "way-back/server.ts", "for (const one of [settings, agent.model, agent.main])"] as const;
const DEFAULT = ["the default", "sign-in/server.ts", "  const list = await (await ctx.get(ThingsList, { workspace, kind: SessionDefaultsKind.name"] as const;
for (const [how, [what, file, reads]] of [["fails", OWN], ["hangs", OWN], ["hangs", CHANGES], ["hangs", DEFAULT]] as const)
  void it(`while the read of ${what} ${how}, an act on one that has a model goes, and one on a surface without a model asks none and can be tried again`, async (t) => {
    const told: string[] = [];
    const { error } = console;
    t.mock.method(console, "error", (...line: unknown[]) => { told.push(line.map(String).join(" ")); error(...line); });
    const copy = await copyStoppingBefore(file, reads);
    copy.goOn();
    let more = 0;
    const broken = await twoModels({ isChosen: false, folder: copy.dir, aside: () => { more += 1; return { say: "Trip plan" }; } });
    let dying: NodeJS.Timeout | undefined;
    try {
      const [has, without] = [await broken.surfaceOn("other"), await broken.surfaceOn(null)];
      // Whoever reads stands from here on; and is ended, again and again, when it is to fail.
      copy.dieThere();
      if (how === "fails") dying = setInterval(() => { copy.dieThere(); }, 50);
      await Promise.all([has.ask("a"), without.ask("b")]);
      await has.ends("a");
      assert.deepEqual(has.asked().filter((one) => one === "other"), ["other"]);
      const from = broken.model.requests.length + more;
      // A page that has it open, so that Exo looks again.
      const page = await follow(broken.server, broken.tom, without.session);
      await sleep(8_000);
      await eventually("it is told in the log", () => told.some((line) => line.includes("whether a surface has a model is not known")));
      clearInterval(dying);
      copy.goOn();
      const { causes } = await without.ends("b");
      assert.deepEqual(causes.map(({ cause, state }) => [cause, state]), [["b", { failed: "broke", say: "Exo stopped before it finished. What it already changed is still here. Try again." }]]);
      assert.equal(broken.model.requests.length + more, from);
      // Tried again, once that is known, it waits, and goes after the choice.
      await page.hears("that it waits", (now) => now.waitsForModel === true);
      await without.ask("again", "Do b.");
      await page.hears("that this one waits", ({ causes }) => causes.some(({ cause, state }) => cause === "again" && state === "saved"));
      await chooseModel(broken.server, broken.tom, "start", "off");
      assert.equal(words(await without.ends("again")).at(-1), "nothingToAdd");
    } finally {
      clearInterval(dying);
      copy.goOn();
      await broken.close();
      await copy.remove();
    }
  });

void it("while it hangs whether a surface's model can be asked an act there goes; and a page that names a provider to sign in to says so no more once that cannot be read", async () => {
  const copy = await copyStoppingBefore("sign-in/server.ts", "if ((await (await ctx.get(Things, {})).kindOf(", "  const models = await ctx.get(SessionModels, { workspace: session as string");
  copy.goOn();
  const broken = await twoModels({ isChosen: false, folder: copy.dir });
  const provide = (isIn: boolean, ...ids: readonly string[]) => writeFile(join(broken.server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: { api: "openai-completions", baseUrl: broken.model.baseUrl, ...(isIn && { apiKey: "offline" }), models: ids.map((id) => ({ id, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 })) } } }));
  try {
    const surface = await broken.surfaceOn("other");
    copy.dieThere();
    await surface.ask("a");
    await surface.ends("a");
    assert.deepEqual(surface.asked(), ["other"]);
    copy.goOn();
    await provide(false, "other", "start");
    const { step } = await (await broken.server.client(broken.tom, context)).get(ModelWanted, { session: surface.session }, context);
    await until(step, (now) => now === "signIn", within("the line", context));
    copy.dieThere();
    // A change, so that it looks again.
    await provide(false, "other", "start", "third");
    await until(step, (now) => now === null, within("the end of the line", context));
  } finally {
    copy.goOn();
    await broken.close();
    await copy.remove();
  }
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
    /** A surface at `workspace` that was made without a model. */
    without: async (workspace: WorkspaceId) => {
      const session: SessionId = await many.server.host.root(async (ctx) => sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, { workspace, name: "Trip", input: { model: null }, by }, ctx)).workspace), context);
      await clientOf(many.server, many.tom, session);
      return many.surfaceAt(session);
    },
  };
}

void it("of two providers a surface takes the nearest default, with its thinking", async () => {
  const many = await twoProviders();
  try {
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
