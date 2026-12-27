// Exo working on a surface the person has left, printed step by step and checked. Real: Pi Roam's server, sign-in, session
// worker and page, the plugin, Chromium, the person's press. Scripted: the model, held mid-turn until the demo lets it go.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { drawButton, makeSession, placeAndSession, RoamWindow, setModel, setStartApp, type Shown, startRoam } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { heldModel, type HeldModel } from "./working-model.ts";

/** The longest one step waits for the page or the model. */
const STEP_MS = 30_000;
const REQUEST = "Plan the trip";

const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);

function show(when: string, { sidebar }: Shown): void {
  console.log(`${when}:`);
  console.log(`    selected: ${sidebar.find((row) => row.current)?.name ?? "none"}`);
  for (const { name, mark } of sidebar) console.log(`    ${name}: ${mark ?? "no mark"}`);
}

/** One criterion's check on its own line; the first that does not hold ends the demo. */
async function check(window: RoamWindow, criterion: string, what: string, holds: () => Promise<void>): Promise<void> {
  try {
    await step(window, what, holds);
    console.log(`  ok: roam-home#${criterion}: ${what}`);
  } catch (error) {
    console.log(`  FAILED: roam-home#${criterion}: ${what}`);
    throw error;
  }
}

async function working(server: TestServer, model: HeldModel): Promise<void> {
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
  const mia = await person(server, { name: "Mia" }, context);
  const window = await step(undefined, "Mia's browser", () => RoamWindow.signedIn(server, mia));
  await window.open();
  const { place, session: home } = placeAndSession(await step(window, "Mia's Home", () => window.surface()));
  const plan = await makeSession(await thingsStore(server.host, context), place, "Plan", mia);
  await drawButton(server, plan, REQUEST);
  await step(window, "Plan's row", () => window.listing("Home", "Plan"));
  await window.choose(plan);
  const before = await step(window, "Plan", () => window.inView(plan));
  show("before, Mia on Plan", before);
  assert.deepEqual(before.sidebar.map(({ mark }) => mark), [undefined, undefined], "nothing works yet");

  console.log(`Mia sends her request: she presses "${REQUEST}" on Plan's page, with the mouse.`);
  console.log("  Stands in: Exo's app has only a placeholder for the surface, so the press is made on the same surface in Pi Roam's");
  console.log("  own view of it, and she then goes back to Plan in Exo. The demo drew the page, as Exo's page tool does.");
  await step(window, "the press", () => window.press(before.address));
  await step(window, "Exo's turn to reach the model", () => model.asked(REQUEST));
  console.log("The model has the request and is held: Exo is mid-turn.");
  await window.open(before.address);
  await step(window, "Plan again", () => window.inView(plan));
  await window.choose(home);
  await step(window, "Home", () => window.inView(home));
  await check(window, "acceptance-working", "Home stays selected, and Plan, which she left, shows as working", async () => {
    const during = await window.marked(plan);
    show("during, Mia on Home", during);
    assert.equal(during.session, home);
    assert.deepEqual(during.sidebar.map(({ name, current, mark }) => [name, current, mark]), [["Home", true, undefined], ["Plan", false, "Working"]]);
  });

  await step(window, "the model's answer", () => model.answer(REQUEST));
  console.log("The model is let go: Exo finishes on Plan.");
  await check(window, "acceptance-finished", "Home is still in view, and Plan no longer shows as working", async () => {
    const after = await window.marked();
    show("after, Mia on Home", after);
    assert.equal(after.session, home);
    assert.deepEqual(after.sidebar.map(({ name, current, mark }) => [name, current, mark]), [["Home", true, undefined], ["Plan", false, undefined]]);
  });
  assert.deepEqual(window.browser.errors, [], "the page reported no error");
}

if (process.argv.length > 2) {
  console.error("usage: demo/working");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const model = await heldModel();
  const work = await mkdtemp(join(tmpdir(), "exo-working-demo-"));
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
  await working(server, model);
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("working: ok");
});
