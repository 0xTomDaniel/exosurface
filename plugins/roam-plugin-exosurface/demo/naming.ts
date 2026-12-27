// A surface's name, printed step by step and checked. Real: Pi Roam's server, sign-in, session worker and page, Exo's app and
// sidebar, what the plugin saves, Chromium, the naming call. What stands in is printed first.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { chooseNamer, namingModel, rename } from "../test/support/naming.ts";
import { placeAndSession, RoamWindow, selected, setModel, setStartApp, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";

/** The longest one step waits for the page or the model. */
const STEP_MS = 30_000;
/** Time for a name that should not come. */
const QUIET_MS = 2_000;
const LINE = "Rome in May";
const REQUEST = "Plan three days there with my parents";

type Model = Awaited<ReturnType<typeof namingModel>>;
interface Journey {
  readonly server: TestServer;
  readonly model: Model;
  readonly who: PagePerson;
  readonly window: RoamWindow;
}
const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);

async function show({ window, model }: Journey, when: string): Promise<readonly [inView: string | undefined, rows: readonly string[], calls: number]> {
  const shown = await window.read();
  const inView = selected(shown);
  const rows = shown.sidebar.map(({ name }) => name);
  console.log(`${when}:\n    surface in view: ${inView ?? "none"}\n    sidebar: ${rows.join(", ")}\n    naming calls: ${String(model.asked.length)}`);
  return [inView, rows, model.asked.length];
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
  await step(window, "its row", () => window.named("New surface"));
  return made;
}
/** Her first message, on the page itself: a line, and a comment on it. */
async function request({ window }: Journey): Promise<void> {
  console.log(`She types "${LINE}" on the surface and comments on it: "${REQUEST}"`);
  await step(window, "the blank surface", () => window.blank());
  await window.type(LINE);
  await step(window, "her comment", () => window.comment(LINE, REQUEST));
}

async function named(journey: Journey): Promise<void> {
  const { window, model } = journey;
  await newSurface(journey);
  await show(journey, "a new surface");
  model.answers({ say: "Three days in Rome" });
  await request(journey);
  await step(window, "the row", () => window.listing("Home", "Three days in Rome"));
  const before = model.turns.length;
  await window.type("Add a rest day");
  await window.enter();
  await until("Exo's turn", () => model.turns.length > before);
  await quiet();
  await check("its row shows a short name, asked for once, also after a second message", async () => {
    assert.deepEqual(await show(journey, "after a request and a comment"), ["Three days in Rome", ["Home", "Three days in Rome"], 1]);
  });

  await newSurface(journey);
  console.log("On another new surface the model refuses the naming call.");
  model.answers({ refuse: "The scripted model refuses this request." });
  const turns = model.turns.length;
  await request(journey);
  await until("the naming call", () => model.asked.length > 0);
  await until("Exo's turn", () => model.turns.length > turns);
  await quiet();
  await check("a failed naming call leaves New surface, is not tried again, and Exo works on the request all the same", async () => {
    const [inView, rows, calls] = await show(journey, "after the refusal");
    assert.deepEqual([inView, rows.filter((row) => row === "New surface").length, calls], ["New surface", 1, 1]);
  });
}

async function renamed(journey: Journey): Promise<void> {
  const { server, who, window, model } = journey;
  const raced = await newSurface(journey);
  const release = model.hold({ say: "Three days in Rome" });
  await request(journey);
  await until("the naming call", () => model.asked.length > 0);
  console.log('The model is asked for a name and held. She names the surface "Our trip" meanwhile.');
  assert.deepEqual(await step(window, "her name to be taken", () => rename(server, who, raced, "Our trip")), { ok: true });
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
  assert.deepEqual(await step(window, "her name to be taken", () => rename(server, who, early, "Summer")), { ok: true });
  const turns = model.turns.length;
  await request(journey);
  await until("Exo's turn", () => model.turns.length > turns);
  await quiet();
  await window.browser.reload();
  await step(window, "the surface again", () => window.inView(early));
  await step(window, "the name", () => window.named("Summer"));
  await check("a name she gave before the first request stays, and no model is asked (the behaviour of roam-home#acceptance-rename)", async () => {
    const [inView, rows, calls] = await show(journey, "after Exo is done and a reload");
    assert.deepEqual([inView, [...rows].sort(), calls], ["Summer", ["Home", "Our trip", "Summer"], 0]);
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
  console.log("  her rename: sent by the call the surface's title is to make. The title at the top is not built yet, so names are read in the sidebar.");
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
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ dataDir: join(work, "data") })));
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
