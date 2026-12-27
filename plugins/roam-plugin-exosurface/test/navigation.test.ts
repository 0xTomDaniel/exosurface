// roam-home#acceptance-list, and this plugin's part of -home, -switch and -link, at the Exo app in a browser on Pi Roam's
// offline test server. The surface itself is a placeholder: which session, row, name and address are real, saved work is not shown.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { openHome } from "../home/open-home.ts";
import { childrenOf, copyStoppingBefore, joinGroup, leaveGroup, makeGroup, makeSession, placeAndSession, RoamWindow, setStartApp, share, type Shown, startRoam, type StoppingCopy, touch } from "./support/roam-window.ts";

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
before(async () => {
  server = await startRoam();
  things = await thingsStore(server.host, context);
  tom = await owner(server, context);
  await setStartApp(server, tom);
});
after(async () => {
  try {
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});

interface Opened {
  readonly who: PagePerson;
  readonly window: RoamWindow;
  readonly home: SessionId;
  readonly place: WorkspaceId;
  readonly address: string;
}

/** `who` with Exo open on their Home. */
async function atHome(who: PagePerson): Promise<Opened> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const shown = await window.surface();
  const { place, session } = placeAndSession(shown);
  return { who, window, home: session, place, address: shown.address };
}

const newcomer = async (name: string): Promise<Opened> => atHome(await person(server, { name }, context));
const names = ({ sidebar }: Shown): readonly string[] => sidebar.map((row) => row.name);
const party = ({ person: id }: PagePerson) => ({ kind: "person", person: id }) as const;

void it("lists Home, then a person's own surfaces by latest activity, and no other session", async () => {
  const mia = await newcomer("Mia");
  const plan = await makeSession(things, mia.place, "Plan", mia.who);
  const notes = await makeSession(things, mia.place, "Notes", mia.who);
  await makeSession(things, things.pi, "Coding", mia.who);
  await makeSession(things, things.pi, "Home", mia.who);
  const now = Date.now();
  await touch(things, plan, now + 1000);
  await touch(things, notes, now + 2000);
  assert.deepEqual((await mia.window.listing("Home", "Notes", "Plan")).sidebar, [
    { name: "Home", icon: "home", current: true },
    { name: "Notes", icon: null, current: false },
    { name: "Plan", icon: null, current: false },
  ]);

  await mia.window.choose(plan);
  assert.deepEqual(names(await mia.window.inView(plan)), ["Home", "Notes", "Plan"], "opening moves no row");
  await things.renameWorkspace({ workspace: plan, name: "The plan" }, context);
  await mia.window.listing("Home", "Notes", "The plan");
  await mia.window.titled("The plan"); // the row's name
  await touch(things, plan, now + 3000);
  await mia.window.listing("Home", "The plan", "Notes");
  await things.setArchived({ workspace: notes, parent: mia.place, archived: true }, context);
  await mia.window.listing("Home", "The plan");
  assert.deepEqual(mia.window.browser.errors, []);
  await mia.window.close();
});

void it("lists for an owner of the Pi only what is shared with them or their group, from that surface's next change on", async () => {
  const [ada, toms] = await Promise.all([newcomer("Ada"), atHome(tom)]);
  const alone = await makeSession(things, ada.place, "Ada alone", ada.who);
  const direct = await makeSession(things, ada.place, "Direct", ada.who);
  const grouped = await makeSession(things, ada.place, "Grouped", ada.who);
  const group = await makeGroup(things, "Owners");
  const now = Date.now();
  await share(things, grouped, { kind: "group", group }, ada.who);
  await share(things, direct, party(tom), ada.who);
  // He could open them before, so the share alone changes nothing Pi Roam tells his list; activity in it does.
  await touch(things, grouped, now + 1000);
  await touch(things, direct, now + 2000);
  await toms.window.listing("Home", "Direct");
  await joinGroup(things, group, tom);
  assert.deepEqual(names(await toms.window.listing("Home", "Direct", "Grouped")), ["Home", "Direct", "Grouped"]);

  await things.unsetRole({ workspace: direct, party: party(tom) }, context);
  await touch(things, direct, now + 3000);
  await toms.window.listing("Home", "Grouped");
  await leaveGroup(things, group, tom);
  await toms.window.listing("Home");
  for (const session of [direct, alone]) {
    await toms.window.open(`/at/w/${session}`);
    assert.deepEqual(names(await toms.window.inView(session)), ["Home"], "hidden, not locked");
  }
  await Promise.all([ada.window.close(), toms.window.close()]);
});

void it("shows an owner of the Pi a new and an ended share when they open Exo again", async () => {
  const [ben, toms] = await Promise.all([newcomer("Ben"), atHome(tom)]);
  const work = await makeSession(things, ben.place, "Work", ben.who);
  await toms.window.listing("Home");
  await share(things, work, party(tom), ben.who);
  await toms.window.open();
  await toms.window.listing("Home", "Work");
  await things.unsetRole({ workspace: work, party: party(tom) }, context);
  await toms.window.open();
  await toms.window.listing("Home");

  await share(things, work, party(tom), ben.who);
  const second = await atHome(tom); // while the first window stays open
  await second.window.listing("Home", "Work");
  await things.unsetRole({ workspace: work, party: party(tom) }, context);
  await second.window.open();
  await second.window.listing("Home");
  await Promise.all([ben.window.close(), toms.window.close(), second.window.close()]);
});

void it("lists another person's Home only when that Home was shared, as an ordinary row", async () => {
  const [ida, kim] = await Promise.all([newcomer("Ida"), newcomer("Kim")]);
  const work = await makeSession(things, ida.place, "Work", ida.who);
  await share(things, work, party(kim.who), ida.who);
  await kim.window.listing("Home", "Work");
  await touch(things, ida.home, Date.now() + 1000);
  await share(things, ida.home, party(kim.who), ida.who);
  assert.deepEqual((await kim.window.listing("Home", "Home", "Work")).sidebar, [
    { name: "Home", icon: "home", current: true },
    { name: "Home", icon: null, current: false },
    { name: "Work", icon: null, current: false },
  ]);
  await Promise.all([ida.window.close(), kim.window.close()]);
});

void it("lists a shared surface for a guest who comes by its link, before they have a Home", async () => {
  const eli = await newcomer("Eli");
  const guest = await person(server, { name: "Fay" }, context);
  const work = await makeSession(things, eli.place, "Work", eli.who);
  await share(things, work, party(guest), eli.who);
  const window = await RoamWindow.signedIn(server, guest);
  await window.open(`/at/w/${work}`);
  await window.inView(work);
  await window.listing("Home", "Work");
  await things.unsetRole({ workspace: work, party: party(guest) }, context);
  await window.listing("Home"); // her only role in the Pi
  await share(things, work, party(guest), eli.who);
  await window.listing("Home", "Work");
  await window.choose(""); // her Home's row, before it has a session
  await window.browser.wait(`document.querySelector("[data-exo-surface-name=Home]") !== null`);
  await window.listing("Home", "Work");
  await Promise.all([eli.window.close(), window.close()]);
});

void it("lists what is shared later with someone who has no role left in the Pi, without a reload", async () => {
  const [amy, sue] = await Promise.all([newcomer("Amy"), newcomer("Sue")]);
  const work = await makeSession(things, amy.place, "Work", amy.who);
  await things.removeWorkspace({ workspace: sue.place, parent: things.pi }, context);
  await sue.window.open();
  await sue.window.problem(); // her Home is gone, and Exo makes no other
  await share(things, work, party(sue.who), amy.who);
  await sue.window.listing("Home", "Work");
  await Promise.all([amy.window.close(), sue.window.close()]);
});

/** Runs `play` on a server of its own whose plugin stops just before `statement` of `file`. */
async function stoppingBefore(file: string, statement: string, play: (copy: StoppingCopy, other: TestServer, maker: PagePerson, guest: PagePerson, work: SessionId) => Promise<void>): Promise<void> {
  const copy = await copyStoppingBefore(file, statement);
  try {
    const other = await startRoam({ plugin: copy.dir });
    try {
      const maker = await owner(other, context);
      await setStartApp(other, maker);
      const its = await thingsStore(other.host, context);
      const home = await other.host.root((asServer) => openHome(maker.person, asServer), context); // the test's own code: it does not stop
      assert.ok(home !== undefined);
      const { parent } = (await its.workspace(home, context)) ?? {};
      assert.ok(parent !== undefined);
      await play(copy, other, maker, await person(other, { name: "Guy" }, context), await makeSession(its, parent, "Work", maker));
    } finally {
      copy.goOn();
      await RoamWindow.closeAll();
      await other.close(context);
    }
  } finally {
    await copy.remove();
  }
}

void it("lists what is shared with a newcomer whose place is never made", async () => {
  await stoppingBefore("home/open-home.ts", "  const saved = await placeOf", async (copy, other, maker, guest, work) => {
    const window = await RoamWindow.signedIn(other, guest);
    await window.open();
    await copy.stopped();
    await window.listing("Home");
    await share(await thingsStore(other.host, context), work, party(guest), maker);
    await window.listing("Home", "Work");
    assert.deepEqual(other.errors, []);
  });
});

void it("says so when the list fails, until the next good one", async () => {
  await stoppingBefore("home/my-surfaces.ts", "  const store = await ctx.get(PlaceStore", async (copy, other, maker, guest, work) => {
    await share(await thingsStore(other.host, context), work, party(guest), maker);
    const window = await RoamWindow.signedIn(other, guest);
    await window.open();
    await copy.stopped();
    await window.surface();
    copy.dieThere();
    assert.match((await window.problem()).problem ?? "", /could not list your surfaces/u);
    copy.goOn(); // Chord starts it again by itself
    assert.equal((await window.listing("Home", "Work")).problem, null);
  });
});

void it("takes the row and the surface away at once when access ends", async () => {
  const [lea, max] = await Promise.all([newcomer("Lea"), newcomer("Max")]);
  const work = await makeSession(things, lea.place, "Work", lea.who);
  await share(things, work, party(max.who), lea.who);
  await max.window.listing("Home", "Work");
  await max.window.choose(work);
  await max.window.inView(work);
  await things.unsetRole({ workspace: work, party: party(max.who) }, context);
  const lost = await max.window.problem();
  assert.match(lost.problem ?? "", /no longer available/u);
  assert.deepEqual([lost.session, names(await max.window.listing("Home"))], [null, ["Home"]]);
  await max.window.open();
  assert.deepEqual(names(await max.window.inView(max.home)), ["Home"]);
  await Promise.all([lea.window.close(), max.window.close()]);
});

void it("opens rows, links and Back in the one window, and Home at the start address", async () => {
  const { who, window, home, place, address } = await newcomer("Nia");
  const plan = await makeSession(things, place, "Plan", who);
  await window.listing("Home", "Plan");
  await window.choose(plan);
  const chosen = await window.inView(plan);
  assert.deepEqual(chosen.sidebar.map((row) => row.current), [false, true]);
  assert.equal(chosen.title, "Plan");
  assert.equal(placeAndSession(chosen).session, plan);
  await window.choose(home);
  const back = await window.inView(home);
  assert.deepEqual([back.address, back.title], [address, "Home"]);
  await window.browser.back();
  assert.deepEqual(await window.inView(plan), chosen, "Back shows the same surface");
  await window.browser.reload();
  assert.deepEqual({ ...(await window.inView(plan)), sidebar: (await window.listing("Home", "Plan")).sidebar }, chosen, "a reload keeps it");
  await window.open();
  assert.equal((await window.inView(home)).address, address, "the start address is Home, whatever was used last");
  await window.open(chosen.address);
  assert.deepEqual({ ...(await window.inView(plan)), sidebar: (await window.listing("Home", "Plan")).sidebar }, chosen, "a link opens its surface");
  assert.equal(await window.tabs(), 1);
  assert.deepEqual(window.browser.errors, []);
  await window.close();
});

void it("lists a surface shared with a group for its members, and nothing for the group's role on a whole place", async () => {
  const [zoe, gil] = await Promise.all([newcomer("Zoe"), newcomer("Gil")]);
  const [shared, other] = [await makeSession(things, zoe.place, "Shared", zoe.who), await makeSession(things, zoe.place, "Other", zoe.who)];
  const crew = await makeGroup(things, "Crew", gil.who);
  await share(things, zoe.place, { kind: "group", group: crew }, zoe.who);
  await gil.window.open(`/at/w/${other}`);
  await gil.window.inView(other);
  await share(things, shared, { kind: "group", group: crew }, zoe.who);
  await touch(things, shared, Date.now() + 1000); // he could open it before: his list follows at its next change
  await gil.window.listing("Home", "Shared"); // neither Other nor Zoe's Home, both open to him
  await gil.window.choose(shared);
  await gil.window.inView(shared);
  await leaveGroup(things, crew, gil.who);
  assert.match((await gil.window.problem()).problem ?? "", /no longer available/u);
  await gil.window.listing("Home");
  await joinGroup(things, crew, gil.who);
  await gil.window.listing("Home", "Shared"); // shared with the group before he joined it
  await Promise.all([zoe.window.close(), gil.window.close()]);
});

// How the two relate in Pi Roam 1.11.0, which the README tells.
void it("a role on a place opens every surface in it; a role on one surface opens nothing else", async () => {
  const [ora, pam, quin] = await Promise.all([newcomer("Ora"), newcomer("Pam"), newcomer("Quin")]);
  const one = await makeSession(things, ora.place, "One", ora.who);
  const two = await makeSession(things, ora.place, "Two", ora.who);
  await share(things, ora.place, party(pam.who), ora.who);
  await share(things, one, party(quin.who), ora.who);
  assert.deepEqual(new Set(await childrenOf(server, ora.place, { reader: pam.who })), new Set([ora.home, one, two]));
  assert.deepEqual(await childrenOf(server, ora.place, { reader: quin.who }), [one]);
  await quin.window.listing("Home", "One");
  await quin.window.open(`/at/w/${two}`);
  assert.equal((await quin.window.notAvailable()).session, null);
  await pam.window.open(`/at/w/${two}`);
  await pam.window.inView(two);
  await share(things, one, party(pam.who), ora.who);
  await touch(things, one, Date.now() + 1000);
  await pam.window.listing("Home", "One"); // the place's role alone lists neither Two nor its maker's Home
  await Promise.all([ora.window.close(), pam.window.close(), quin.window.close()]);
});
