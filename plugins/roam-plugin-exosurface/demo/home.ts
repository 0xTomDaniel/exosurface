// What a person sees when they open Exo in Pi Roam (roam-home#acceptance-first), printed step by step and checked. Real:
// Pi Roam's server, sign-in and page, the plugin, Chromium. Not shown here: the surface itself, which is a placeholder.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { requireChromium } from "./chromium.ts";
import { placeAndSession, RoamWindow, setStartApp, type Shown, startRoam } from "../test/support/roam-window.ts";

const SECONDS = 150;

function show(step: string, shown: Shown): Shown {
  console.log(`${step}\n  address: ${shown.address}\n  session: ${shown.session ?? "none in view"}`);
  console.log(`  sidebar: ${shown.sidebar.map((row) => `${row.name} [${row.icon ?? "no"} icon]${row.current ? " (in view)" : ""}`).join(", ") || "empty"}`);
  if (shown.problem !== null) console.log(`  Exo says: ${shown.problem}`);
  return shown;
}

function onlyHome(shown: Shown): void {
  assert.deepEqual(shown.sidebar, [{ name: "Home", icon: "home", current: true }], "the sidebar lists Home once, with its icon");
  assert.deepEqual(shown.roamScreens, [], "none of Pi Roam's own screens was drawn on the way");
}

async function play(server: TestServer): Promise<void> {
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  const things = await thingsStore(server.host, context);
  const decoy = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  console.log(`decoy: another session named Home, made first\n  session: ${decoy}`);

  const window = await RoamWindow.signedIn(server, tom);
  await window.open();
  const first = show("first open of /", await window.surface());
  onlyHome(first);
  // Where QC keeps a demo's proof.
  const proof = process.env["QC_SCREENSHOTS"];
  if (proof !== undefined && proof !== "") {
    const picture = join(proof, "roam-home.png");
    await window.browser.screenshot(picture);
    console.log(`  picture: ${picture}`);
  }
  assert.notEqual(first.session, decoy, "the decoy is not taken for Home");
  await window.close();

  const again = await RoamWindow.signedIn(server, tom);
  await again.open();
  assert.deepEqual(show("closed, then / opened again", await again.surface()), first, "the same Home");
  await again.close();

  const mia = await person(server, { name: "Mia" }, context);
  const [one, two] = await Promise.all([RoamWindow.signedIn(server, mia), RoamWindow.signedIn(server, mia)]);
  await Promise.all([one.open(), two.open()]);
  const left = show("another person's first open, two windows at once: window 1", await one.surface());
  const right = show("window 2", await two.surface());
  onlyHome(left);
  assert.deepEqual(right, left, "both windows show one Home");
  assert.notEqual(left.session, first.session, "each person has a Home of their own");
  await two.close();

  const { place, session } = placeAndSession(left);
  await things.setArchived({ workspace: session, parent: place, archived: true }, context);
  await one.open();
  const unreadable = show("her Home archived, / opened again", await one.problem());
  assert.match(unreadable.problem ?? "", /can't read your Home/u);
  assert.equal(unreadable.session, null, "no other Home in its stead");
  await things.setArchived({ workspace: session, parent: place, archived: false }, context);
  await one.open();
  assert.equal(show("restored, / opened again", await one.surface()).session, left.session, "the same Home as before");
  await one.close();
  assert.deepEqual(server.errors, []);
}

requireChromium();
const work = await mkdtemp(join(tmpdir(), "exo-home-demo-"));
let server: TestServer | undefined;
const stop = Promise.withResolvers<never>();
const timer = setTimeout(() => { stop.reject(new Error(`not done after ${String(SECONDS)} s`)); }, SECONDS * 1000);
for (const signal of ["SIGINT", "SIGTERM"] as const) process.once(signal, () => { stop.reject(new Error(`stopped by ${signal}`)); });
let failed = false;
try {
  const starting = startRoam({ dataDir: join(work, "data") }).then((started) => (server = started));
  await Promise.race([starting.then(play), stop.promise]);
  console.log("home: ok");
} catch (error) {
  failed = true;
  console.error(`home: FAILED: ${error instanceof Error ? error.message : String(error)}`);
} finally {
  clearTimeout(timer);
  // Each is tried, also when one before it failed.
  for (const end of [() => RoamWindow.closeAll(), () => server?.close(context), () => rm(work, { recursive: true, force: true })]) {
    try {
      await end();
    } catch (error) {
      failed = true;
      console.error(`home: FAILED to clean up: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
process.exit(failed ? 1 : 0);
