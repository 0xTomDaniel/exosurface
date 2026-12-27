// Exo's sidebar in Pi Roam and moving between surfaces, printed step by step and checked. Real: Pi Roam's server, sign-in,
// roles, groups and page, the plugin, Chromium. Set by the demo, not by a person's hand: who shares what, and when a
// session was last active. What is written on a surface: demo/new-surface.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { joinGroup, leaveGroup, makeGroup, makeSession, placeAndSession, RoamWindow, savedAs, selected, setStartApp, share, type Shown, startRoam, touch } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";

/** The longest one check waits for the page. */
const CHECK_MS = 30_000;

interface Stage {
  readonly server: TestServer;
  readonly things: TestThings;
  readonly tom: PagePerson;
}

interface AtHome {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly home: SessionId;
  readonly place: WorkspaceId;
  readonly address: string;
}

function show(shown: Shown): void {
  console.log(`    sidebar: ${shown.sidebar.map((row) => `${row.name}${row.icon === null ? "" : ` [${row.icon} icon]`}${row.current ? " (selected)" : ""}`).join(" | ")}`);
  console.log(`    in view: ${shown.session === null ? "no surface" : `session ${shown.session}`}   address: ${shown.address}`);
  if (shown.problem !== null) console.log(`    Exo says: ${shown.problem}`);
}

/** One check on its own line, once `look` gave what the window shows; the first that does not hold ends the demo. */
async function check(what: string, look: () => Promise<Shown>): Promise<Shown> {
  try {
    const shown = await limited(what, look, undefined, CHECK_MS);
    console.log(`  ok: ${what}`);
    show(shown);
    return shown;
  } catch (error) {
    console.log(`  FAILED: ${what}`);
    throw error;
  }
}

async function atHome({ server }: Stage, who: PagePerson): Promise<AtHome> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const shown = await limited(`${who.name}'s Home`, () => window.surface());
  const { place, session } = placeAndSession(shown);
  return { who, window, home: session, place, address: shown.address };
}

const party = ({ person: id }: PagePerson) => ({ kind: "person", person: id }) as const;

async function list(stage: Stage): Promise<void> {
  const { server, things, tom } = stage;
  const mia = await atHome(stage, await person(server, { name: "Mia" }, context));
  const { window } = mia;

  console.log("Mia makes Plan, Notes and Budget. A coding session and a session only named Surface stand outside her place.");
  const [plan, notes, budget] = [await makeSession(things, mia.place, "Plan", mia.who), await makeSession(things, mia.place, "Notes", mia.who), await makeSession(things, mia.place, "Budget", mia.who)];
  await makeSession(things, things.pi, "Coding", mia.who);
  await makeSession(things, things.pi, "Surface", mia.who);
  const now = Date.now();
  await touch(things, plan, now + 1000);
  await touch(things, budget, now + 2000);
  await touch(things, notes, now + 3000);
  await check("Home first, then latest activity; the coding session and the one only named Surface are absent", async () => {
    const shown = await window.listing("Home", "Notes", "Budget", "Plan");
    assert.deepEqual(shown.sidebar.map((row) => row.icon), ["home", null, null, null]);
    return shown;
  });
  await window.choose(plan);
  await check("opening Plan moves no row", async () => {
    await window.inView(plan);
    return window.listing("Home", "Notes", "Budget", "Plan");
  });
  await things.renameWorkspace({ workspace: plan, name: "Trip plan" }, context);
  await check("renaming it moves no row", () => window.listing("Home", "Notes", "Budget", "Trip plan"));
  await touch(things, plan, now + 4000);
  await check("activity in it moves it up", () => window.listing("Home", "Trip plan", "Notes", "Budget"));

  console.log("Tom owns the Pi, and so could open every surface of Mia's. A share changes nothing in that, so his list follows it at that surface's next change.");
  const toms = await atHome(stage, tom);
  await share(things, budget, party(tom), mia.who);
  await touch(things, budget, now + 4100);
  await check("Tom sees the one surface shared with him, and none of Mia's others", () => toms.window.listing("Home", "Budget"));
  await things.unsetRole({ workspace: budget, party: party(tom) }, context);
  await touch(things, budget, now + 4200);
  await check("the share ends while his window is open: the row goes at Budget's next activity", () => toms.window.listing("Home"));
  await toms.window.open(`/at/w/${budget}`);
  await check("he can still open it by its link: hidden, not locked", async () => {
    await toms.window.inView(budget);
    return toms.window.listing("Home");
  });

  console.log("Gil is in the group Crew.");
  const gil = await atHome(stage, await person(server, { name: "Gil" }, context));
  const crew = await makeGroup(things, "Crew", gil.who);
  await share(things, mia.place, { kind: "group", group: crew }, mia.who);
  await gil.window.open(`/at/w/${budget}`);
  await check("Crew gets a role on Mia's whole place: Gil can open Budget", () => gil.window.inView(budget));
  await share(things, notes, { kind: "group", group: crew }, mia.who);
  await touch(things, notes, now + 4300); // he could open it before, so his list follows at its next change too
  await check("Notes itself is shared with Crew: it is his only new row, so the place's role added none, Mia's Home included", () => gil.window.listing("Home", "Notes"));
  await gil.window.choose(notes);
  await check("he opens it", () => gil.window.inView(notes));
  await leaveGroup(things, crew, gil.who);
  await check("taken out of Crew: the row and the surface go at once", async () => {
    await gil.window.listing("Home");
    const shown = await gil.window.problem();
    assert.equal(shown.session, null);
    assert.match(shown.problem ?? "", /no longer available/u);
    return shown;
  });
  await joinGroup(things, crew, gil.who);
  await check("back in Crew: the row is back", () => gil.window.listing("Home", "Notes"));

  console.log("Kim has nothing shared yet.");
  const kim = await atHome(stage, await person(server, { name: "Kim" }, context));
  await share(things, budget, party(kim.who), mia.who);
  await check("Budget shared with Kim: it is there at once, and Mia's Home is not listed", () => kim.window.listing("Home", "Budget"));
  await things.unsetRole({ workspace: budget, party: party(kim.who) }, context);
  await check("the share ends: the row goes at once", () => kim.window.listing("Home"));
  await share(things, budget, party(kim.who), mia.who);
  await touch(things, mia.home, now + 5000);
  await share(things, mia.home, party(kim.who), mia.who);
  await check("Mia's Home itself shared: an ordinary row below Kim's own, without the Home icon", async () => {
    const shown = await kim.window.listing("Home", "Home", "Budget");
    assert.deepEqual(shown.sidebar.map((row) => row.icon), ["home", null, null]);
    return shown;
  });
}

async function savedWork(stage: Stage): Promise<void> {
  const { server, things } = stage;
  const { who, window, home, place, address } = await atHome(stage, await person(server, { name: "Nia" }, context));
  const plan = await makeSession(things, place, "Plan", who);
  await window.listing("Home", "Plan");
  const work = { Home: "Call the bank", Plan: "Book the train" } as const;
  await window.type(work.Home);
  await limited("Home's save", () => savedAs(server, home, work.Home));
  await window.choose(plan);
  await window.inView(plan);
  await window.browser.click(".exo-editor .sheet");
  await window.type(work.Plan);
  await limited("Plan's save", () => savedAs(server, plan, work.Plan));
  await window.choose(home);
  console.log(`Nia wrote "${work.Home}" on Home and "${work.Plan}" on Plan. Each check below finds the surface's own words on it.`);
  const inView = async (session: SessionId, name: keyof typeof work) => {
    await window.inView(session);
    await window.says(work[name]);
    const shown = await window.listing("Home", "Plan");
    assert.equal(selected(shown), name);
    assert.equal(placeAndSession(shown).session, session);
    return shown;
  };
  const atPlan = () => inView(plan, "Plan");
  const atNiasHome = () => inView(home, "Home");

  console.log("switch: Home, Plan, Home again in one window");
  await window.choose(plan);
  const chosen = await check("Plan's row opens Plan", atPlan);
  await window.choose(home);
  await check("Home's row opens Home again", atNiasHome);
  await window.browser.back();
  await check("Back shows Plan", atPlan);

  console.log("link: Plan's address");
  await window.browser.reload();
  await check("a reload keeps Plan selected", atPlan);

  console.log("home: the start address, after Plan was used last");
  await window.open();
  await check("it opens Home, and none of Pi Roam's own screens on the way", async () => {
    const shown = await atNiasHome();
    assert.equal(shown.address, address);
    assert.deepEqual(shown.roamScreens, []);
    return shown;
  });
  await window.open(chosen.address);
  await check("the link opens Plan", atPlan);
  await check("the browser has one tab after all of it", async () => {
    assert.equal(await window.tabs(), 1);
    return window.read();
  });
  console.log("roam-home#acceptance-switch: ok");
  console.log("NOT SHOWN: a value kept on Home (-home; test/surface-in-app.test.ts shows it) and the title at the top (-link).");
}

const JOURNEYS = { list, "saved-work": savedWork } as const;

const [name, ...rest] = process.argv.slice(2);
if ((name !== "list" && name !== "saved-work") || rest.length > 0) {
  console.error("usage: demo/navigation list|saved-work");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-navigation-demo-"));
  let starting: Promise<TestServer> | undefined;
  closing("the windows, the server and its data", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ dataDir: join(work, "data") })));
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  await JOURNEYS[name]({ server, tom, things: await thingsStore(server.host, context) });
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log(`navigation ${name}: ok`);
});
