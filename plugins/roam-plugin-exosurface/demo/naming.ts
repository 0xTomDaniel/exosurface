// A surface's name, printed step by step and checked. Real: Pi Roam's server, sign-in, session worker and page, Exo's app and
// sidebar, what the plugin saves, Chromium, the naming call. What stands in is printed first.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { chooseNamer, namingModel, PLAN, REQUEST, writesPlan } from "../test/support/naming.ts";
import { placeAndSession, RoamWindow, setModel, setStartApp, share, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";

/** The longest one step waits for the page or the model. */
const STEP_MS = 30_000;
/** Time for a name that should not come. */
const QUIET_MS = 2_000;
type Model = Awaited<ReturnType<typeof namingModel>>;
interface Journey {
  readonly server: TestServer;
  readonly things: TestThings;
  readonly model: Model;
  readonly who: PagePerson;
  readonly window: RoamWindow;
}
const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);

/** Prints what she sees, and how often a model was asked for the name of the surface in view. */
async function show({ window, model }: Journey, when: string) {
  const { title, sidebar } = await window.read();
  const { lines } = await window.written();
  const seen = { title, row: sidebar.find(({ current }) => current)?.name, rows: sidebar.map(({ name }) => name), isField: await window.mayRename(), lines, calls: model.asked.length };
  console.log(`${when}:\n    title at the top: ${title ?? "none"} (${seen.isField ? "she can type in it" : "it cannot be typed in"})\n    selected row: ${seen.row ?? "none"}\n    sidebar: ${seen.rows.join(", ")}\n    on the surface: ${lines.join(" | ") || "nothing"}\n    naming calls: ${String(seen.calls)}`);
  return seen;
}

/** One check on its own line; the first that does not hold ends the demo. */
function check(what: string, holds: () => void): void {
  try {
    holds();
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
  await step(window, "the blank surface", () => window.blank());
  await step(window, "its title and row", () => window.named("New surface"));
  return made;
}
/** Her first message, at Exo's circle. */
async function request({ window }: Journey): Promise<void> {
  console.log(`She asks Exo at its circle: "${REQUEST}"`);
  await step(window, "her request", () => window.ask(REQUEST));
}
/** Exo wrote the plan, and its turn has ended: no row has the mark of Exo at work. */
async function finished({ window }: Journey): Promise<void> {
  await step(window, "the plan", () => window.says(REQUEST, ...PLAN));
  await step(window, "Exo to finish", () => window.marked());
  console.log("Exo has finished.");
}

async function named(journey: Journey): Promise<void> {
  const { window, model } = journey;
  await step(window, "Home", () => window.named("Home"));
  await show(journey, "Mia is on Home");
  await newSurface(journey);
  await show(journey, "she presses New surface");
  model.answers({ say: "Two days in Rome" });
  await request(journey);
  await finished(journey);
  await step(window, "the name", () => window.named("Two days in Rome"));
  const done = await show(journey, "after her first message");
  await picture(window, "naming-named");
  check("the new surface shows the plan", () => { assert.deepEqual(done.lines, [REQUEST, ...PLAN]); });
  check("its title and its row show the same short name", () => { assert.deepEqual([done.title, done.row], ["Two days in Rome", "Two days in Rome"]); });
  const [asked] = model.asked;
  console.log(`    what the naming model was asked: ${JSON.stringify(asked?.prompt)}`);
  check("the name was asked for once, from her first message", () => {
    assert.equal(done.calls, 1);
    assert.ok(asked?.prompt.includes(REQUEST));
  });
  console.log("roam-home#acceptance-name: ok");

  const before = model.turns.length;
  model.answers({ say: "Another name" });
  await step(window, "her comment", () => window.comment(REQUEST, "Add a rest day"));
  await until("Exo's turn", () => model.turns.length > before);
  await quiet();
  const later = await show(journey, 'after a second message, the comment "Add a rest day"');
  check("a second message names nothing", () => { assert.deepEqual([later.title, later.row, later.calls], ["Two days in Rome", "Two days in Rome", 1]); });

  await newSurface(journey);
  console.log("On another new surface the model refuses the naming call.");
  model.answers({ refuse: "The scripted model refuses this request." });
  await request(journey);
  await until("the naming call", () => model.asked.length > 0);
  await finished(journey);
  await quiet();
  const refused = await show(journey, "after the refusal");
  check("a failed naming call leaves New surface, is not tried again, and Exo works on the request all the same", () => {
    assert.deepEqual([refused.title, refused.row, refused.calls, refused.lines], ["New surface", "New surface", 1, [REQUEST, ...PLAN]]);
  });
}

async function renamed(journey: Journey): Promise<void> {
  const { server, things, who, window, model } = journey;
  const raced = await newSurface(journey);
  const release = model.hold({ say: "Two days in Rome" });
  await request(journey);
  await until("the naming call", () => model.asked.length > 0);
  const waiting = await show(journey, "the model is asked for a name, and its answer is held");
  check("the surface waits for its automatic name", () => { assert.deepEqual([waiting.title, waiting.row, waiting.calls], ["New surface", "New surface", 1]); });
  console.log('She clicks the title, types "Our trip" over it and presses Enter.');
  await step(window, "her rename", () => window.retitle("Our trip"));
  await step(window, "her name", () => window.named("Our trip"));
  await show(journey, "before the model has answered");
  release();
  console.log('The model answers "Two days in Rome". She reloads.');
  await quiet();
  await window.browser.reload();
  await step(window, "the surface again", () => window.inView(raced));
  await step(window, "its lines", () => window.says(REQUEST, ...PLAN));
  const kept = await show(journey, "after the reload");
  check("the surface still has the name she chose, at its title and in its row", () => { assert.deepEqual([kept.title, kept.row], ["Our trip", "Our trip"]); });
  console.log("roam-home#acceptance-rename-race: ok");

  const early = await newSurface(journey);
  await show(journey, "another new surface, with no message yet");
  model.answers({ say: "Two days in Rome" });
  console.log('She types "Summer" over the title and presses Enter.');
  await step(window, "her rename", () => window.retitle("Summer"));
  await step(window, "her name", () => window.named("Summer"));
  await request(journey);
  await finished(journey);
  await quiet();
  console.log("She reloads.");
  await window.browser.reload();
  await step(window, "the surface again", () => window.inView(early));
  await step(window, "its lines", () => window.says(REQUEST, ...PLAN));
  const summer = await show(journey, "after the reload");
  check("the title at the top and the sidebar show the name she chose", () => { assert.deepEqual([summer.title, summer.row], ["Summer", "Summer"]); });
  check("no model was asked for a name", () => { assert.equal(summer.calls, 0); });
  await inBoth(window, "naming-own");
  console.log("roam-home#acceptance-rename: ok");

  const long = "Summer ".repeat(40).trim();
  console.log(`She types a name of ${String(long.length)} letters over the title and presses Enter.`);
  await step(window, "her rename", () => window.retitle(long));
  await step(window, "why it was not taken", () => window.refuses("This name is too long."));
  await step(window, "the saved name", () => window.named("Summer"));
  await show(journey, 'she reads "This name is too long."');
  await picture(window, "naming-refused");
  console.log("  ok: a refused rename: the saved name is back, and she reads why");

  const gus = await person(server, { name: "Gus" }, context);
  await share(things, early, { kind: "person", person: gus.person }, who, "viewer");
  const theirs = await step(undefined, "Gus's browser", () => RoamWindow.signedIn(server, gus));
  await theirs.open(`/at/w/${early}`);
  await step(theirs, "the surface", () => theirs.inView(early));
  await step(theirs, "its name", () => theirs.named("Summer"));
  await step(theirs, "its lines", () => theirs.says(REQUEST, ...PLAN));
  await quiet();
  const viewed = await show({ ...journey, window: theirs }, "Gus, who may only view it, opens it");
  await inBoth(theirs, "naming-viewer");
  check("who may only view it reads the name and cannot type in it", () => { assert.deepEqual([viewed.title, viewed.isField], ["Summer", false]); });
  assert.deepEqual(theirs.browser.errors, []);
  await theirs.close();

  await window.open();
  await step(window, "Home", () => window.named("Home"));
  await step(window, "Home's page", () => window.blank());
  await quiet();
  const home = await show(journey, "she opens Home");
  await inBoth(window, "naming-home");
  check("Home keeps its name: its title cannot be typed in", () => { assert.deepEqual([home.title, home.row, home.isField], ["Home", "Home", false]); });
}

/** A picture in light and one in dark. */
async function inBoth(window: RoamWindow, name: string): Promise<void> {
  for (const colors of ["dark", "light"] as const) {
    await window.browser.colorScheme(colors);
    await picture(window, `${name}-${colors}`);
  }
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
  console.log("Stands in: the model, scripted, on this machine. It writes the plan, and gives the names printed here. The surface uses it, and it is the one chosen for names.");
  const model = await namingModel(writesPlan);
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
  await journey({ server, things: await thingsStore(server.host, context), model, who, window });
  assert.deepEqual(window.browser.errors, [], "the page reported no error");
  console.log(`naming ${String(name)}: ok`);
});
