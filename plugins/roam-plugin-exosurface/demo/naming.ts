// A surface's name, printed step by step and checked. Real: Pi Roam's server, sign-in, session worker and page, Exo's app and
// sidebar, what the plugin saves, Chromium, the naming call. What stands in is printed first.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { chooseNamer, namingModel, namingPlugins, send } from "../test/support/naming.ts";
import { placeAndSession, RoamWindow, setModel, setStartApp, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";

/** The longest one step waits for the page or the model. */
const STEP_MS = 30_000;
/** Time for a name that should not come. */
const QUIET_MS = 2_000;
const REQUEST = "Plan three days in Rome with my parents";

type Model = Awaited<ReturnType<typeof namingModel>>;
interface Journey {
  readonly server: TestServer;
  readonly model: Model;
  readonly who: PagePerson;
  readonly window: RoamWindow;
}
const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);

async function show({ window, model }: Journey, when: string): Promise<readonly [title: string | null, rows: readonly string[], calls: number]> {
  const { title, sidebar } = await window.read();
  const rows = sidebar.map(({ name }) => name);
  console.log(`${when}:\n    title: ${title ?? "none"}\n    sidebar: ${rows.join(", ")}\n    naming calls: ${String(model.asked.length)}`);
  return [title, rows, model.asked.length];
}

/** One check on its own line; the first that does not hold ends the demo. */
async function check(what: string, holds: () => Promise<void>): Promise<void> {
  try {
    await holds();
    console.log(`  ok: ${what}`);
  } catch (error) {
    console.log(`  FAILED: ${what}`);
    throw error;
  }
}

const quiet = () => new Promise((done) => setTimeout(done, QUIET_MS));
async function until(what: string, holds: () => boolean): Promise<void> {
  await step(undefined, what, async () => {
    while (!holds()) await new Promise((done) => setTimeout(done, 50));
  });
}

/** Presses New surface and gives the surface it opens. */
async function newSurface({ window, model }: Journey): Promise<SessionId> {
  model.asked.length = 0;
  const { session } = placeAndSession(await step(window, "the surface in view", () => window.surface()));
  await step(window, "New surface to be ready", () => window.answered());
  await window.newSurface();
  const made = placeAndSession(await step(window, "the new surface", () => window.inViewBut(session))).session;
  await step(window, "its title", () => window.titled("New surface"));
  return made;
}
async function request(journey: Journey, surface: SessionId): Promise<void> {
  console.log(`She sends her first request: "${REQUEST}"`);
  await step(journey.window, "the request to be kept", () => send(journey.server, journey.who, surface, "request", REQUEST));
}

async function named(journey: Journey): Promise<void> {
  const { window, model } = journey;
  const surface = await newSurface(journey);
  await show(journey, "a new surface");
  model.answers({ say: "Three days in Rome" });
  await request(journey, surface);
  await step(window, "the name", () => window.titled("Three days in Rome"));
  await step(window, "the row", () => window.listing("Home", "Three days in Rome"));
  await send(journey.server, journey.who, surface, "comment", "Add a rest day");
  await quiet();
  await check("the title and the row show the same short name, asked for once, also after a second message", async () => {
    assert.deepEqual(await show(journey, "after a request and a comment"), ["Three days in Rome", ["Home", "Three days in Rome"], 1]);
  });

  const other = await newSurface(journey);
  console.log("On another new surface the model refuses the naming call.");
  model.answers({ refuse: "The scripted model refuses this request." });
  const turns = model.turns.length;
  await request(journey, other);
  await until("the naming call", () => model.asked.length > 0);
  await until("Exo's turn", () => model.turns.length > turns);
  await quiet();
  await check("a failed naming call leaves New surface, is not tried again, and Exo works on the request all the same", async () => {
    const [title, rows, calls] = await show(journey, "after the refusal");
    assert.deepEqual([title, rows.filter((row) => row === "New surface").length, calls], ["New surface", 1, 1]);
  });
}

async function renamed(journey: Journey): Promise<void> {
  const { window, model } = journey;
  const raced = await newSurface(journey);
  const release = model.hold({ say: "Three days in Rome" });
  await request(journey, raced);
  await until("the naming call", () => model.asked.length > 0);
  console.log('The model is asked for a name and held. She names the surface "Our trip" meanwhile.');
  assert.equal(await step(window, "her name to be taken", () => window.rename("Our trip")), "ok");
  release();
  console.log("The model answers. She reloads.");
  await quiet();
  await window.browser.reload();
  await step(window, "the surface again", () => window.inView(raced));
  await step(window, "the row", () => window.listing("Home", "Our trip"));
  await check("a name she gave while Exo's was on its way stays (the behaviour of roam-home#acceptance-rename-race)", async () => {
    assert.deepEqual(await show(journey, "after the reload"), ["Our trip", ["Home", "Our trip"], 1]);
  });

  const early = await newSurface(journey);
  console.log('On another new surface she gives the name "Summer" before any message.');
  assert.equal(await step(window, "her name to be taken", () => window.rename("Summer")), "ok");
  const turns = model.turns.length;
  await request(journey, early);
  await until("Exo's turn", () => model.turns.length > turns);
  await quiet();
  await window.browser.reload();
  await step(window, "the surface again", () => window.inView(early));
  await step(window, "the name", () => window.titled("Summer"));
  await check("a name she gave before the first request stays, and no model is asked (the behaviour of roam-home#acceptance-rename)", async () => {
    const [title, rows, calls] = await show(journey, "after Exo is done and a reload");
    assert.deepEqual([title, [...rows].sort(), calls], ["Summer", ["Home", "Our trip", "Summer"], 0]);
  });
}

const JOURNEYS = { name: named, rename: renamed } as const;
const [name, ...rest] = process.argv.slice(2);
const journey = name === "name" || name === "rename" ? JOURNEYS[name] : undefined;
if (journey === undefined || rest.length > 0) {
  console.error("usage: demo/naming name|rename");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  console.log("Stands in, so this proves no criterion yet:");
  console.log("  the title: a plain test title takes the place of the surface's own screen, by that screen's interface.");
  console.log("  the request: no page can send one yet, so a button's press by the signed-in person is kept as a request.");
  console.log("  the model: scripted, on this machine. The surface uses it, and it is the one chosen for names.");
  const model = await namingModel();
  const work = await mkdtemp(join(tmpdir(), "exo-naming-demo-"));
  let starting: Promise<TestServer> | undefined;
  closing("the window, the server, its data and the model", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => model.close(), () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const plugin = await namingPlugins();
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ plugin, dataDir: join(work, "data") })));
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await chooseNamer(server, tom, await setModel(server, tom, model.baseUrl), "scripted");
  const who = await person(server, { name: "Mia" }, context);
  const window = await step(undefined, "Mia's browser", () => RoamWindow.signedIn(server, who));
  await window.open();
  await journey({ server, model, who, window });
  assert.deepEqual(window.browser.errors, [], "the page reported no error");
  console.log(`naming ${String(name)}: ok`);
});
