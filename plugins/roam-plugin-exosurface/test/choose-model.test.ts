// #836: once there is a sign-in Exo's page asks which model Exo uses, once, and until somebody chose one Exo asks none. In a browser
// on Pi Roam's offline test server; the models are scripted.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { owner, type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { type ScriptedModel, scriptedModel } from "../demo/scripted-model.ts";
import { eventually } from "./rounds.ts";
import { asksNothing, asksWhich, openModels, pickModel, pickThinking, useIt } from "./support/choosing.ts";
import { chooseModel, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";
import { needed } from "./support/sign-in.ts";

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

/** A provider comes, with two models; the first by name is "dear". */
const provide = () => writeFile(join(server.dataDir, "models.json"), JSON.stringify({ providers: { scripted: {
  api: "openai-completions", baseUrl: model.baseUrl, apiKey: "offline", models: ["dear", "fair"].map((id) => ({ id, reasoning: true, contextWindow: 200_000, maxTokens: 8_000 })),
} } }));
const chosen = () => server.host.root(async (ctx) => (await nearestDefaults((await thingsStore(server.host, context)).pi, ctx)).model, context);
async function homeOf(who: PagePerson): Promise<RoamWindow> {
  const window = await RoamWindow.signedIn(server, who);
  await window.open();
  await window.surface();
  return window;
}

void it("asks where the sign-in stood, without a reload; the pick and its thinking are Pi Roam's default once the button is pressed, for Home and a new surface", async () => {
  const window = await homeOf(tom);
  await needed(window);
  await provide();
  assert.deepEqual(await asksWhich(window), { says: "Choose a model for Exo", button: "Use this model (off)" });
  assert.deepEqual(await window.browser.evaluate(`(([said]) => [said?.textContent, document.querySelector("[data-exo-choose]").getAttribute("role"), document.getElementById(document.querySelector("[data-exo-choose]").getAttribute("aria-labelledby"))?.textContent])([...document.querySelectorAll("[role=status]")].filter((one) => one.textContent === "Choose a model for Exo"))`), ["Choose a model for Exo", "group", "Choose a model for Exo"], "a screen reader hears the question, and by it knows the picker");
  const looks = () => window.browser.evaluate(`(({ opacity, cursor }) => [opacity, cursor])(getComputedStyle(document.querySelector("[data-exo-choose] .exo-button")))`);
  assert.deepEqual(await looks(), ["0.6", "default"]);
  await openModels(window);
  await pickModel(window, "fair");
  assert.deepEqual(await looks(), ["1", "pointer"]);
  await pickThinking(window, "low");
  assert.equal(await chosen(), null);
  await useIt(window);
  await asksNothing(window);
  const { model: id, thinking } = (await chosen()) ?? {};
  assert.deepEqual([id, thinking], ["fair", "low"]);
  const from = model.requests.length;
  await window.ask("Say hello.");
  await eventually("a request to the model", () => model.requests.length > from);
  const home = (await window.surface()).session ?? "";
  await window.newSurface();
  await window.inViewBut(home);
  await asksNothing(window);
  assert.deepEqual([...new Set(model.requests.slice(from).map((one) => one.model))], ["fair"]);
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

void it("what a person asks before the choice stays, Exo is not said to be at work on it, Pause comes to paused, and after the choice the page says what Exo does", async () => {
  await provide();
  const window = await homeOf(tom);
  await asksWhich(window);
  const from = model.requests.length;
  const exo = (circle: string, line: string | null, bar: string) => window.browser.wait(`document.querySelector(".exo-circle [role=img]")?.ariaLabel === ${JSON.stringify(circle)} && (document.querySelector(".doing p")?.textContent ?? null) === ${JSON.stringify(line)} && document.querySelector(".exo-bar .say")?.textContent === ${JSON.stringify(bar)}`);
  await window.ask("Say hello.");
  await exo("Exo is at rest", "Exo waits for a model", "Exo can edit here. A purple edge marks its changes.");
  assert.equal(await window.browser.evaluate(`document.querySelector(".doing [role=status]").textContent`), "Exo waits for a model", "a screen reader hears the same");
  await window.browser.click('.exo-bar [aria-label="Pause Exo"]');
  await exo("Exo is paused", null, "Exo is paused. It still answers when you write @Exo.");
  await window.browser.click('.exo-bar [aria-label="Resume Exo"]');
  assert.equal(model.requests.length, from);
  await openModels(window);
  await pickModel(window, "fair");
  const release = model.hold();
  await useIt(window);
  await window.browser.wait(`document.querySelector(".exo-circle [role=img]")?.ariaLabel === "Exo is working" && ["Thinking", "Working"].some((word) => document.querySelector(".doing p")?.textContent.startsWith(word))`);
  release();
  await eventually("a request to the model", () => model.requests.length > from);
  await exo("Exo is at rest", null, "Exo can edit here. A purple edge marks its changes.");
  assert.match(JSON.stringify(model.requests[from]?.messages), /Say hello\./u);
  assert.equal(model.requests[from]?.model, "fair");
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});

void it("the question does not come while somebody presses, and then comes whole", async () => {
  const { browser } = await homeOf(tom);
  const isThere = `document.querySelector("[data-exo-choose]") !== null`;
  await browser.wait(`document.querySelector("[data-exo-sign-in]") !== null`);
  // What stands there at the moment it comes.
  await browser.evaluate(`new MutationObserver((_, own) => { const one = document.querySelector("[data-exo-choose]"); if (one) { window.came = one.querySelector('[data-providers-picker="pick"]') !== null; own.disconnect(); } }).observe(document, { childList: true, subtree: true })`);
  const mouse = (type: string) => browser.call("Input.dispatchMouseEvent", { type, x: 600, y: 600, button: "left", clickCount: 1 });
  await mouse("mousePressed");
  await provide();
  // Long enough for the page to have heard of it.
  await new Promise((done) => setTimeout(done, 2_000));
  assert.equal(await browser.evaluate(isThere), false, "while the button is down");
  await mouse("mouseReleased");
  await browser.wait(isThere);
  assert.equal(await browser.evaluate("window.came"), true);
  assert.deepEqual([browser.errors, server.errors], [[], []]);
});

void it("somebody who may not choose reads who can; it goes when an owner chose elsewhere, and who comes later is asked nothing", async () => {
  await provide();
  const window = await homeOf(await person(server, { name: "Mia" }, context));
  assert.deepEqual(await asksWhich(window), { says: `Exo has no model yet. An owner of this Exo, at 127.0.0.1:${String(server.port)}, needs to choose one.`, button: null });
  await chooseModel(server, tom, "fair", "low");
  await asksNothing(window);
  await asksNothing(await homeOf(tom));
  assert.deepEqual([window.browser.errors, server.errors], [[], []]);
});
