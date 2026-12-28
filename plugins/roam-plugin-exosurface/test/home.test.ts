// roam-home#acceptance-first, at the Exo app in a browser on Pi Roam's offline test server. What is written on
// the surfaces: surface-in-app.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ExoApp } from "../home/contract.ts";
import { openHome } from "../home/open-home.ts";
import { childrenOf, placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";

const HOME_ROW = { name: "Home", icon: "home", current: true };

let server: TestServer;
let things: TestThings;
let tom: PagePerson;
before(async () => {
  server = await startRoam({ everything: true });
  things = await thingsStore(server.host, context);
  tom = await owner(server, context);
});
after(() => server.close(context));

/** A window of `who`, on a Pi that starts with Exo. */
async function windowOf(who: PagePerson): Promise<RoamWindow> {
  await setStartApp(server, tom);
  return RoamWindow.signedIn(server, who);
}

/** The Home of someone who has no window, and its address. */
async function homed(who: PagePerson): Promise<{ readonly place: WorkspaceId; readonly session: SessionId; readonly address: string }> {
  const session = await server.host.root((asServer) => openHome(who.person, asServer), context);
  assert.ok(session !== undefined);
  const { parent: place } = (await things.workspace(session, context)) ?? {};
  assert.ok(place !== undefined);
  return { place, session, address: `/w/${things.pi}/${place}/${session}?app=${ExoApp}` };
}

// First, as no test takes the Start app away again. Its owner is not Tom, who first opens Exo in the next test.
void it("tells only an owner that Exo is not the Start app, until it is", async () => {
  const ada = await person(server, { name: "Ada" }, context);
  await things.setOwner({ person: ada.person, owner: true }, context);
  const [hers, bobs] = await Promise.all([RoamWindow.signedIn(server, ada), RoamWindow.signedIn(server, await person(server, { name: "Bob" }, context))]);
  await Promise.all([hers.open(`/?app=${ExoApp}`), bobs.open(`/?app=${ExoApp}`)]);
  await hers.browser.wait(`document.querySelector("[data-exo-start-app-note]")?.checkVisibility() === true`);
  assert.match((await hers.surface()).startAppNote ?? "", /not the Start app/u);
  assert.equal((await bobs.surface()).startAppNote, null);
  await setStartApp(server, ada);
  await hers.browser.wait(`document.querySelector("[data-exo-start-app-note]") === null`);
  await Promise.all([hers.close(), bobs.close()]);
});

void it("roam-home#acceptance-first: opens on the same Home every time, once in the sidebar", async () => {
  const decoy = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  const [one, two] = await Promise.all([windowOf(tom), windowOf(tom)]);
  await Promise.all([one.open(), two.open()]);
  const [first, second] = await Promise.all([one.surface(), two.surface()]);
  assert.ok(first.session !== null);
  assert.notEqual(first.session, decoy, "a session named Home is not Home");
  assert.equal(second.session, first.session, "two first opens make one Home");
  assert.deepEqual(first.sidebar, [HOME_ROW]);
  await Promise.all([one.close(), two.close()]);

  const again = await windowOf(tom);
  await again.open();
  const reopened = await again.surface();
  assert.deepEqual(reopened, first, "closed and opened again: the same Home, address and sidebar");
  assert.deepEqual(reopened.roamScreens, []);

  const mia = await windowOf(await person(server, { name: "Mia" }, context));
  await mia.open();
  const hers = await mia.surface();
  assert.notEqual(hers.session, first.session, "another person has a Home of their own");
  assert.deepEqual(hers.sidebar, [HOME_ROW]);
  assert.deepEqual([one, two, again, mia].flatMap((window) => window.browser.errors), []);
  await Promise.all([again.close(), mia.close()]);
  assert.deepEqual(server.errors, []);
});

void it("roam-home#acceptance-first: reports a Home it can't read, and makes no other", async () => {
  const window = await windowOf(await person(server, { name: "Una" }, context));
  await window.open();
  const first = await window.surface();
  const { place, session } = placeAndSession(first);

  await things.setArchived({ workspace: session, parent: place, archived: true }, context);
  await window.open();
  const archived = await window.problem();
  assert.match(archived.problem ?? "", /can't read your Home/u);
  assert.equal(archived.session, null);
  await things.setArchived({ workspace: session, parent: place, archived: false }, context);
  await window.open();
  assert.deepEqual(await window.surface(), first, "readable again: the same Home");

  await things.removeWorkspace({ workspace: session, parent: place }, context);
  await window.open();
  assert.match((await window.problem()).problem ?? "", /can't read your Home/u);
  assert.deepEqual(await childrenOf(server, place), [], "nothing made in its stead");
  assert.deepEqual(window.browser.errors, []);
  await window.close();
});

void it("takes only a session in a person's place for a surface", async () => {
  const elsewhere = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  const window = await windowOf(tom);
  await window.open(`/w/${things.pi}/${elsewhere}?app=${ExoApp}`);
  assert.equal((await window.cannotShow()).session, null);
  await window.close();
});

void it("Pi Roam lets an owner of the whole Pi list and open another person's Home", async () => {
  const { place, session, address } = await homed(await person(server, { name: "Eve" }, context));
  assert.deepEqual(await childrenOf(server, place, { reader: tom }), [session]);
  const toms = await windowOf(tom);
  await toms.open(address);
  assert.equal((await toms.surface()).session, session);
  await toms.close();
});

void it("Pi Roam opens one shared surface to a person and refuses them its maker's Home", async () => {
  const maker = await person(server, { name: "Ida" }, context);
  const guest = await person(server, { name: "Kim" }, context);
  const { place, session, address } = await homed(maker);
  const by = { kind: "person", person: maker.person } as const;
  const shared = await things.makeWorkspace({ workspace: place, kind: SessionWorkspace.name, name: "Work", input: {}, by }, context);
  await things.setRole({ workspace: shared, party: { kind: "person", person: guest.person }, role: "editor", source: by, by }, context);

  const guests = await windowOf(guest);
  await guests.open(`/at/w/${shared}`);
  assert.equal((await guests.surface()).session, sessionOf(shared));
  await guests.open(address);
  assert.equal((await guests.notAvailable()).session, null);
  assert.deepEqual(await childrenOf(server, place, { reader: guest }), [shared], "of the maker's place, only the shared surface");
  assert.notEqual(session, shared);
  await guests.close();
});
