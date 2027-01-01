// #833: what a person reads on Exo's page while there is no model, the way to Pi Roam's own sign-in and back, and that Exo answers
// after it. In a browser on Pi Roam's offline test server; the model signed in to is a scripted one.
import assert from "node:assert/strict";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, type PagePerson, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, openSurface, WIDE } from "../demo/surface-page.ts";
import { line } from "./writing-live.ts";
import { RoamWindow, setModel, setStartApp, startRoam } from "./support/roam-window.ts";
import { providerOf } from "./support/compaction.ts";
import { addModel, needed, notNeeded, openSignIn, signIn, signInClosed } from "./support/sign-in.ts";
import { eventually } from "./rounds.ts";

let server: TestServer;
let model: ScriptedModel;
let tom: PagePerson;
before(async () => { model = await scriptedModel(() => ({ say: "" })); });
beforeEach(async () => {
  server = await startRoam();
  tom = await owner(server, context);
  await setStartApp(server, tom);
});
afterEach(async () => { await RoamWindow.closeAll(); await server.close(context); });
after(() => model.close());

/** A window of `who` on their Home, and this Exo's address as they see it. */
async function homeOf(who: PagePerson) {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  const { session } = await window.surface();
  return { window, session, address: `127.0.0.1:${String(server.port)}` };
}

void it("without a model the page says that one is needed, for this Exo alone and at which address, and its one button leads to the sign-in and back", async () => {
  const { window, session, address } = await homeOf(tom);
  assert.deepEqual(await needed(window), {
    says: ["Exo needs a model before it can answer.", `ChatGPT is under OpenAI, Claude under Anthropic. The sign-in is for this Exo alone, at ${address}. One in another Pi Roam does not count here.`],
    buttons: ["Sign in to a model"],
  });
  const before = await window.surface();
  await openSignIn(window);
  await window.browser.back();
  await signInClosed(window);
  assert.deepEqual(await window.surface(), before);
  await openSignIn(window);
  await window.browser.click("[data-sheet-close]");
  await signInClosed(window);
  assert.deepEqual(await window.surface(), before);
  assert.equal(before.session, session);
  assert.equal(await window.tabs(), 1);
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

void it("signed in from there, the person is on the same page, nothing of it stands once there is a model, and Exo answers", async () => {
  const { window, session } = await homeOf(tom);
  await openSignIn(window);
  await signIn(window, model.baseUrl);
  await signInClosed(window);
  assert.equal((await window.surface()).session, session);
  await addModel(server, tom, "only");
  await notNeeded(window);
  const from = model.requests.length;
  await window.ask("Say hello.");
  await eventually("a request to the model", () => model.requests.length > from);
  assert.equal(model.requests[from]?.model, "only");
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

void it("somebody who may not sign in for this Exo reads who can, with no button; it goes when an owner did elsewhere", async () => {
  const { window, address } = await homeOf(await person(server, { name: "Mia" }, context));
  assert.deepEqual(await needed(window), { says: [`Exo has no model yet. An owner of this Exo, at ${address}, needs to sign in to one.`], buttons: [] });
  await setModel(server, tom, model.baseUrl);
  await notNeeded(window);
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

/** How far anything around the page scrolls, and where Exo's bar stands under the lines. */
const LAID = `(() => {
  let room = 0;
  for (let one = document.querySelector(".exo-editor"); one !== null; one = one.parentElement) room = Math.max(room, one.scrollHeight - one.clientHeight);
  const [lines, bar] = ["[data-exo-sign-in]", ".exo-bar"].map((one) => document.querySelector(one).getBoundingClientRect());
  return { room, gap: Math.round(bar.top - lines.bottom) };
})()`;
void it("an empty surface with the words above it is as high as the window, in Exo's app and in Pi Roam's own view of the session, wide and narrow", async () => {
  const { window } = await homeOf(tom);
  const own = await openSurface([], undefined, server);
  try {
    for (const { browser } of [window, own])
      for (const size of [WIDE, NARROW]) {
        await browser.size(size);
        await browser.wait(`document.querySelector("[data-exo-sign-in]") !== null && document.querySelector(".exo-bar") !== null`);
        assert.deepEqual(await browser.evaluate(LAID), { room: 0, gap: 0 });
      }
  } finally {
    await own.close();
  }
});

void it("the words go neither while somebody presses nor before the click of a tap, and a line in sight stays where it is as they go", async () => {
  const own = await openSurface(Array.from({ length: 60 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)), NARROW, server);
  try {
    const { browser } = own;
    const isThere = () => browser.evaluate<boolean>(`document.querySelector("[data-exo-sign-in]") !== null`);
    const place = () => browser.evaluate<{ readonly top: number }>(`(() => { const { top, left, height } = document.querySelector('.b[data-id="l30"] .txt').getBoundingClientRect(); return { top: Math.round(top), x: left + 9, y: top + height / 2 }; })()`);
    await browser.wait(`document.querySelector("[data-exo-sign-in]") !== null`);
    await browser.evaluate(`document.querySelector('.b[data-id="l30"]').scrollIntoView({ block: "center" })`);
    const before = await place();
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [before] });
    await setModel(server, tom, model.baseUrl);
    await providerOf(server, "scripted");
    // Long enough for the page to have heard of it.
    await new Promise((done) => setTimeout(done, 1_000));
    assert.equal(await isThere(), true, "while the finger is down");
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await browser.wait(`document.querySelector("[data-exo-sign-in]") === null`);
    assert.equal((await place()).top, before.top);
    assert.deepEqual(own.errors(), []);
  } finally {
    await own.close();
  }
});
