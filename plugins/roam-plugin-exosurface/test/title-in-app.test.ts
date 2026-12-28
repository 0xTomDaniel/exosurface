// A surface's name at the title in Exo's app, where a person reads it and renames it, at the Exo app in a browser on Pi Roam's
// offline test server with a real session worker and a scripted model: roam-home#acceptance-name, -rename, -rename-race and -link.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, NAME_MAX, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, targetPath, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { editable } from "./applied-again.ts";
import { chooseNamer, nameOf, nameOver, namingModel, PLAN, rename, REQUEST, tellsOver, writesPlan } from "./support/naming.ts";
import { ITS_LINES, ITS_VALUES, makeSession, placeAndSession, putItinerary, RoamWindow, setModel, setStartApp, share, startRoam } from "./support/roam-window.ts";

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
let plugins: Awaited<ReturnType<typeof editable>>;
let model: Awaited<ReturnType<typeof namingModel>>;

interface Opened {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly home: SessionId;
  readonly place: WorkspaceId;
  readonly surface: SessionId;
}

/** A person of their own for a test, who pressed New surface and has it in view, blank. */
async function onNewSurface(name: string): Promise<Opened> {
  model.asked.length = 0;
  const who = await person(server, { name }, context);
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session: home } = placeAndSession(await window.surface());
  await window.newSurface();
  const { session: surface } = placeAndSession(await window.inViewBut(home));
  await window.blank();
  await window.named("New surface");
  return { who, window, home, place, surface };
}

// A suite, so that the time the server and the first page take is not counted as the first test's.
void describe("the title of a surface in Exo's app", () => {
  before(async () => {
    model = await namingModel(writesPlan);
    plugins = await editable();
    await tellsOver(plugins.folder);
    server = await startRoam({ everything: true, plugin: plugins.folder });
    things = await thingsStore(server.host, context);
    tom = await owner(server, context);
    await setStartApp(server, tom);
    await chooseNamer(server, tom, await setModel(server, tom, model.baseUrl), "scripted");
    await (await onNewSurface("Zed")).window.close(); // the first window of a server also builds the plugin's page
  });
  after(async () => {
    try {
      await RoamWindow.closeAll();
      assert.deepEqual(server.errors, []);
    } finally {
      try { await server.close(context); } finally { await model.close(); await plugins.remove(); }
    }
  });

  void it("roam-home#acceptance-name: a short request for a plan brings the plan, and one short name at the title and in the row", async () => {
    const { window } = await onNewSurface("Ann");
    model.answers({ say: "Two days in Rome" });
    await window.ask(REQUEST);
    await window.says(REQUEST, ...PLAN);
    await window.marked(); // Exo has finished
    const { title, sidebar } = await window.named("Two days in Rome");
    assert.deepEqual([title, sidebar.map(({ name }) => name)], ["Two days in Rome", ["Home", "Two days in Rome"]]);
    assert.equal(model.asked.length, 1);
    assert.match(model.asked[0]?.prompt ?? "", new RegExp(REQUEST));
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-rename-race: a name typed at the title while the model is asked stays, also after its answer and a reload", async () => {
    const { window, surface } = await onNewSurface("Dan");
    const release = model.hold({ say: "Exo's choice" });
    await window.ask(REQUEST);
    await window.says(REQUEST, ...PLAN);
    await window.marked();
    assert.equal(model.asked.length, 1);
    await window.retitle("  Our   trip ");
    await window.named("Our trip");
    release();
    await nameOver(surface);
    await window.browser.reload();
    await window.inView(surface);
    await window.says(REQUEST, ...PLAN);
    await window.named("Our trip");
    assert.deepEqual([await nameOf(server, surface), model.asked.length], ["Our trip", 1]);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-rename: a name typed at the title before any message stays, at the title and in the row, after a request and a reload", async () => {
    const { window, surface } = await onNewSurface("Mia");
    model.answers({ say: "Exo's choice" });
    await window.retitle("Summer");
    await window.named("Summer");
    await window.ask(REQUEST);
    await window.says(REQUEST, ...PLAN);
    await window.marked(); // Exo has finished
    await window.browser.reload();
    await window.inView(surface);
    await window.says(REQUEST, ...PLAN);
    const { title, sidebar } = await window.named("Summer");
    assert.deepEqual([title, sidebar.map(({ name }) => name), model.asked.length], ["Summer", ["Home", "Summer"], 0]);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-link: a surface opened by its link is selected with its own title and work, also after a reload", async () => {
    const { who, window, place } = await onNewSurface("Lea");
    const trip = await makeSession(things, place, "Trip", who);
    await putItinerary(server, trip);
    await window.open(`/at/w/${trip}`);
    for (const reload of [false, true]) {
      if (reload) await window.browser.reload();
      await window.inView(trip);
      await window.says(...ITS_LINES);
      await window.holds(ITS_VALUES);
      const { title, sidebar } = await window.named("Trip");
      assert.deepEqual([title, sidebar.filter(({ current }) => current).map(({ name }) => name)], ["Trip", ["Trip"]]);
    }
    assert.deepEqual(window.browser.errors, []);
  });

  void it("roam-home#acceptance-link: an owner of the Pi who has no row for a surface reads its title too, and a new one as it comes", async () => {
    const { who, window, place } = await onNewSurface("Ben");
    const trip = await makeSession(things, place, "Trip", who);
    await putItinerary(server, trip);
    const theirs = await RoamWindow.signedIn(server, tom);
    await theirs.open(`/at/w/${trip}`);
    await theirs.inView(trip);
    await theirs.says(...ITS_LINES);
    const { sidebar } = await theirs.titled("Trip");
    assert.deepEqual(sidebar.map(({ name, current }) => [name, current]), [["Home", false]]);
    await window.open(`/at/w/${trip}`);
    await window.inView(trip);
    await window.retitle("Rome");
    await theirs.titled("Rome");
    assert.deepEqual([...window.browser.errors, ...theirs.browser.errors], []);
  });

  void it("asks no model for a surface a person named New surface again", async () => {
    const { window } = await onNewSurface("Eve");
    model.answers({ say: "Exo's choice" });
    await window.retitle("Mine");
    await window.named("Mine");
    await window.retitle("New surface");
    await window.named("New surface");
    await window.ask(REQUEST);
    await window.says(REQUEST, ...PLAN);
    await window.marked();
    assert.deepEqual([(await window.read()).title, model.asked.length], ["New surface", 0]);
    assert.deepEqual(window.browser.errors, []);
  });

  void it("shows the saved name again when a rename is refused, with the reason, and when nothing was typed", async () => {
    const { window, surface } = await onNewSurface("Fay");
    await window.retitle("Garden");
    await window.named("Garden");
    await window.retitle("x".repeat(NAME_MAX + 1));
    await window.refuses("This name is too long.");
    await window.named("Garden");
    await window.retitle(" ");
    await window.named("Garden");
    assert.equal(await nameOf(server, surface), "Garden");
    assert.deepEqual(window.browser.errors, []);
  });

  void it("is no field on a Home, nor for who may only view the surface, whom the server refuses too", async () => {
    const { who, window, surface, home } = await onNewSurface("Gil");
    await window.retitle("Garden");
    await window.named("Garden");
    const gus = await person(server, { name: "Gus" }, context);
    await share(things, surface, { kind: "person", person: gus.person }, who, "viewer");
    const theirs = await RoamWindow.signedIn(server, gus);
    await theirs.open(`/at/w/${surface}`);
    await theirs.inView(surface);
    await theirs.named("Garden");
    await window.choose(home);
    await window.inView(home);
    await window.blank();
    await window.named("Home");
    for (const [as, session] of [[gus, surface], [who, home]] as const) assert.deepEqual(await rename(server, as, session, "Taken"), { ok: false, why: "notAllowed" });
    assert.deepEqual([await theirs.mayRename(), await window.mayRename()], [false, false]);
    assert.equal((await theirs.read()).title, "Garden");
    assert.deepEqual([...window.browser.errors, ...theirs.browser.errors], []);
  });

  void it("keeps a name typed at the title right before another row, or New surface, is pressed", async () => {
    const { window, home, surface } = await onNewSurface("Hal");
    await window.typeTitle("Garden");
    await window.choose(home); // at once: no Enter, and nothing waits for the save
    await window.inView(home);
    await window.listing("Home", "Garden");
    await window.choose(surface);
    await window.inView(surface);
    await window.named("Garden");
    await window.typeTitle("Balcony");
    await window.newSurface();
    await window.inViewBut(home, surface);
    await window.named("New surface");
    await window.listing("Home", "New surface", "Balcony");
    assert.deepEqual(window.browser.errors, []);
  });

  void it("takes a rename in Pi Roam's own view of the session too", async () => {
    const { window, home, place, surface } = await onNewSurface("Kim");
    const own = (session: SessionId) => window.open(targetPath([things.pi, place, session as string as WorkspaceId], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView }));
    await own(surface);
    await window.retitle("Garden");
    await window.titled("Garden");
    await window.open(`/at/w/${surface}`);
    await window.inView(surface);
    await window.named("Garden");
    await own(home);
    await window.titled("Home");
    await window.browser.wait(`document.querySelector(".sheet .b.blank .txt")?.contentEditable === "plaintext-only"`);
    assert.equal(await window.mayRename(), false);
    assert.deepEqual(window.browser.errors, []);
  });
});
