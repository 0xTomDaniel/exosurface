// The surface itself in Exo's app, written on and read as a person does, at the Exo app in a browser on Pi Roam's offline test
// server: roam-home#acceptance-switch, shared-page#acceptance-new-page-session and -new-page-here.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";

let server: TestServer;
before(async () => {
  server = await startRoam();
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

void it("shared-page#acceptance-new-page-here: a note typed right after New surface, with nothing clicked, is there after Home and back", async () => {
  const window = await RoamWindow.signedIn(server, await person(server, { name: "Mia" }, context));
  await window.open();
  const { session: home } = placeAndSession(await window.surface());
  await window.newSurface();
  const { session: made } = placeAndSession(await window.inViewBut(home));
  await window.blank();
  await window.type("Buy milk");
  await window.says("Buy milk");

  await window.choose(home);
  await window.inView(home);
  await window.blank();
  await window.choose(made);
  await window.inView(made);
  await window.says("Buy milk");
  assert.deepEqual(window.browser.errors, []);
});
