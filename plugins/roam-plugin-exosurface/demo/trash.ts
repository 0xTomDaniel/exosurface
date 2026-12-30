// A surface deleted from its row, taken back with Undo, deleted again and gone at 168 hours, with what is stored of it before
// and after. Real: Pi Roam's server and page, the plugin, Chromium, every press. Set by the demo: the clock, and what stands
// on the surfaces.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { filled, gone } from "../test/removal.ts";
import { ownPlacesOf, storedRows } from "../test/stored.ts";
import { makeSession, placeAndSession, RoamWindow, setStartApp, startRoam } from "../test/support/roam-window.ts";
import { serverClock } from "../test/support/server-clock.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";

const HOUR = 3_600_000;
const START = Date.UTC(2027, 0, 4, 9, 30);

requireChromium();
runDemo(async () => {
  const clock = serverClock(START);
  const work = await mkdtemp(join(tmpdir(), "exo-trash-demo-"));
  let starting: Promise<TestServer> | undefined;
  closing("the window, the server and its data", async () => {
    clock.restore();
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => rm(work, { recursive: true, force: true })]) ended.push(...(await Promise.allSettled([end()])));
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ everything: true, dataDir: join(work, "data") })));
  const things = await thingsStore(server.host, context);
  await setStartApp(server, await owner(server, context));
  const mia = await person(server, { name: "Mia" }, context);
  const window = await RoamWindow.signedIn(server, mia);
  const at = (hours: number) => {
    clock.set(START + hours * HOUR);
    console.log(`The clock is set to ${new Date(clock.now()).toISOString()}.`);
  };
  const stored = (session: SessionId) => `${String(storedRows(server.dataDir, session).size)} rows, in ${ownPlacesOf(server.dataDir, session).join(", ") || "nothing"}`;
  const step = async <T>(what: string, look: () => Promise<T>): Promise<T> => {
    const seen = await limited(what, look);
    console.log(`  ok: ${what}`);
    return seen;
  };

  console.log(`The clock stands at ${new Date(START).toISOString()}.`);
  await window.open();
  const { place, session: home } = placeAndSession(await limited("Mia's Home", () => window.surface()));
  const plan = await makeSession(things, place, "Plan", mia);
  const notes = await makeSession(things, place, "Notes", mia);
  await filled(server, mia, plan);
  await filled(server, mia, notes);
  // Its words have a name of their own by now.
  const rows = (await limited("the sidebar", () => window.listing("Home", "Trip", "Trip"))).sidebar.length;
  assert.equal(rows, 3);
  console.log(`  stored of the surface to delete: ${stored(plan)}`);
  console.log(`  stored of the other one: ${stored(notes)}`);
  assert.equal(await window.rowMenu(home), undefined);
  console.log("  ok: Home's row has no menu");

  const first = await step("Mia presses Delete in the menu of its row; it leaves the sidebar", () => window.deleteSurface(plan));
  console.log(`      Exo says: ${first}`);
  await picture(window, "trash-deleted");
  await step("Undo: it is in the sidebar again", () => window.undoDelete("Home", "Trip", "Trip"));

  at(24);
  const second = await step("Mia deletes it again", () => window.deleteSurface(plan));
  console.log(`      Exo says: ${second}`);
  assert.notEqual(second, first, "a new full week");
  at(48);
  await step("Mia deletes the other one a day later", () => window.deleteSurface(notes));
  const both = await step("Trash lists both", () => window.trash(2));
  for (const row of both) console.log(`      ${row.join(" | ")}`);
  await picture(window, "trash-list");

  at(168);
  await step("168 hours after the first Delete, which was undone, both are still there", () => window.trash(2));
  clock.set(START + 192 * HOUR - 1);
  console.log("The clock is set to one millisecond before 168 hours after the second Delete.");
  await step("both are still there", () => window.trash(2));
  console.log(`  stored of it: ${stored(plan)}`);
  assert.notEqual(storedRows(server.dataDir, plan).size, 0);
  const kept = storedRows(server.dataDir, notes);

  at(192);
  const left = await step("168 hours after the second Delete it is gone from Trash by itself, the other one is still there", () => window.trash(1));
  for (const row of left) console.log(`      ${row.join(" | ")}`);
  await limited("nothing of it to be stored", () => gone(server, plan));
  assert.equal(await things.workspace(plan as string as typeof place, context), undefined);
  await picture(window, "trash-gone");
  console.log(`  stored of it: ${stored(plan)}`);
  console.log(`  stored of the other one: ${stored(notes)}`);
  assert.deepEqual(storedRows(server.dataDir, notes), kept);
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  for (const criterion of ["delete", "undo", "gone"]) console.log(`roam-home#acceptance-trash-${criterion}: ok`);
  console.log("trash: ok");
});
