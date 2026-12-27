// A person's Home that nobody can delete (roam-home#acceptance-home-stays), printed step by step and checked. Real: Pi Roam's
// server, its own screens and calls, the plugin, Chromium, the pi.json in the test server's own folder. Not shown here: that
// the work saved on Home is whole, as Exo's app still has a placeholder where the surface will be.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { HomeKeeperKind, HomesStayKind } from "../home/stays/contract.ts";
import { agentWithAdmin, archive, livesIn, lockIs, makeSession, moving, placeAndSession, remove, RoamWindow, setStartApp, startRoam, thingOf } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";

const STEP_MS = 30_000;
/** What Pi Roam's own screens say when the lock refuses. */
const REFUSED = "Something in it is kept by pi.json: move it out first.";
const ACTS = ["remove", "archive"] as const;
const SAID = { remove: "deletes", archive: "archives" };

const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);
const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

async function homeStays(server: TestServer): Promise<TestServer> {
  const { pi } = await thingsStore(server.host, context);
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  const mia = await person(server, { name: "Mia" }, context);
  await step(undefined, "the lock in pi.json", () => lockIs(server, true));
  console.log("The server starts. It has put the lock into the Pi's own pi.json, which was not there:");
  console.log((await readFile(join(server.dataDir, "pi.json"), "utf8")).replace(/^(?=.)/gmu, "    "));

  const hers = await step(undefined, "Mia's browser", () => RoamWindow.signedIn(server, mia));
  await hers.open();
  const first = await step(hers, "Mia's Home", () => hers.surface());
  const { place, session } = placeAndSession(first);
  const home = workspaceOf(session);
  console.log(`Mia opens Exo: Home is ${session}.`);
  const sameHome = async (on: RoamWindow) => {
    await on.open();
    const { address } = await step(on, "Home again", () => on.surface());
    assert.equal(address, first.address);
    console.log(`  ok: Mia opens Exo again: the same Home, ${session}`);
  };

  const plan = await makeSession(await thingsStore(server.host, context), place, "Plan", mia);
  await hers.open(first.address.replace(session, plan));
  const { address: beside } = await step(hers, "Plan", () => hers.inView(plan));
  const his = await step(undefined, "the owner's browser", () => RoamWindow.signedIn(server, tom));
  console.log("In Pi Roam's own coding app, with the mouse, on the row's menu, another surface in view:");
  for (const [who, window, its, said] of [
    ["Mia", hers, "her Home", REFUSED],
    ["Mia", hers, "the place it is in", "not offered"],
    ["an owner of the Pi", his, "Mia's Home", REFUSED],
    ["an owner of the Pi", his, "the place it is in", REFUSED],
  ] as const) {
    for (const act of ACTS) {
      const told = await step(window, `${who} ${SAID[act]} ${its}`, () => window.railAct(beside, its === "the place it is in" ? place : home, act));
      console.log(`  ${who} ${SAID[act]} ${its}: ${told}`);
      assert.equal(told, said);
    }
  }
  await sameHome(hers);
  console.log("The same with her Home itself in view:");
  for (const act of ACTS) {
    console.log(`  Mia ${SAID[act]} her Home, and Pi Roam's screen says: ${await step(hers, `Mia ${SAID[act]} Home`, () => hers.railAct(first.address, home, act))}`);
    await sameHome(hers);
  }

  console.log("An agent with Admin in the Pi and in Mia's place, with the calls its tools make:");
  const refused = async (told: string, act: Promise<unknown>) => {
    const why = await act.then(() => "WENT THROUGH", (error: unknown) => (error instanceof Error ? error.message : String(error)));
    console.log(`  ${told}: ${why}`);
    assert.match(why, /is kept while .* is locked by pi/u);
  };
  const agent: PiRoamPrincipal = await agentWithAdmin(server, tom, place);
  for (const [its, parent, workspace] of [["Mia's Home", place, home], ["the place it is in", pi, place]] as const) {
    await refused(`it deletes ${its}`, remove(server, agent, parent, workspace));
    await refused(`it archives ${its}`, archive(server, agent, parent, workspace));
  }
  await sameHome(hers);

  const keeper = await thingOf(server, mia, HomeKeeperKind, home);
  console.log("Mia moves what keeps her Home out of it, into her place.");
  const since = performance.now();
  await moving(server, mia, place, (move, ctx) => move.moveThing({ thing: keeper, from: home }, ctx));
  await step(hers, "it to be back", () => livesIn(server, keeper, home));
  console.log(`  ok: it is back in Home ${(performance.now() - since).toFixed(0)} ms after she began, with nobody acting`);
  await refused("Mia deletes her Home then", remove(server, mia, place, home));

  const read = await step(his, "the switch in the settings", async () => his.homesStay(pi, await thingOf(server, tom, HomesStayKind, pi)));
  console.log(`An owner reads in Pi Roam's settings, Exo Homes stay: ${read}`);
  assert.deepEqual([...hers.browser.errors, ...his.browser.errors], [], "the pages reported no error");
  await RoamWindow.closeAll();
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");

  console.log("The server stops and starts again on the same data.");
  const next = await limited("Pi Roam's next start", () => server.restart(context));
  await step(undefined, "the lock again", () => lockIs(next, true));
  await refused("Mia deletes her Home", remove(next, mia, place, home));
  const again = await step(undefined, "Mia's browser again", () => RoamWindow.signedIn(next, mia));
  await sameHome(again);
  return next;
}

if (process.argv.length > 2) {
  console.error("usage: demo/home-stays");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-home-stays-demo-"));
  let server: TestServer | undefined;
  closing("the windows, the server and its data", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => server?.close(context), () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  server = await limited("Pi Roam's start", () => startRoam({ dataDir: join(work, "data") }));
  server = await homeStays(server);
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("home-stays: ok");
});
