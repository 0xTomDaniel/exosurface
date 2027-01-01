// Exo's sidebar in Pi Roam and moving between surfaces, printed step by step and checked. Real: Pi Roam's server, sign-in,
// roles, groups and page, the plugin, Chromium. Set by the demo, not by a person's hand: who shares what, and when a
// session was last active, and that Exo drew the itinerary.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ITS_LINES, ITS_VALUES, joinGroup, leaveGroup, makeGroup, makeSession, placeAndSession, putItinerary, RoamWindow, savedAs, selected, setStartApp, share, type Shown, startRoam, touch } from "../test/support/roam-window.ts";
import { requireChromium } from "./chromium.ts";
import { closing, limited, runDemo } from "./limits.ts";
import type { PageWords } from "./page-words.ts";
import { picture } from "./picture.ts";
import { signedInToModel } from "./signed-in.ts";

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
  console.log(`    title at the top: ${shown.title ?? "none"}`);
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

/** The same check, and what is written on the surface in view after it. */
async function reads(window: RoamWindow, what: string, look: () => Promise<Shown>): Promise<Shown> {
  const shown = await check(what, look);
  const { lines, values } = await window.written();
  console.log(`    written on it: ${lines.join(" | ") || "nothing"}`);
  for (const [line, value] of Object.entries(values)) console.log(`      ${line}: ${typeof value === "string" ? value : value ? "ticked" : "not ticked"}`);
  return shown;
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
  await putItinerary(server, home);
  await window.open(); // drawn while the page is open and blank, the first lines stand under the bar for now
  await limited("the itinerary on Home", () => window.holds(ITS_VALUES), window, CHECK_MS);
  await limited("the tick", () => window.tick("Tickets"), window, CHECK_MS); // off
  const work = {
    Home: { lines: ITS_LINES, values: { ...ITS_VALUES, Tickets: false } },
    Plan: { lines: ["Book the train"], values: {} },
  } as const;
  await limited("the tick to be off", () => window.holds(work.Home.values), window, CHECK_MS);
  await window.choose(plan);
  await window.inView(plan);
  await window.browser.click(".sheet .b.blank .txt");
  await window.type("Book the train");
  await limited("Plan's save", () => savedAs(server, plan, "Book the train"));
  await window.choose(home);
  console.log("Exo drew an itinerary on Nia's Home, and she took the tick off Tickets. She wrote a line on Plan. Below each check is what the surface in view shows.");
  const inView = async (session: SessionId, name: keyof typeof work) => {
    await window.inView(session);
    await window.says(...work[name].lines);
    await window.holds(work[name].values);
    await window.listing("Home", "Plan");
    const shown = await window.named(name);
    assert.deepEqual([shown.title, selected(shown)], [name, name]);
    assert.equal(placeAndSession(shown).session, session);
    return shown;
  };
  const atPlan = () => inView(plan, "Plan");
  const atNiasHome = () => inView(home, "Home");

  console.log("switch: Home, Plan, Home again in one window");
  await reads(window, "she starts on Home", atNiasHome);
  await window.choose(plan);
  const chosen = await reads(window, "Plan's row opens Plan", atPlan);
  await window.choose(home);
  await reads(window, "Home's row opens Home again", atNiasHome);
  await window.browser.back();
  await reads(window, "Back shows Plan", atPlan);

  await window.browser.reload();
  await reads(window, "a reload keeps Plan selected", atPlan);

  console.log("home: the start address, after Plan was used last");
  await window.open();
  await reads(window, "it opens Home, and no app chooser, coding view or chat transcript of Pi Roam's was drawn on the way", async () => {
    const shown = await atNiasHome();
    assert.equal(shown.address, address);
    assert.deepEqual(shown.roamScreens, []);
    return shown;
  });
  await picture(window, "start-address-home");

  console.log(`link: Plan's address, ${chosen.address}`);
  await window.open(chosen.address);
  await reads(window, "it opens Plan, selected, with its own title and its saved work", atPlan);
  await window.browser.reload();
  await reads(window, "after a reload Plan is still selected, with its own title and its saved work", atPlan);
  await picture(window, "link-plan-reloaded");
  await check("the browser has one tab after all of it", async () => {
    assert.equal(await window.tabs(), 1);
    return window.read();
  });
  assert.deepEqual(window.browser.errors, []);
  console.log("roam-home#acceptance-home, roam-home#acceptance-switch, roam-home#acceptance-link: ok");
}

async function itinerary(stage: Stage): Promise<void> {
  const { server, things } = stage;
  const { who, window, home, place } = await atHome(stage, await person(server, { name: "Nia" }, context));
  const trip = await makeSession(things, place, "Trip", who);
  await putItinerary(server, trip);
  await window.listing("Home", "Trip");
  /** Trip in view, with all its blocks and values. */
  const whole = (shownIn: RoamWindow) => async () => {
    const shown = await shownIn.inView(trip);
    await shownIn.says(...ITS_LINES);
    await shownIn.holds(ITS_VALUES);
    assert.equal(selected(shown), "Trip");
    return shownIn.read();
  };

  console.log("Exo drew an itinerary on Nia's surface Trip.");
  await window.choose(trip);
  await reads(window, "she opens Trip", whole(window));
  await window.newSurface();
  await reads(window, "she presses New surface, and a blank one is in view", async () => {
    await window.inViewBut(home, trip);
    await window.blank();
    return window.listing("Home", "New surface", "Trip");
  });
  await window.choose(trip);
  await reads(window, "she returns to Trip: the itinerary is whole", whole(window));
  console.log("shared-page#acceptance-page-lasts: ok");

  const { address } = await window.read();
  console.log("She closes her window and opens Trip again in a new one.");
  const later = await RoamWindow.signedIn(server, who);
  await window.close(); // second: Pi Roam's driver ends Chromium with its last page
  await later.open(address);
  await reads(later, "Trip shows its blocks", whole(later));
  await check("the Exo circle is there, and no Exo block, last-message banner, chat column, transcript or open message box", async () => {
    assert.ok((await later.words()).circle, "no Exo circle");
    assert.deepEqual(await later.asks(), []);
    const shown = await later.read();
    assert.deepEqual(shown.roamScreens, []);
    const { content, title, told, other, outside } = await later.browser.evaluate<PageWords>("person.page()");
    // Beside the surface: her own name, which is Pi Roam's, and the sidebar. On it: its title, its line on Exo and its blocks.
    assert.deepEqual({ content, title, told, other, outside }, {
      content: ITS_LINES, title: ["Trip"], told: ["Exo can edit here. A purple edge marks its changes."], other: [], outside: ["Nia", "New surface", "Home", "New surface", "Trip", "Trash"],
    });
    return shown;
  });
  console.log(`    Exo circle: ${(await later.words()).circle ? "shown" : "not shown"}`);
  console.log(`    message boxes, fields to fill in and dialogs: ${(await later.asks()).join(" ") || "none"}`);
  console.log(`    every word on the page: ${(await later.words()).all.join(" | ")}`);
  await picture(later, "trip-reopened");
  assert.deepEqual([...window.browser.errors, ...later.browser.errors], []);
  console.log("shared-page#acceptance-no-chat: ok");
}

async function emptied(stage: Stage): Promise<void> {
  const { server, things } = stage;
  const { who, window, home, place } = await atHome(stage, await person(server, { name: "Nia" }, context));
  const trip = await makeSession(things, place, "Trip", who);
  await putItinerary(server, trip);
  await window.listing("Home", "Trip");
  console.log("Exo drew an itinerary on Nia's surface Trip.");
  await window.choose(trip);
  await reads(window, "she opens Trip", async () => {
    await window.inView(trip);
    await window.says(...ITS_LINES);
    return window.named("Trip");
  });
  await limited("the press", () => window.clear(), window, CHECK_MS);
  await reads(window, "she presses Clear all but kept: nothing is left on it", async () => {
    await window.blank();
    return window.read();
  });
  await limited("its save", () => savedAs(server, trip));
  await window.choose(home);
  await check("she goes Home", async () => {
    await window.inView(home);
    return window.named("Home");
  });
  const empty = async (what: string) => {
    await reads(window, `${what}: its title is still at the top, and the writing area is empty`, async () => {
      await window.inView(trip);
      await window.blank();
      const shown = await window.named("Trip");
      assert.equal(shown.title, "Trip");
      return shown;
    });
    const { all } = await window.words(), drawn = await window.drawnByStyle();
    console.log(`    every word on the page: ${all.join(" | ")}`);
    console.log(`    words only the style draws on the surface, as a starter line would be: ${drawn.join(" | ") || "none"}`);
    // Her own name is Pi Roam's; then the sidebar, and the surface with its line on Exo and its buttons, its title and the circle.
    assert.deepEqual([all, drawn], [["Nia", "New surface", "Home", "Trip", "Trash", "Exo can edit here. A purple edge marks its changes.", "Outline", "Versions", "Removed 4", "Clear all but kept", "Pause Exo", "Trip", "Exo"], []]);
    console.log("  ok: there is no starter line");
  };
  await window.choose(trip);
  await empty("she opens Trip again");
  await window.browser.reload();
  await empty("and after a reload");
  await picture(window, "trip-emptied");
  assert.deepEqual(window.browser.errors, []);
  console.log("shared-page#acceptance-empty-again: ok");
}

const JOURNEYS = { list, "saved-work": savedWork, itinerary, emptied } as const;

const [name, ...rest] = process.argv.slice(2);
if ((name !== "list" && name !== "saved-work" && name !== "itinerary" && name !== "emptied") || rest.length > 0) {
  console.error("usage: demo/navigation list|saved-work|itinerary|emptied");
  process.exit(2);
}
requireChromium();
runDemo(async () => {
  const work = await mkdtemp(join(tmpdir(), "exo-navigation-demo-"));
  let starting: Promise<TestServer> | undefined;
  const models: (() => Promise<void>)[] = [];
  closing("the windows, the server and its data", async () => {
    // Each is tried, also when one before it failed.
    const ended = [];
    for (const end of [() => RoamWindow.closeAll(), async () => (await starting)?.close(context), ...models, () => rm(work, { recursive: true, force: true })]) {
      ended.push(...(await Promise.allSettled([end()])));
    }
    const failed = ended.flatMap((one) => (one.status === "rejected" ? [one.reason as unknown] : []));
    if (failed.length > 0) throw new AggregateError(failed, "the demo did not clean up");
  });
  const server = await limited("Pi Roam's start", () => (starting = startRoam({ everything: true, dataDir: join(work, "data") })));
  const tom = await owner(server, context);
  await setStartApp(server, tom);
  models.push(await signedInToModel(server, tom));
  await JOURNEYS[name]({ server, tom, things: await thingsStore(server.host, context) });
  assert.deepEqual(server.errors, [], "Pi Roam reported no error");
  console.log(`navigation ${name}: ok`);
});
