// #833: what a person reads on Exo's page while there is no model, the way to Pi Roam's own sign-in and back, and that Exo answers
// after it. In a browser on Pi Roam's offline test server; the model signed in to is a scripted one.
import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Browser, owner, type PagePerson, person, type TestServer } from "@earendil-works/pi-roam/v1/testing";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { NARROW, openSurface, WIDE } from "../demo/surface-page.ts";
import { line } from "./writing-live.ts";
import { asksNothing, asksWhich, openModels, pickModel, useIt } from "./support/choosing.ts";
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

void it("signed in from there, the person is on the same page, nothing of it stands once there is a model, and Exo answers with the one they choose", async () => {
  const { window, session } = await homeOf(tom);
  await openSignIn(window);
  await signIn(window, model.baseUrl);
  await signInClosed(window);
  assert.equal((await window.surface()).session, session);
  await addModel(server, tom, "only");
  await notNeeded(window);
  await openModels(window);
  await pickModel(window, "only");
  await useIt(window);
  await asksNothing(window);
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

/** The Pi's one provider, which lists a model, with a key or, as when its sign-in has run out, without. */
const provide = (isSignedIn: boolean) => writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
  api: "openai-completions", baseUrl: model.baseUrl, ...(isSignedIn && { apiKey: "offline" }), models: [{ id: "only", contextWindow: 200_000, maxTokens: 8_000 }],
} } }));
void it("a provider that is there but not signed in is named, with the way to its own sign-in and back, and no model of it is offered for a choice", async () => {
  await provide(false);
  const { window, session, address } = await homeOf(tom);
  assert.deepEqual(await needed(window), { says: ["Exo can't ask a model: scripted is not signed in."], buttons: ["Sign in to scripted"] });
  const look = (one: string) => window.browser.evaluate(`((one) => { const { font, color, backgroundColor, border, borderRadius, padding, cursor, textDecorationLine } = getComputedStyle(one); return { font, color, backgroundColor, border, borderRadius, padding, cursor, textDecorationLine, height: one.offsetHeight }; })(document.querySelector("[data-exo-sign-in] ${one}"))`);
  const link = await look("a");
  const mia = (await homeOf(await person(server, { name: "Mia" }, context))).window;
  assert.deepEqual(await needed(mia), { says: [`Exo can't ask a model: scripted is not signed in. An owner of this Exo, at ${address}, needs to do that.`], buttons: [] });
  await window.browser.click("[data-exo-sign-in] a");
  await window.browser.wait(`document.querySelector("[data-providers-settings] [data-providers-sign-in-again]")?.checkVisibility() === true`);
  await window.browser.back();
  assert.equal((await window.surface()).session, session);
  await rm(join(server.dataDir, "models.json"));
  await window.browser.wait(`document.querySelector("[data-exo-sign-in] button") !== null`);
  assert.deepEqual(link, await look("button"), "it looks like the other button there");
  await provide(true);
  assert.equal((await asksWhich(window)).says, "Choose a model for Exo");
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

void it("when the sign-in of the chosen model's provider runs out the page says so, and it goes once that is signed in again", async () => {
  await setModel(server, tom, model.baseUrl);
  const { window } = await homeOf(tom);
  await asksNothing(window);
  await provide(false);
  assert.deepEqual(await needed(window), { says: ["Exo can't ask a model: scripted is not signed in."], buttons: ["Sign in to scripted"] });
  await provide(true);
  await asksNothing(window);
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

/** Keeps what the server says to the page, from its next load on. */
const HEARS = `(() => {
  const { send } = WebSocket.prototype, known = new Set();
  window.heard = [];
  WebSocket.prototype.send = function (data) {
    if (!known.has(this)) this.addEventListener("message", ({ data }) => { window.heard.push(typeof data === "string" ? data : new TextDecoder().decode(data)); });
    known.add(this);
    send.call(this, data);
  };
})()`;
/** Once the page has heard `words`, and has then had ten turns of 50 ms by its own clock to draw by them, however slow it is. */
async function drawnBy(browser: Browser, words: string): Promise<void> {
  await browser.wait(`window.heard.some((one) => one.includes(${JSON.stringify(words)}))`);
  await browser.evaluate("new Promise((done) => { let turns = 0; const each = setInterval(() => { if (++turns === 10) { clearInterval(each); done(); } }, 50); })");
}

for (const [finger, moves] of [["rests", 0], ["scrolls the page", 12]] as const) void it(`the words go neither while a finger ${finger} nor before the click of a tap, and a line in sight stays where it is as they go`, async () => {
  const own = await openSurface(Array.from({ length: 60 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)), NARROW, server);
  try {
    const { browser } = own;
    const isThere = () => browser.evaluate<boolean>(`document.querySelector("[data-exo-sign-in]") !== null`);
    const place = () => browser.evaluate<{ readonly top: number; readonly x: number; readonly y: number }>(`(() => { const { top, left, height } = document.querySelector('.b[data-id="l30"] .txt').getBoundingClientRect(); return { top: Math.round(top), x: left + 9, y: top + height / 2 }; })()`);
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: HEARS });
    await browser.reload();
    await browser.wait(`document.querySelector("[data-exo-sign-in]") !== null && document.querySelector('.b[data-id="l30"] .txt') !== null`);
    await browser.evaluate(`document.querySelector('.b[data-id="l30"]').scrollIntoView({ block: "center" })`);
    const from = await place();
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let n = 1; n <= moves; n++) await browser.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: from.y - 10 * n }] });
    if (moves > 0) await browser.wait(`document.querySelector('.b[data-id="l30"] .txt').getBoundingClientRect().top < ${String(from.top - 50)}`);
    await setModel(server, tom, model.baseUrl);
    await providerOf(server, "scripted");
    // What tells the page that Exo waits for no model any more.
    await drawnBy(browser, '["waitsForModel"]');
    assert.equal(await isThere(), true, "while the finger is down");
    const before = await place();
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await browser.wait(`document.querySelector("[data-exo-sign-in]") === null`);
    assert.equal((await place()).top, before.top);
    assert.deepEqual(own.errors(), []);
  } finally {
    await own.close();
  }
});

/** Holds back the one question that the page needs answered to know who may sign in, whoever on it asks first, until `window.letGo()`. */
const HOLDS = `(() => {
  const { send } = WebSocket.prototype, late = [];
  WebSocket.prototype.send = function (data) {
    if ((typeof data === "string" ? data : new TextDecoder().decode(data)).includes("pi.things.kinds")) late.push([this, data]);
    else send.call(this, data);
    window.waits = late.length > 0;
  };
  window.letGo = () => { WebSocket.prototype.send = send; for (const [one, data] of late) send.call(one, data); };
})()`;
const THERE = `document.querySelector("[data-exo-sign-in]") !== null`;
void it("the words do not come while somebody presses, also when the page learns only then who may sign in", async () => {
  const own = await openSurface([line("one", "Line one")], NARROW, server);
  try {
    const { browser } = own;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: HEARS });
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: HOLDS });
    await browser.reload();
    await browser.wait(`window.waits && document.querySelector('.b[data-id="one"] .txt') !== null`);
    assert.equal(await browser.evaluate(THERE), false);
    const at = await browser.evaluate<object>(`(() => { const { left, top, height } = document.querySelector('.b[data-id="one"] .txt').getBoundingClientRect(); return { x: left + 9, y: top + height / 2 }; })()`);
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await browser.evaluate("window.letGo()");
    await drawnBy(browser, '"implements"');
    assert.equal(await browser.evaluate(THERE), false, "while the finger is down");
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await browser.wait(THERE);
    assert.deepEqual(own.errors(), []);
  } finally {
    await own.close();
  }
});

void it("a right click, and a press whose end the page never hears of, do not keep the words", async () => {
  const pages = await Promise.all([openSurface([], WIDE, server), openSurface([], WIDE, server)]);
  try {
    for (const [n, { browser }] of pages.entries()) {
      await browser.wait(THERE);
      // The system's own menu, or another window, takes the end of it.
      await browser.call("Input.dispatchMouseEvent", { type: "mousePressed", x: 600, y: 600, button: n === 0 ? "right" : "left", clickCount: 1 });
    }
    await setModel(server, tom, model.baseUrl);
    for (const { browser } of pages) await browser.wait(`!(${THERE})`);
  } finally {
    for (const one of pages) await one.close();
  }
});
