// roam-home#acceptance-trash-delete and -undo, in Exo's app in Chromium on Pi Roam's offline test server.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer, type TestThings, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { ITS_LINES, makeSession, placeAndSession, putItinerary, RoamWindow, setOwnRole, setStartApp, share, startRoam } from "./support/roam-window.ts";

let server: TestServer;
let things: TestThings;
before(async () => {
  server = await startRoam();
  things = await thingsStore(server.host, context);
  await setStartApp(server, await owner(server, context));
});
after(async () => {
  try {
    await RoamWindow.closeAll();
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});

async function atHome(name: string) {
  const who = await person(server, { name }, context);
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { place, session: home } = placeAndSession(await window.surface());
  return { who, window, place, home };
}

void it("roam-home#acceptance-trash-delete: Delete in the row's menu takes the surface out of the sidebar, says until when it is in Trash and that its files stay, and offers Undo", async () => {
  const { who, window, place, home } = await atHome("Mia");
  const plan = await makeSession(things, place, "Plan", who);
  await window.listing("Home", "Plan");
  assert.equal(await window.rowMenu(home), undefined, "Home has no menu");

  const before = Date.now();
  const said = await window.deleteSurface(plan);
  const now = Date.now();
  // To the minute, and the minute may have turned meanwhile.
  const words = [before, now].map((time) => new Date(time + 168 * 3_600_000).toLocaleString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replace(/\s/gu, " "));
  assert.ok(words.some((until) => said === `“Plan” is in Trash. It is gone for good on ${until}. Its files stay on the machine Exo works on.`), `${said}, not ${words.join(" or ")}`);
  assert.deepEqual((await window.listing("Home")).problem, null);
  assert.equal(await window.browser.text("[data-exo-undo]"), "Undo");
  const [[name, until, button] = []] = await window.trash(1);
  assert.deepEqual([name, button], ["Plan", "Restore"]);
  assert.match(until ?? "", /^Gone for good on .+\. Its files stay on the machine Exo works on\.$/u);
});

void it("roam-home#acceptance-trash-undo: Undo brings the same surface back to the sidebar, with what stood on it", async () => {
  const { who, window, place } = await atHome("Nia");
  const plan = await makeSession(things, place, "Plan", who);
  await putItinerary(server, plan);
  await window.listing("Home", "Plan");
  await window.deleteSurface(plan);
  await window.undoDelete("Home", "Plan");
  await window.choose(plan);
  await window.inView(plan);
  await window.says(...ITS_LINES);
  assert.deepEqual(await window.trash(0), []);
});

void it("roam-home#acceptance-trash-delete: a surface shared with somebody, and one in a place where Pi Roam lets its person delete nothing, have no Delete", async () => {
  const [mia, leo] = [await atHome("Ada"), await atHome("Leo")];
  const plan = await makeSession(things, mia.place, "Plan", mia.who);
  await share(things, plan, { kind: "person", person: leo.who.person }, mia.who);
  await leo.window.listing("Home", "Plan");
  assert.equal(await leo.window.rowMenu(plan), undefined);
  await mia.window.listing("Home", "Plan");
  assert.deepEqual(await mia.window.rowMenu(plan), ["Delete"]);

  await setOwnRole(things, mia.place, mia.who, "viewer");
  await mia.window.open();
  await mia.window.listing("Home", "Plan");
  assert.equal(await mia.window.rowMenu(plan), undefined);
});
