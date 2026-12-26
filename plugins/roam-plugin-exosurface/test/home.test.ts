// roam-home#acceptance-first, at the Exo app in a browser on Pi Roam's offline test server. The session, the sidebar and
// the landing are real; the surface's own view is a placeholder, so nothing here says anything about it.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ExoApp } from "../home/contract.ts";
import { placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";

const HOME_ROW = { name: "Home", icon: "home", current: true };

let server: TestServer;
let tom: PagePerson;
before(async () => {
  server = await startRoam();
  tom = await owner(server, context);
  await setStartApp(server, tom);
});
after(() => server.close(context));

void it("roam-home#acceptance-first: opens on the same Home every time, once in the sidebar", async () => {
  const things = await thingsStore(server.host, context);
  const decoy = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  const [one, two] = await Promise.all([RoamWindow.signedIn(server, tom), RoamWindow.signedIn(server, tom)]);
  await Promise.all([one.open(), two.open()]);
  const [first, second] = await Promise.all([one.surface(), two.surface()]);
  assert.ok(first.session !== null);
  assert.notEqual(first.session, decoy, "a session named Home is not Home");
  assert.equal(second.session, first.session, "two first opens make one Home");
  assert.deepEqual(first.sidebar, [HOME_ROW]);
  await Promise.all([one.close(), two.close()]);

  const again = await RoamWindow.signedIn(server, tom);
  await again.open();
  const reopened = await again.surface();
  assert.deepEqual(reopened, first, "closed and opened again: the same Home, address and sidebar");
  assert.deepEqual(reopened.roamScreens, []);

  const mia = await RoamWindow.signedIn(server, await person(server, { name: "Mia" }, context));
  await mia.open();
  const hers = await mia.surface();
  assert.notEqual(hers.session, first.session, "another person has a Home of their own");
  assert.deepEqual(hers.sidebar, [HOME_ROW]);
  assert.deepEqual([one, two, again, mia].flatMap((window) => window.browser.errors), []);
  await Promise.all([again.close(), mia.close()]);
  assert.deepEqual(server.errors, []);
});

void it("roam-home#acceptance-first: reports a Home it can't read, and makes no other", async () => {
  const things = await thingsStore(server.host, context);
  const window = await RoamWindow.signedIn(server, await person(server, { name: "Una" }, context));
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
  assert.deepEqual(await childrenOf(place), [], "nothing made in its stead");
  assert.deepEqual(window.browser.errors, []);
  await window.close();
});

void it("takes only a session in a person's place for a surface", async () => {
  const things = await thingsStore(server.host, context);
  const elsewhere = await things.makeWorkspace(
    { workspace: things.pi, kind: SessionWorkspace.name, name: "Home", input: {}, by: { kind: "person", person: tom.person } },
    context,
  );
  const window = await RoamWindow.signedIn(server, tom);
  await window.open(`/w/${things.pi}/${elsewhere}?app=${ExoApp}`);
  assert.equal((await window.cannotShow()).session, null);
  await window.close();
});

void it("tells only an owner that Exo is not the Start app, until it is", async () => {
  const other = await startRoam();
  try {
    const ada = await owner(other, context);
    const [hers, bobs] = await Promise.all([RoamWindow.signedIn(other, ada), RoamWindow.signedIn(other, await person(other, { name: "Bob" }, context))]);
    await Promise.all([hers.open(`/?app=${ExoApp}`), bobs.open(`/?app=${ExoApp}`)]);
    await hers.browser.wait(`document.querySelector("[data-exo-start-app-note]")?.checkVisibility() === true`);
    assert.match((await hers.surface()).startAppNote ?? "", /not the Start app/u);
    assert.equal((await bobs.surface()).startAppNote, null);
    await setStartApp(other, ada);
    await hers.browser.wait(`document.querySelector("[data-exo-start-app-note]") === null`);
    await Promise.all([hers.close(), bobs.close()]);
  } finally {
    await other.close(context);
  }
});

void it("Pi Roam lets an owner of the whole Pi list and open another person's Home", async () => {
  const window = await RoamWindow.signedIn(server, await person(server, { name: "Eve" }, context));
  await window.open();
  const eves = await window.surface();
  const { place, session } = placeAndSession(eves);
  assert.deepEqual(await childrenOf(place, tom), [session]);
  const toms = await RoamWindow.signedIn(server, tom);
  await toms.open(eves.address);
  assert.equal((await toms.surface()).session, session);
  await Promise.all([window.close(), toms.close()]);
});

void it("Pi Roam opens one shared surface to a person and refuses them its maker's Home", async () => {
  const things = await thingsStore(server.host, context);
  const maker = await person(server, { name: "Ida" }, context);
  const guest = await person(server, { name: "Kim" }, context);
  const window = await RoamWindow.signedIn(server, maker);
  await window.open();
  const home = await window.surface();
  const { place, session } = placeAndSession(home);
  const by = { kind: "person", person: maker.person } as const;
  const shared = await things.makeWorkspace({ workspace: place, kind: SessionWorkspace.name, name: "Work", input: {}, by }, context);
  await things.setRole({ workspace: shared, party: { kind: "person", person: guest.person }, role: "editor", source: by, by }, context);

  const guests = await RoamWindow.signedIn(server, guest);
  await guests.open(`/at/w/${shared}`);
  assert.equal((await guests.surface()).session, sessionOf(shared));
  await guests.open(home.address);
  assert.equal((await guests.notAvailable()).session, null);
  assert.deepEqual(await childrenOf(place, guest), [shared], "of the maker's place, only the shared surface");
  assert.notEqual(session, shared);
  await Promise.all([window.close(), guests.close()]);
});

/** What is directly inside `workspace`, as `reader` may list it; as the server itself without one. */
async function childrenOf(workspace: WorkspaceId, reader?: PagePerson): Promise<readonly WorkspaceId[]> {
  const host = reader === undefined ? server.host : await server.client(reader, context);
  return host.root(async (ctx) => {
    const held = await ctx.get(Workspace, { workspace });
    try {
      return (await until(held.children, () => true, ctx)).rows.map((row) => row.workspace);
    } finally {
      held.release();
    }
  }, context);
}
