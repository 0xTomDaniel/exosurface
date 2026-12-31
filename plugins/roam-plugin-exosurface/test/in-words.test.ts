// roam-page-turns#runtime-final-failure: an answer that Exo gave only in words, also when asked once more, is there to read in full
// beside the sentence that says so. On a real Pi Roam server in real browsers; only the model is scripted.
import assert from "node:assert/strict";
import { after, afterEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { answersAre, boxesIn, comments, LONG, type Place, SENTENCE, showsAnswer, wordsTrip } from "../demo/in-words.ts";
import { limited } from "../demo/limits.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { receipt } from "../demo/surface-answers.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { pageClock } from "./page-clock.ts";
import { storedAct } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
type Screen = Awaited<ReturnType<typeof screenOf>>;
type Trip = Awaited<ReturnType<typeof wordsTrip>>;
const MARKUP = "Two ways:\n\n  1. <img src=x onerror=\"window.ran = true\">\n```js\nwindow.ran = true\n```\n**By boat**, from the harbour";
const ALERTS = `[...document.querySelectorAll(".foot [role=alert]")].map((one) => one.textContent)`;

// Not in a hook, whose time is the first test's: the start, and the first page and turn, are slow.
const start = async (): Promise<Trip> => {
  const trip = await wordsTrip();
  const first = await screenOf(trip.server, trip.bob, trip.session);
  await first.click("Comment on Pack bags");
  await first.type("How many?");
  await first.enter();
  await first.shows("You: How many?", "Exo: Two fit.New");
  await first.close();
  return trip;
};
const trip = skip === false ? await start() : undefined;
let server = trip?.server;
after(() => trip?.close(server));
const open: Screen[] = [];
afterEach(async () => {
  for (const one of open.splice(0)) {
    const errors = one.errors();
    await one.close();
    assert.deepEqual(errors, []);
  }
});
/** The surface on the screen of `who`; closed after the test. */
async function screen(who: "ann" | "bob", viewport?: Viewport) {
  assert.ok(trip && server);
  const on = await screenOf(server, trip[who], trip.session, viewport);
  open.push(on);
  return { on, does: trip.does, model: trip.model };
}
const selected = (on: Screen) => on.browser.evaluate<string>("getSelection().toString()");
const key = async (on: Screen, name: string, code: number, modifiers = 0) => {
  for (const type of ["rawKeyDown", "keyUp"]) await on.browser.call("Input.dispatchKeyEvent", { type, key: name, code: name.length === 1 ? `Key${name.toUpperCase()}` : name, windowsVirtualKeyCode: code, modifiers });
};

/** The long answer in `place`: it scrolls in its own box by the keys, can be selected, and leaves the page as wide as it was. */
async function readsLong(on: Screen, place: Place, words: string): Promise<void> {
  const box = `${boxesIn(place)}[0]`;
  // The page is scrolled as far as the foot, which may hold answers too, leaves it free.
  if (place === "thread") await on.browser.evaluate(`(() => {
    const one = ${box}, under = one.getBoundingClientRect().bottom - document.querySelector(".foot").getBoundingClientRect().top;
    let page = one.parentElement;
    while (!["auto", "scroll"].includes(getComputedStyle(page).overflowY)) page = page.parentElement;
    page.scrollBy({ top: Math.max(0, under), behavior: "instant" });
  })()`);
  const { height, isLonger, isWider } = await on.browser.evaluate<{ height: number; isLonger: boolean; isWider: boolean }>(`(() => {
    const one = ${box}, all = [one, document.querySelector(".exo-editor"), document.documentElement];
    return { height: one.getBoundingClientRect().height / innerHeight, isLonger: one.scrollHeight > one.clientHeight, isWider: all.some(({ scrollWidth, clientWidth }) => scrollWidth > clientWidth) };
  })()`);
  assert.ok(height > 0.05 && height < 0.35, `${String(height)} of the window`);
  assert.deepEqual([isLonger, isWider], [true, false]);
  await on.browser.evaluate(`${box}.focus()`);
  assert.ok(await on.browser.evaluate(`${box} === document.activeElement`), "the keys reach it");
  await key(on, "End", 35);
  await on.wait(`${box}.scrollTop + ${box}.clientHeight >= ${box}.scrollHeight - 1`);
  assert.ok(await on.browser.evaluate(`(() => {
    const one = ${box}, texts = document.createTreeWalker(one, NodeFilter.SHOW_TEXT), last = document.createRange();
    // The word's first letter, in whichever piece of text that is.
    let at = one.textContent.lastIndexOf("harbour");
    while (texts.nextNode() && at >= texts.currentNode.length) at -= texts.currentNode.length;
    last.setStart(texts.currentNode, at);
    last.setEnd(one, one.childNodes.length);
    const { left, top, width, height } = last.getBoundingClientRect();
    return last.toString() === "harbour" && one.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  })()`), "its last word is in sight");
  await key(on, "a", 65, 2);
  assert.equal(await selected(on), words);
  await on.browser.evaluate("getSelection().removeAllRanges()");
}

/** A finger moves the words in `box`, and the page lets it select them: that a held finger does, only a phone shows. */
async function byFinger(on: Screen, box: string): Promise<void> {
  const { x, y } = await on.browser.evaluate<{ x: number; y: number }>(`(() => { const one = ${box}; one.scrollIntoView({ block: "center" }); const { left, top, height } = one.getBoundingClientRect(); return { x: left + 60, y: top + height / 2 }; })()`);
  const touch = (type: string, ...touchPoints: { x: number; y: number }[]) => on.browser.call("Input.dispatchTouchEvent", { type, touchPoints });
  await on.browser.call("Emulation.setTouchEmulationEnabled", { enabled: true });
  await touch("touchStart", { x, y });
  for (const up of [20, 40, 60, 80, 100]) await touch("touchMove", { x, y: y - up });
  await touch("touchEnd");
  await on.wait(`${box}.scrollTop > 0`);
  assert.equal(await on.browser.evaluate(`getComputedStyle(${box}).userSelect`), "text");
}

void it("rule: a comment answered in words alone has them in its thread, as text, with Try again; also after a reload, until an answer is there", { skip }, async () => {
  const { on, does } = await screen("ann", WIDE);
  does.says = MARKUP;
  await comments(on, "Taxi 80", "Please change it");
  await receipt(on, `${SENTENCE}Try again`);
  await answersAre(on, "thread", MARKUP);
  await on.reload();
  await on.click("Comments on Taxi 80");
  await answersAre(on, "thread", MARKUP);
  const box = `${boxesIn("thread")}[0]`;
  assert.deepEqual(await on.browser.evaluate(`[${box}.innerText, window.ran ?? false]`), [MARKUP, false], "letter by letter, and nothing in it runs");
  assert.equal(await on.browser.evaluate(ALERTS + ".length"), 0, "said in one place");
  // By the mouse, from its first letter to below its last.
  const { x, y, to } = await on.browser.evaluate<{ x: number; y: number; to: number }>(`(() => { const one = ${box}; one.scrollIntoView({ block: "center" }); const words = document.createRange(); words.selectNodeContents(one); const { left, top } = words.getClientRects()[0]; return { x: left, y: top + 4, to: one.getBoundingClientRect().bottom - 2 }; })()`);
  await on.browser.call("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await on.browser.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: x + 300, y: to, button: "left", buttons: 1 });
  await on.browser.call("Input.dispatchMouseEvent", { type: "mouseReleased", x: x + 300, y: to, button: "left", clickCount: 1 });
  assert.equal(await selected(on), MARKUP);
  does.says = undefined;
  await on.click("Try again");
  await receipt(on, "Done in under a minute");
  await answersAre(on, "thread");
});

void it("rule: at the foot each answer in words stands beside its own sentence, for the one who asked alone, and only the sentence is an alert", { skip }, async () => {
  const { on, does } = await screen("ann", WIDE);
  does.says = "First we book the boat.";
  await on.pressBlock("go");
  await on.wait(`${ALERTS}.length === 1`);
  await answersAre(on, "foot");
  does.says = MARKUP;
  await on.pressBlock("go");
  await on.wait(`${ALERTS}.length === 2`);
  // Each button is its own sentence's: the newest act's is the upper one.
  await on.click("Show answer");
  await answersAre(on, "foot", MARKUP);
  await on.click("Show answer");
  await answersAre(on, "foot", MARKUP, "First we book the boat.");
  await on.click("Hide answer");
  await answersAre(on, "foot", "First we book the boat.");
  assert.deepEqual(await on.browser.evaluate(ALERTS), [SENTENCE, SENTENCE]);
  assert.equal(await on.browser.evaluate(`${boxesIn("foot")}[0].closest("[role=alert], [role=status], [aria-live]")`), null, "no answer is read out by itself");
  const { on: his } = await screen("bob");
  await his.wait(`document.querySelector(".foot .exo-circle")`);
  assert.equal(await his.has("Show answer"), false);
});

void it("rule: words that answer a finished change are at the foot too, once for all that they answer, and Hide this takes them away whole; a look that failed without words is the bar's alone", { skip }, async () => {
  const { on, does, model } = await screen("ann", WIDE);
  assert.ok(trip && server);
  const report = await follow(server, trip.ann, trip.session);
  const before = await on.browser.evaluate<number>(`${ALERTS}.length`);
  const told = (many: number) => on.wait(`${ALERTS}.length === ${String(many)}`);
  const { pass } = await pageClock(on.browser); // It loads the page anew.
  await told(before);
  const bar = (words: string) => on.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`);
  const finishes = async (ref: string) => {
    await on.clickLine(ref);
    await on.type("Now: ");
    await on.enter();
  };
  does.says = undefined;
  does.breaks = "after its change"; // To a look it refuses.
  await finishes("line-6");
  await pass(10_000);
  await bar("Exo stopped before it finished. What it already changed is still here. Try again.");
  assert.equal(await on.browser.evaluate<number>(`${ALERTS}.length`), before);
  does.breaks = false;
  does.says = "Both are fine.";
  const free = model.hold();
  await finishes("line-7");
  await pass(10_000);
  await on.wait('document.querySelector(".asking .doing p")?.textContent === "Looking at your change"');
  const [first] = (await report.hears("the first look", ({ causes }) => causes.some(({ ended }) => ended === undefined))).causes.filter(({ ended }) => ended === undefined);
  // Two acts behind it, which one turn has and the same words answer.
  await on.pressBlock("go");
  await finishes("line-8");
  await pass(10_000);
  const behind = ({ causes }: typeof report.heard[number]) => causes.filter(({ cause, ended }) => ended === undefined && cause !== first?.cause);
  const both = behind(await report.hears("the look and the press behind it", (now) => ["edit", "press"].every((kind) => behind(now).some((one) => one.kind === kind)))).map(({ cause }) => cause);
  assert.equal(both.length, 2);
  // Saved is not yet with Exo: only what Pi Roam has as the first turn ends goes into the next one together.
  const { dataDir } = server;
  await limited("Pi Roam to have both", async () => { while (!both.every((cause) => typeof storedAct(dataDir, trip.session, cause)?.["acceptedAt"] === "number")) await sleep(20); }, undefined, 20_000);
  free();
  const over = await report.hears("the end of both", (now) => both.every((cause) => now.causes.some((one) => one.cause === cause && one.ended !== undefined)));
  assert.deepEqual(over.causes.filter(({ cause }) => both.includes(cause)).map(inWord), ["failed: undelivered", "failed: undelivered"]);
  assert.deepEqual(over.undelivered.filter(({ cause }) => both.includes(cause)).map(({ text }) => text), ["Both are fine.", "Both are fine."]);
  await told(before + 1);
  await showsAnswer(on, "Both are fine.");
  await on.click("Hide this");
  await told(before);
  // Its own words, after a look alone: nobody asked, so no answer is said to be missing.
  does.says = "That is a good time.";
  await finishes("line-9");
  await pass(10_000);
  await bar("Exo looked and had nothing to add.");
  await told(before);
});

void it("rule: Hide this takes one sentence at the foot away with its answer, on this page alone and until it is loaded again; a later one comes all the same", { skip }, async () => {
  const { on, does } = await screen("ann", NARROW);
  const count = () => on.browser.evaluate<number>(`${ALERTS}.length`);
  const told = (many: number) => on.wait(`${ALERTS}.length === ${String(many)}`);
  const focused = () => on.browser.evaluate<string | null>(`document.activeElement.getAttribute("aria-label") ?? document.activeElement.textContent`);
  const before = await count();
  does.says = "Take the train.";
  await on.pressBlock("go");
  await told(before + 1);
  await showsAnswer(on, "Take the train.");
  await on.click("Hide this");
  await told(before);
  await answersAre(on, "foot");
  for (let left = before; left > 0; left--) {
    assert.equal(await focused(), "Show answer", "the focus is at the next one");
    await on.click("Hide this");
    await told(left - 1);
  }
  assert.equal(await focused(), "Ask Exo", "after the last one it is at the circle");
  does.says = "Take the bus.";
  await on.pressBlock("go");
  await told(1);
  await showsAnswer(on, "Take the bus.");
  // Another act, though its words are those of one that is hidden.
  does.says = "Take the train.";
  await on.pressBlock("go");
  await told(2);
  await showsAnswer(on, "Take the train.");
  await answersAre(on, "foot", "Take the train.", "Take the bus.");
  await on.reload();
  await told(before + 2);
  await on.click("Hide this"); // Of both acts with the same words, which are said once.
  await told(before + 1);
  await showsAnswer(on, "Take the bus.");
});

void it("rule: when the last sentence at the foot goes while Exo's field is open, the field stays open and the cursor is in it", { skip }, async () => {
  const { on, does } = await screen("ann", NARROW);
  const count = () => on.browser.evaluate<number>(`${ALERTS}.length`);
  const before = await count();
  does.says = "Walk there.";
  await on.pressBlock("go");
  await on.wait(`${ALERTS}.length === ${String(before + 1)}`);
  await on.click("Ask Exo");
  for (let left = before; left >= 0; left--) {
    await on.click("Hide this");
    await on.wait(`${ALERTS}.length === ${String(left)}`);
  }
  assert.deepEqual(await on.box(), { pill: null, words: "", focused: true });
  await on.escape();
});

for (const viewport of [WIDE, NARROW])
  void it(`rule: at ${String(viewport.width)} a long answer scrolls in its own box in both places, and the line typed in stays free; at the foot it is folded until the person opens it`, { skip }, async () => {
    const { on, does, model } = await screen("bob", viewport);
    const words = `At ${String(viewport.width)}:\n${LONG}`;
    does.says = words;
    const before = await on.browser.evaluate<number>(`${ALERTS}.length`);
    const free = model.hold();
    await on.pressBlock("go");
    // The last line above the foot.
    const low = await on.browser.evaluate<string>(`[...document.querySelectorAll('.b[data-id^="line-"]')].findLast((one) => one.getBoundingClientRect().bottom < document.querySelector(".foot").getBoundingClientRect().top - 12).dataset.id`);
    await on.clickLine(low);
    free();
    // The page goes up once, by what the sentence would cover of the line and the air under it.
    await on.wait(`${ALERTS}.length === ${String(before + 1)}`);
    await on.wait(`document.activeElement.getBoundingClientRect().bottom + 12 <= document.querySelector(".foot").getBoundingClientRect().top`);
    assert.equal(await on.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), low);
    await answersAre(on, "foot");
    const [folded, bare] = await on.browser.evaluate<[number, number]>(`(() => {
      const foot = document.querySelector(".foot .status"), buttons = [...foot.querySelectorAll("button")];
      const high = () => foot.getBoundingClientRect().height;
      const folded = high();
      for (const one of buttons) one.style.display = "none";
      const bare = high();
      for (const one of buttons) one.style.display = "";
      return [folded, bare];
    })()`);
    assert.equal(folded, bare, "folded, the foot is as high as with the sentence alone");
    const at = await on.top(low);
    await showsAnswer(on, words);
    assert.equal(await on.top(low), at, "no line moves under the press");
    await readsLong(on, "foot", words);
    await on.click("Hide answer");
    await answersAre(on, "foot");
    assert.equal(await on.browser.evaluate(`document.querySelector(".foot .status").getBoundingClientRect().height`), folded);
    await comments(on, viewport.phone ? "Line 1" : "Line 0", "Which boat?");
    await answersAre(on, "thread", words);
    if (viewport.phone) await byFinger(on, `${boxesIn("thread")}[0]`);
    await readsLong(on, "thread", words);
  });

void it("rule: an answer in words is there after Pi Roam was started again", { skip }, async () => {
  const { on, does } = await screen("ann");
  assert.ok(server);
  const before = await on.browser.evaluate<number>(`${ALERTS}.length`);
  does.says = "By boat, from the harbour";
  await on.pressBlock("go");
  await on.wait(`${ALERTS}.length === ${String(before + 1)}`);
  await showsAnswer(on, "By boat, from the harbour");
  server = await server.restart(context);
  const { on: again } = await screen("ann");
  await again.waitFor("Show answer");
  await answersAre(again, "foot");
  await showsAnswer(again, "By boat, from the harbour");
});
