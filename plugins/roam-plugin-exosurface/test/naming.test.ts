// roam-home#naming, at the Exo app in a browser on Pi Roam's offline test server, with a real session worker and a scripted
// model. What stands in for the title and for the screen that sends: support/naming.ts.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, type SessionId, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { callsAnswer, owner, type PagePerson, person, TEST_MODEL_PROVIDER, testModelProvider, testServer, type TestServer, type TestThings, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { shippedNamer as built } from "../../roam-page-code/built/shipped-models.js";
import { wordsOf } from "../demo/scripted-model.ts";
import { SurfaceName } from "../naming/contract.ts";
import { chooseNamer, modelsSetting, nameOf, namingModel, namingOver, namingPlugins, renameElsewhere, requestAtOnce, SAVE_FAILS, SAVE_HANGS, send, settingPath, unsignedProvider, useBeside } from "./support/naming.ts";
import { placeAndSession, RoamWindow, setModel, setStartApp } from "./support/roam-window.ts";
import { gone, removeSession, SENDING } from "./removal.ts";
import { ownPlacesOf } from "./stored.ts";

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
let model: Awaited<ReturnType<typeof namingModel>>;
let scripted: ProviderId;
let faux: ProviderId;
const stops: (() => Promise<void>)[] = [];

interface Opened {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly place: WorkspaceId;
  readonly home: SessionId;
  readonly surface: SessionId;
}
/** A newcomer who pressed New surface and has it in view, with the model the surfaces use to name them. */
async function onNewSurface(name: string): Promise<Opened> {
  await chooseNamer(server, tom, scripted, "scripted");
  model.asked.length = 0;
  const who = await person(server, { name }, context);
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session: home } = placeAndSession(await window.surface());
  await window.answered();
  await window.newSurface();
  const { session: surface } = placeAndSession(await window.inViewBut(home));
  await window.listing("Home", "New surface");
  return { who, window, place, home, surface };
}
async function eventually(holds: () => boolean, what: () => string): Promise<void> {
  for (let left = 600; !holds(); left--) {
    assert.ok(left > 0, what());
    await new Promise((done) => setTimeout(done, 50));
  }
}
/** Waits until Exo has begun `turns` turns in all: what naming there was to be has begun too. */
const turnsBegun = (turns: number) => eventually(() => model.turns.length >= turns, () => `Exo's turn ${String(turns)} began`);
const nameAsked = () => eventually(() => model.asked.length > 0, () => "a name was asked for");
/** Has `who` press a button and waits until Exo has that press: an act is passed on only once the ones before it have had their say on the name. */
async function oneActLater({ who, surface }: Pick<Opened, "who" | "surface">): Promise<void> {
  const words = `Go on ${randomUUID()}`;
  await send(server, who, surface, "press", words);
  await eventually(() => model.turns.some(({ messages }) => messages.some((message) => wordsOf(message).includes(words))), () => "Exo has the press");
}
/** Waits until the naming of `surface` is over: nothing writes a name there afterwards. */
const nameOver = (surface: SessionId) => eventually(() => namingOver.has(surface), () => "the naming is over");
/** Time for what should not come where nothing tells that it will not. */
const settled = () => new Promise((done) => setTimeout(done, 500));
const names = async (window: RoamWindow) => {
  const { title, sidebar } = await window.read();
  return [title, ...sidebar.map(({ name }) => name)];
};

/** A surface whose chosen model has an address of its own and is not one it uses. */
async function onUnreachable(name: string): Promise<Opened> {
  const opened = await onNewSurface(name);
  await chooseNamer(server, tom, scripted, "small");
  return opened;
}

// A suite, so that the time the server and the first page take is not counted as the first test's.
void describe("the name of a surface", () => {
  before(async () => {
    model = await namingModel();
    stops.unshift(model.close);
    server = await testServer({ plugins: [await namingPlugins(), TEST_MODEL_PROVIDER] }, context);
    stops.unshift(() => server.close(context));
    things = await thingsStore(server.host, context);
    tom = await owner(server, context);
    await setStartApp(server, tom);
    scripted = await setModel(server, tom, model.baseUrl, "small");
    faux = await testModelProvider(server, { workspace: things.pi, by: tom, script: ["Kitchen repaint"] }, context);
    stops.unshift(() => RoamWindow.closeAll());
    // The first window and session of a server also load the plugin's page and worker.
    await (await onNewSurface("Zoe")).window.close();
  });
  after(async () => {
    const errors = server.errors.map(String).filter((error) => !error.includes("a surface keeps the name New surface"));
    for (const stop of stops) await stop();
    assert.deepEqual(errors, [], "Pi Roam reported nothing but the names that failed");
  });

  void it("names a new surface once, from its first request, in the title and its row, by the model it uses, whose provider has an address of its own", async () => {
    const opened = await onNewSurface("Ann");
    const { who, window, surface } = opened;
    model.answers({ say: "\"Trip to Rome.\"\nmore" });
    await send(server, who, surface, "request", "Plan my trip to Rome");
    await window.titled("Trip to Rome");
    await window.listing("Home", "Trip to Rome");
    assert.equal(model.asked.length, 1);
    assert.match(model.asked[0]?.prompt ?? "", /Plan my trip to Rome/);
    model.answers({ say: "Something else" });
    await renameElsewhere(server, surface, "New surface");
    const before = model.turns.length;
    await send(server, who, surface, "comment", "And a hotel");
    await turnsBegun(before + 1);
    await oneActLater(opened);
    assert.deepEqual([model.asked.length, await names(window)], [1, ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("names nothing from a press, a look or a finished change, not even by Pi Roam itself, then names it from the first comment", async () => {
    const opened = await onNewSurface("Bea");
    const { who, window, surface } = opened;
    model.answers({ say: "Garden plan" });
    for (const kind of ["press", "look", "press with a finished change"] as const) {
      const before = model.turns.length;
      await send(server, who, surface, kind, "Go on");
      await turnsBegun(before + 1);
    }
    await oneActLater(opened);
    assert.deepEqual([model.asked.length, await names(window)], [0, ["New surface", "Home", "New surface"]]);
    await send(server, who, surface, "comment", "Which plants?");
    await window.titled("Garden plan");
    assert.equal(model.asked.length, 1);
    await window.close();
  });

  void it("keeps New surface when the call fails, asks no second time, and Exo answers all the same", async () => {
    const opened = await onNewSurface("Cas");
    const { who, window, surface } = opened;
    model.answers({ refuse: "no names today" });
    const before = model.turns.length;
    await send(server, who, surface, "request", "Help me");
    await turnsBegun(before + 1);
    await nameAsked();
    model.answers({ say: "Too late" });
    await send(server, who, surface, "request", "Help me more");
    await turnsBegun(before + 2);
    await oneActLater(opened);
    assert.deepEqual([model.asked.length, await names(window)], [1, ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("passes an act on to Exo, and the next one after it, when saving its first words fails or hangs", async () => {
    const { who, window, surface } = await onNewSurface("Lou");
    for (const words of [SAVE_FAILS, SAVE_HANGS]) {
      const before = model.turns.length;
      const from = Date.now();
      await send(server, who, surface, "request", words);
      await send(server, who, surface, "press", "Go on");
      await turnsBegun(before + 2);
      assert.ok(Date.now() - from < 10_000, `both acts reached Exo in ${String(Date.now() - from)} ms`);
    }
    assert.deepEqual([model.asked.length, await names(window)], [0, ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("lets a person's name win over one on its way, and holds up neither Exo nor the next act meanwhile", async () => {
    const { who, window, surface } = await onNewSurface("Dan");
    const release = model.hold({ say: "Exo's choice" });
    const before = model.turns.length;
    await send(server, who, surface, "request", "Plan a party");
    await send(server, who, surface, "press", "Go on");
    await turnsBegun(before + 2);
    assert.equal(model.asked.length, 1);
    assert.equal(await window.rename("  My   party "), "ok");
    await window.titled("My party");
    release();
    await nameOver(surface);
    assert.equal(await nameOf(server, surface), "My party");
    assert.deepEqual(await names(window), ["My party", "Home", "My party"]);
    await window.close();
  });

  void it("never asks for a surface that a person named before the first request, also New surface again", async () => {
    const opened = await onNewSurface("Eve");
    const { who, window, surface } = opened;
    model.answers({ say: "Exo's choice" });
    assert.equal(await window.rename("Mine"), "ok");
    await window.listing("Home", "Mine");
    assert.equal(await window.rename("New surface"), "ok");
    await window.titled("New surface");
    const before = model.turns.length;
    await send(server, who, surface, "request", "Do something");
    await turnsBegun(before + 1);
    await oneActLater(opened);
    assert.deepEqual([model.asked.length, await names(window)], [0, ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("offers no rename to who may only read, nor on a Home, and refuses one all the same", async () => {
    const { who, window, surface, home } = await onNewSurface("Fay");
    assert.equal(await window.rename("   "), "A surface's name cannot be empty.");
    const gus = await person(server, { name: "Gus" }, context);
    const by = { kind: "person", person: who.person } as const;
    await things.setRole({ workspace: surface as string as WorkspaceId, party: { kind: "person", person: gus.person }, role: "viewer", source: by, by }, context);
    const theirs = await RoamWindow.signedIn(server, gus);
    await theirs.open(`/at/w/${surface}`);
    await theirs.inView(surface);
    await settled();
    assert.equal(await theirs.mayRename(), false);
    await window.choose(home);
    await window.inView(home);
    assert.equal(await window.mayRename(), false);
    for (const [as, session] of [[gus, surface], [who, home]] as const) {
      const held = await (await server.client(as, context)).get(SurfaceName, { session }, context);
      assert.deepEqual(await held.rename({ name: "Taken" }, context), { ok: false, why: "notAllowed" });
      held.release();
    }
    assert.deepEqual((await window.read()).sidebar.map(({ name }) => name), ["Home", "New surface"]);
    await theirs.close();
    await window.close();
  });

  void it("leaves a name given elsewhere in Pi Roam while the model is asked", async () => {
    const { who, window, surface } = await onNewSurface("Hal");
    const release = model.hold({ say: "Exo's choice" });
    await send(server, who, surface, "request", "Plan a party");
    await nameAsked();
    await renameElsewhere(server, surface, "From the other screen");
    release();
    await nameOver(surface);
    assert.equal(await nameOf(server, surface), "From the other screen");
    await window.titled("From the other screen");
    await window.close();
  });

  void it("keeps nothing of a surface deleted while its name is asked for", async () => {
    const { who, window, surface } = await onNewSurface("Ida");
    const release = model.hold({ say: "Exo's choice" });
    await send(server, who, surface, "request", "Plan a party");
    await nameAsked();
    assert.ok(ownPlacesOf(server.dataDir, surface).includes("names"));
    await removeSession(server, surface);
    release();
    await nameOver(surface);
    await gone(server, surface, SENDING);
    await window.close();
  });

  void it("asks a model no surface uses, when its provider has a plain sign-in", async () => {
    const { who, window, surface } = await onNewSurface("Jon");
    await chooseNamer(server, tom, faux, "faux-thinking");
    await modelsSetting(server, tom, async ({ namerCanBeAsked }) => {
      assert.ok(namerCanBeAsked !== undefined);
      await until(namerCanBeAsked, (can) => can !== null, within("whether it can be asked", context));
      await eventually(() => namerCanBeAsked.value === "yes", () => `it can be asked, not ${String(namerCanBeAsked.value)}`);
    });
    await send(server, who, surface, "request", "Repaint my kitchen");
    await window.titled("Kitchen repaint");
    await window.listing("Home", "Kitchen repaint");
    assert.equal(model.asked.length, 0, "no other model was asked");
    await window.close();
  });

  void it("has the surface's own model make the name, in one call, when the chosen one has an address of its own and the surface does not use it", async () => {
    const opened = await onUnreachable("Kay");
    const { who, window, surface } = opened;
    model.answers({ say: "Week plan" });
    await send(server, who, surface, "request", "Plan my week");
    await window.titled("Week plan");
    await window.listing("Home", "Week plan");
    await oneActLater(opened);
    assert.deepEqual(model.asked.map((call) => call.model), ["scripted"]);
    await window.close();
  });

  void it("keeps New surface when the surface's own model fails in place of the chosen one, after one call in all", async () => {
    const opened = await onUnreachable("Max");
    const { who, window, surface } = opened;
    model.answers({ refuse: "no names today" });
    const before = model.turns.length;
    await send(server, who, surface, "request", "Plan my week");
    await turnsBegun(before + 1);
    await nameAsked();
    model.answers({ say: "Too late" });
    await send(server, who, surface, "request", "And the next");
    await turnsBegun(before + 2);
    await oneActLater(opened);
    assert.deepEqual([model.asked.map((call) => call.model), await names(window)], [["scripted"], ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("keeps New surface, and does not ask the surface's own model, when the chosen one can be asked and fails", async () => {
    const opened = await onUnreachable("Ole");
    const { who, window, surface } = opened;
    // A model the surface uses, though not in the conversation with Exo: it can be asked, and its calls are seen.
    await useBeside(server, who, surface, { provider: scripted, model: "small" }, { provider: scripted, model: "scripted" });
    model.answers({ refuse: "no names today" });
    await send(server, who, surface, "request", "Plan my week");
    await nameAsked();
    model.answers({ say: "Too late" });
    await send(server, who, surface, "request", "And the next");
    await oneActLater(opened);
    assert.deepEqual([model.asked.map((call) => call.model), await names(window)], [["small"], ["New surface", "Home", "New surface"]]);
    await window.close();
  });

  void it("tells the server's log no word of the provider's when its request is rejected", async (t) => {
    const { who, window, surface } = await onNewSurface("Pam");
    // An answer the test provider's own code fails on: its error quotes the start of these words.
    const broken = callsAnswer([]).replace("[]", "http://a.b/ is no list");
    const rejecting = await testModelProvider(server, { workspace: things.pi, by: tom, name: "Rejecting", script: [broken] }, context);
    await chooseNamer(server, tom, rejecting, "faux-1");
    const log = t.mock.method(console, "error");
    await send(server, who, surface, "request", "Plan my week");
    await nameOver(surface);
    const said = log.mock.calls.map((call) => call.arguments.map((part) => (part instanceof Error ? String(part.stack) : String(part))).join(" ")).filter((line) => line.includes("keeps the name New surface"));
    assert.equal(said.length, 1);
    assert.match(said[0] ?? "", /the request to the naming model failed/);
    assert.doesNotMatch(said[0] ?? "", /http:/);
    await window.close();
  });

  void it("asks once when two first requests come at the same moment", async () => {
    const opened = await onNewSurface("Quin");
    const { who, window, surface } = opened;
    model.answers({ say: "Party plan" });
    await requestAtOnce(server, who, surface, "Plan a party", "Plan the party's food");
    await oneActLater(opened);
    await nameOver(surface);
    await window.titled("Party plan");
    assert.equal(model.asked.length, 1);
    await window.close();
  });

  void it("says on the settings page which model names surfaces now, and why", async () => {
    const window = await RoamWindow.signedIn(server, tom);
    const path = await settingPath(server);
    const unsigned = await unsignedProvider(server, tom);
    for (const [provider, id, now, words] of [
      [faux, "faux-1", "yes", /This model names new surfaces now\./],
      [scripted, "small", "ownOnly", /differs\. A surface that uses this model is named by it\. Every other surface is named by the model it uses itself, because this model's provider has settings of its own, such as an address/],
      [scripted, "gone", "notOffered", /differs\. No provider of this Pi offers this model/],
      [unsigned, "small", "signIn", /Every surface is named by the model it uses itself now, because the provider of this model needs signing in again\./],
    ] as const) {
      await chooseNamer(server, tom, provider, id);
      assert.match(await window.settings(path, `[data-exo-names-now="${now}"]`), words);
    }
    await window.close();
  });

  void it("ships the default of config/defaults.toml: a changed one is the setting's after the next build", async () => {
    const from = fileURLToPath(new URL("../../../", import.meta.url));
    await modelsSetting(server, tom, async ({ shippedNamer }) => {
      assert.ok(shippedNamer !== undefined);
      assert.equal(await until(shippedNamer, () => true, within("the default", context)), `${built.provider}/${built.model}, ${built.thinking}`);
    });
    const root = await realpath(await mkdtemp(join(tmpdir(), "exo-defaults-")));
    try {
      const [page, bb] = ["plugins/roam-page-code", "plugins/bb-plugin-exosurface"];
      await mkdir(join(root, "config"));
      await writeFile(join(root, "config/defaults.toml"), '[models.namer]\nmodel = "anthropic/other"\nthinking = "low"\n');
      await cp(join(from, page), join(root, page), { recursive: true, filter: (path) => !["node_modules", "built"].includes(basename(path)) });
      await symlink(join(from, page, "node_modules"), join(root, page, "node_modules"));
      await symlink(join(from, bb), join(root, bb));
      await promisify(execFile)(process.execPath, [join(root, page, "build.ts")]);
      const next = (await import(pathToFileURL(join(root, page, "built/shipped-models.js")).href)) as typeof import("../../roam-page-code/built/shipped-models.js");
      assert.deepEqual(next.shippedNamer, { provider: "anthropic", model: "other", thinking: "low" });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  void it("takes the setting from who may only, and a change for the next surface named", async () => {
    const { who, window, surface } = await onNewSurface("Nia");
    const vic = await person(server, { name: "Vic", in: [things.pi], role: "editor" }, context);
    await modelsSetting(server, vic, async (held) => {
      assert.ok(held.namer !== undefined);
      assert.equal((await until(held.namer, () => true, within("the setting", context)))?.model, "scripted");
      assert.equal(held.setNamer, undefined, "an Editor of Pi reads it and may not change it");
    });
    await assert.rejects(chooseNamer(server, who, faux, "faux-1"), "someone with no role on Pi has no part in it");
    await chooseNamer(server, tom, faux, "faux-1");
    await send(server, who, surface, "request", "Repaint my kitchen");
    await window.titled("Kitchen repaint");
    assert.equal(model.asked.length, 0, "the model chosen before was not asked");
    await window.close();
  });

  // The last: the server the others use ends here.
  void it("asks no second time after a stop of the server while the model was asked", async () => {
    const { who, window, surface } = await onNewSurface("Rae");
    const release = model.hold({ say: "Too late" });
    await send(server, who, surface, "request", "Plan a party");
    await nameAsked();
    await window.close();
    server = await server.restart(context);
    release();
    await send(server, who, surface, "request", "And the food");
    await oneActLater({ who, surface });
    assert.deepEqual([model.asked.length, await nameOf(server, surface)], [1, "New surface"]);
  });
});
