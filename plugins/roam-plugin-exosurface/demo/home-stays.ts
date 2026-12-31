// A person's Home that nobody can delete, and the work saved on it (roam-home#acceptance-home-stays), printed step by step and
// checked. Real: Pi Roam's server, its own screens and calls, the plugin, Chromium, the pi.json in the test server's own
// folder. Set by the demo, not by a person's hand: that Exo drew the itinerary. Scripted: the model, which has Exo try.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { HomeKeeperKind, HomesStayKind } from "../home/stays/contract.ts";
import { areArchived, exoTries, REFUSED as EXO_REFUSED, runsWhatIsSaid } from "../test/support/exo-tries.ts";
import { agentWithAdmin, archive, inside, ITS_LINES, ITS_VALUES, livesIn, lockIs, makeSession, moving, placeAndSession, putItinerary, remove, RoamWindow, setModel, setStartApp, startRoam, thingOf } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import { picture } from "./picture.ts";
import { type ScriptedModel, scriptedModel } from "./scripted-model.ts";

const STEP_MS = 30_000;
/** What Pi Roam's own screens say when the lock refuses. */
const REFUSED = "Something in it is kept by pi.json: move it out first.";
const ACTS = ["remove", "archive"] as const;
/** What is saved on Mia's Home: what Exo drew, and the tick she took off. */
const WORK = { lines: ITS_LINES, values: { ...ITS_VALUES, Tickets: false } };
const SAID = { remove: "deletes", archive: "archives" };

/** Exo's script to name a Home, by both of Pi Roam's ways. */
const renames = (home: SessionId) => `await each("Home's name", () => tools[S + "configure"]({ session: "${home}", name: "By Exo" }));
await each("Home's name, the other way", () => tools[W + "rename"]({ workspace: "${home}", name: "By Exo" }));`;

const step = <T>(window: RoamWindow | undefined, what: string, work: () => Promise<T>): Promise<T> => limited(what, work, window, STEP_MS);
const workspaceOf = (session: SessionId) => session as string as WorkspaceId;

async function homeStays(server: TestServer, model: ScriptedModel): Promise<TestServer> {
  const { pi } = await thingsStore(server.host, context);
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await setModel(server, tom, model.baseUrl);
  const mia = await person(server, { name: "Mia" }, context);
  await step(undefined, "the lock in pi.json", () => lockIs(server, true));
  console.log("The server starts. It has put the lock into the Pi's own pi.json, which was not there:");
  console.log((await readFile(join(server.dataDir, "pi.json"), "utf8")).replace(/^(?=.)/gmu, "    "));

  const hers = await step(undefined, "Mia's browser", () => RoamWindow.signedIn(server, mia));
  await hers.open();
  const first = await step(hers, "Mia's Home", () => hers.surface());
  const { place, session } = placeAndSession(first);
  const home = workspaceOf(session);
  console.log(`Mia opens Exo: Home is ${session}. Exo draws an itinerary on it, and she takes the tick off Tickets.`);
  await putItinerary(server, session);
  await hers.open();
  await step(hers, "the itinerary", () => hers.holds(ITS_VALUES));
  await step(hers, "the tick", () => hers.tick("Tickets"));
  const showWork = async (on: RoamWindow) => {
    await step(on, "the work saved on Home", async () => {
      await on.says(...WORK.lines);
      await on.holds(WORK.values);
    });
    const { lines, values } = await on.written();
    assert.deepEqual({ lines, values }, WORK);
    console.log(`      lines on it: ${lines.join(" | ")}`);
    console.log(`      values on it: ${Object.entries(values).map(([line, value]) => `${line} ${typeof value === "string" ? value : value ? "ticked" : "not ticked"}`).join(" | ")}`);
  };
  await showWork(hers);
  const sameHome = async (on: RoamWindow) => {
    await on.open();
    const { address } = await step(on, "Home again", () => on.surface());
    assert.equal(address, first.address);
    console.log(`  ok: Mia opens Exo again: the same Home, ${session}`);
    await showWork(on);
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
    const told = await step(hers, `Mia ${SAID[act]} Home`, () => hers.railAct(first.address, home, act));
    console.log(`  Mia ${SAID[act]} her Home, and Pi Roam's screen says: ${told}`);
    assert.equal(told, "nothing");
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

  await his.open(first.address); // Pi Roam's own view of Plan would keep its worker up, and so hide that Exo is at rest.
  for (const [where, its, other] of [["Home", session, plan], ["Plan", plan, session]] as const) {
    console.log(`Exo itself, asked by Mia on ${where}, with the tools it has there, from a script of its own:`);
    const told = await step(hers, `Exo to try on ${where}`, () => exoTries({ server, model }, mia, its, { other, more: renames(session) }));
    for (const [what, why] of Object.entries(told)) console.log(`  ${what}: ${why}`);
    assert.deepEqual(told, { ...EXO_REFUSED, "Home's name": EXO_REFUSED.folder, "Home's name, the other way": EXO_REFUSED.folder });
    assert.deepEqual(await areArchived(server, session, plan), [false, false]);
    assert.equal(await inside(server, mia, home, (held) => Promise.resolve(held.info.value.name)), "Home");
    console.log("  ok: neither Home nor Plan is archived or gone once Exo's turn is over, and Home is still named so");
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
  await picture(again, "home-after-all-of-it");
  assert.deepEqual(again.browser.errors, [], "the page reported no error");
  console.log("roam-home#acceptance-home-stays: ok");
  return next;
}

if (process.argv.length > 2) {
  console.error("usage: demo/home-stays");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-home-stays-demo-"));
  const model = await scriptedModel(runsWhatIsSaid);
  let server: TestServer | undefined;
  closing("the windows, the server and its data", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => server?.close(context), () => model.close(), () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  server = await limited("Pi Roam's start", () => startRoam({ everything: true, dataDir: join(work, "data") }));
  server = await homeStays(server, model);
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log("home-stays: ok");
});
