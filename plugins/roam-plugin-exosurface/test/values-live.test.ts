// Ticks, picks, numbers and times on a surface in Pi Roam, in real browsers: shared-page#acceptance-units on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { holdBack, letGo, NARROW, WIDE } from "../demo/surface-page.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { pageClock } from "./page-clock.ts";

const openSurface = await oneServer();
const input = (ref: string, value: InputBlock["value"], words: string) => insert(ref, { type: "input", text: true, value }, { "": words });
const option = (ref: string, words: string) => insert(ref, { type: "option", text: true, value: { sends: ref } }, { "": words }, "meal");
const BLOCKS = [
  input("todo", { holds: "check", value: false }, "Pack bags"),
  input("time", { holds: "time", value: "09:00" }, "Leave"),
  input("rice", { holds: "number", value: 20, unit: "kilograms" }, "Rice"),
  input("meal", { holds: "choice", many: false, picked: ["fish"] }, "Meal"),
  option("fish", "Fish"),
  option("soup", "Soup"),
];
const ALL = { todo: true, time: "14:00", rice: "30 kilograms", meal: "Soup" };

void it("a person ticks, picks, and changes a number and a time; the other sees it, and it is saved", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    await surface.tick("todo");
    await surface.fill("time", "2pm", "Enter");
    await surface.fill("rice", "30", "Enter");
    await surface.pick("Soup");
    await surface.values(ALL);
    await bob.values(ALL);
    await surface.saved((blocks) => {
      assert.deepEqual(Object.fromEntries(["todo", "time", "rice", "meal"].map((ref) => [ref, blocks.get(ref)?.value])), {
        todo: { holds: "check", value: true }, time: { holds: "time", value: "14:00" },
        rice: { holds: "number", value: 30, unit: "kilograms" }, meal: { holds: "choice", many: false, picked: ["soup"] },
      });
    });
    await surface.browser.reload();
    await surface.values(ALL);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("what is half typed in a number stays through another's change; Escape gives the surface's again", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    await surface.fill("rice", "4");
    await bob.fill("rice", "25", "Enter");
    await bob.tick("todo");
    await surface.values({ todo: true, rice: "4" });
    await surface.press("Escape");
    await surface.values({ rice: "25 kilograms" });
    await surface.fill("rice", "lots", "Enter");
    await surface.shows("Use a number, like 50 or 30 pages.");
    await surface.values({ rice: "25 kilograms" });
    await bob.values({ rice: "25 kilograms" });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a refused change shows the surface's value again, and why; without the right nothing can be set", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    // What Bob's page sends stays on its way until his right is gone.
    await holdBack(bob.browser);
    await bob.tick("todo");
    await bob.values({ todo: true });
    await surface.role(bob, "viewer");
    await letGo(bob.browser);
    await bob.shows("You do not have the right to do this on this surface.");
    await bob.values({ todo: false });
    await bob.browser.wait(`${bob.part("todo", ".ck")}.disabled && ${bob.part("rice", ".val")}.readOnly && ${bob.part("time", ".when")}.readOnly`);
    await surface.values({ todo: false });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** The page's clock stands still, until `sixLater`: a slow run changes nothing for what stands five seconds. */
const stopClock = (browser: Browser) => browser.evaluate("(() => { const { now } = Date, at = now(); Date.now = () => at; window.sixLater = () => { Date.now = () => now() + 6_000; }; })()");
const sixLater = (browser: Browser) => browser.evaluate("window.sixLater()");

for (const size of [NARROW, WIDE])
  void it(`a time or a number that cannot be read is said in Exo's bar, moves nothing, and goes after five seconds or once it can be read, ${String(size.width)} wide`, { skip }, async () => {
    const lines = Array.from({ length: 60 }, (_, n) => insert(`l${String(n)}`, plain, { "": `line ${String(n)}` }));
    const surface = await openSurface([...lines, ...BLOCKS], size);
    try {
      const { browser } = surface;
      const { pass } = await pageClock(browser);
      await surface.values({ rice: "20 kilograms", time: "09:00" });
      const bar = () => browser.evaluate<string>(`document.querySelector(".exo-bar [role=status]").textContent`);
      const says = (words: string) => browser.wait(`document.querySelector(".exo-bar [role=status]").textContent === ${JSON.stringify(words)}`);
      /** Where the circle, the bar's end and the field stand, and what the foot of the page says. */
      const stands = () => browser.evaluate(`[...[".exo-circle [role=img]", ".exo-bar", '[data-id="rice"]'].map((one) => Math.round(document.querySelector(one).getBoundingClientRect().bottom)), document.querySelector(".foot .status")?.textContent ?? ""]`);
      const [NUMBER, TIME] = ["Use a number, like 50 or 30 pages.", "Use a time like 14:00 or 2pm."];
      await browser.evaluate(`${surface.part("rice", ".val")}.scrollIntoView({ block: "center" })`);
      const before = await stands();
      await surface.fill("rice", "lots", "Enter");
      await says(NUMBER);
      await surface.values({ rice: "20 kilograms" });
      assert.deepEqual(await stands(), before);
      // An act that goes well right after it leaves it to be read.
      await surface.tick("todo");
      await surface.saved((blocks) => { assert.deepEqual(blocks.get("todo")?.value, { holds: "check", value: true }); });
      await pass(3_000);
      assert.equal(await bar(), NUMBER);
      await pass(2_500);
      assert.notEqual(await bar(), NUMBER);
      await surface.fill("time", "noon", "Enter");
      await says(TIME);
      await surface.values({ time: "09:00" });
      // The time it has is right too, and changes nothing.
      await surface.fill("time", "9:00", "Enter");
      await browser.wait(`document.querySelector(".exo-bar [role=status]").textContent !== ${JSON.stringify(TIME)}`);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("why an act was refused is still there to be read after a later act went well", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const bob = await surface.another("Bob");
    const why = "You do not have the right to do this on this surface.";
    await stopClock(bob.browser);
    await holdBack(bob.browser);
    await bob.tick("todo");
    await surface.role(bob, "viewer");
    await letGo(bob.browser);
    await bob.shows(why);
    await surface.role(bob, "editor");
    await bob.browser.wait(`!${bob.part("todo", ".ck")}.disabled`);
    await bob.tick("todo");
    await surface.saved((blocks) => { assert.deepEqual(blocks.get("todo")?.value, { holds: "check", value: true }); });
    // The page is told that this one was taken before it shows what Exo does after it.
    assert.ok((await surface.exo.act(insert("later", plain, { "": "from Exo" }))).ok);
    await bob.says("later", "from Exo");
    assert.ok((await bob.browser.evaluate<string>(`document.querySelector("[role=alert]")?.innerText ?? "gone"`)).includes(why));
    await sixLater(bob.browser);
    await bob.tick("todo");
    await bob.browser.wait(`document.querySelector("[role=alert]") === null`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the drawing is taken down when the person leaves the surface, and when it opens in another tab", { skip }, async () => {
  const surface = await openSurface(BLOCKS);
  try {
    const hold = () => surface.browser.evaluate(`window.drawn = document.querySelector('.b[data-id="meal"] .viz'); drawn.childNodes.length > 0`);
    const down = () => surface.browser.wait("!drawn.isConnected && drawn.childNodes.length === 0");
    assert.equal(await hold(), true);
    await surface.browser.evaluate(`window.here = location.href; history.pushState({}, "", "/"); dispatchEvent(new PopStateEvent("popstate"))`);
    await down();
    await surface.browser.evaluate(`history.pushState({}, "", here); dispatchEvent(new PopStateEvent("popstate"))`);
    await surface.values({ rice: "20 kilograms" });
    assert.equal(await hold(), true);
    await surface.browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
    await down();
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-units: an amount set without a unit keeps its own, and the next one below starts in it, outside and in a card", { skip }, async () => {
  const rice = (ref: string, parent?: string) => insert(ref, { type: "input", text: true, value: { holds: "number", value: 20, unit: "kilograms" } }, { "": "Rice" }, parent);
  const surface = await openSurface([rice("out"), insert("card", { type: "group", text: true, value: { as: "card" } }, { "": "To buy" }), rice("in", "card")]);
  try {
    const bob = await surface.another("Bob");
    for (const [ref, place] of [["out", ".sheet >"], ["in", '[data-id="card"]']] as const) {
      await surface.fill(ref, "30", "Enter");
      for (const one of [surface, bob]) await one.values({ [ref]: "30 kilograms" });
      await surface.putCaret(ref);
      await surface.press("Enter");
      await surface.typeEach("Beans");
      // The other person gives the new one its number.
      const beans = `[...document.querySelectorAll('${place} .b[data-type="amount"]')].find((one) => one.querySelector(".txt").textContent === "Beans")`;
      await bob.browser.wait(beans);
      const next = await bob.browser.evaluate<string>(`${beans}.dataset.id`);
      await bob.values({ [next]: "0 kilograms" });
      await bob.fill(next, "5", "Enter");
      for (const one of [surface, bob]) await one.values({ [ref]: "30 kilograms", [next]: "5 kilograms" });
      await surface.saved((blocks) => {
        assert.deepEqual([ref, next].map((one) => blocks.get(one)?.value), [30, 5].map((value) => ({ holds: "number", value, unit: "kilograms" })));
        assert.equal(blocks.get(next)?.parent, blocks.get(ref)?.parent);
      });
    }
    // Another unit is said with the number, and goes on too.
    await bob.fill("out", "12 bags", "Enter");
    await surface.values({ out: "12 bags" });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a slider moved by the mouse or by keys is one change, at the end of the move; the other sees it, a refused one goes back", { skip }, async () => {
  const slider = (ref: string, parent?: string) => insert(ref, { type: "input", text: true, value: { holds: "number", value: 3, unit: "nights", slider: { min: -10, max: 10 } } }, { "": `Stay ${ref}` }, parent);
  const surface = await openSurface([
    slider("out"), insert("card", { type: "group", text: true, value: { as: "card" } }, { "": "Trip" }), slider("in", "card"), insert("end", plain, { "": "End" }),
    insert("unset", { type: "input", text: true, value: { holds: "number", value: null, unit: "nights", slider: { min: 2, max: 9 } } }, { "": "Nobody has set it" }),
    insert("sample", { type: "group", text: true, value: { as: "card", example: true } }, { "": "How it could look" }), slider("drawn", "sample"),
  ]);
  try {
    const bob = await surface.another("Bob");
    const value = (ref: string) => surface.exo.read().then(({ blocks }) => (blocks.find((block) => block.ref === ref)?.value as { readonly value: number }).value);
    const range = (ref: string) => surface.part(ref, "input[type=range]");
    const stands = (one: typeof bob | typeof surface, ref: string, at: number) => one.browser.wait(`${range(ref)}?.value === "${String(at)}" && ${one.part(ref, "output")}.textContent === "${String(at)} nights"`);
    assert.equal(await surface.browser.evaluate(`${surface.part("unset", "output")}.textContent`), "");
    for (const ref of ["out", "in"]) {
      await surface.browser.wait(`${range(ref)}?.matches(":enabled")`);
      const before = (await surface.exo.read()).revision;
      const { left, right, y } = await surface.browser.evaluate<{ readonly left: number; readonly right: number; readonly y: number }>(`((one) => { one.scrollIntoView({ block: "center" }); const { left, right, top, height } = one.getBoundingClientRect(); return { left, right, y: top + height / 2 }; })(${range(ref)})`);
      const mouse = (type: string, x: number) => surface.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: 1, clickCount: 1 });
      await mouse("mousePressed", left + (right - left) * 0.65);
      for (const part of [0.5, 0.3, 0.1]) await mouse("mouseMoved", left + (right - left) * part);
      await mouse("mouseMoved", left - 20);
      await stands(surface, ref, -10);
      assert.deepEqual([await value(ref), (await surface.exo.read()).revision], [3, before], "nothing is saved while it moves");
      await mouse("mouseReleased", left - 20);
      await stands(bob, ref, -10);
      assert.deepEqual([await value(ref), (await surface.exo.read()).revision], [-10, before + 1], "one change");
      // A key held down.
      await surface.browser.evaluate(`${range(ref)}.focus()`);
      const key = (type: string) => surface.browser.call("Input.dispatchKeyEvent", { type, key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
      for (let times = 0; times < 3; times++) await key("keyDown");
      await stands(surface, ref, -7);
      assert.equal(await value(ref), -10);
      await key("keyUp");
      await stands(bob, ref, -7);
      assert.deepEqual([await value(ref), (await surface.exo.read()).revision], [-7, before + 2]);
    }
    await surface.saved((blocks) => { assert.deepEqual(blocks.get("in")?.value, { holds: "number", value: -7, unit: "nights", slider: { min: -10, max: 10 } }); });
    assert.equal(await surface.browser.evaluate(`document.querySelectorAll('[data-id="sample"] input[type=range]').length`), 0, "an example has none");
    await surface.shows("3 nights");
    // What Bob's page sends stays on its way until his right is gone.
    await holdBack(bob.browser);
    await bob.browser.evaluate(`${range("in")}.focus()`);
    for (const type of ["keyDown", "keyUp"]) await bob.browser.call("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await stands(bob, "in", 10);
    await surface.role(bob, "viewer");
    await letGo(bob.browser);
    await bob.shows("You do not have the right to do this on this surface.");
    await stands(bob, "in", -7);
    await bob.browser.wait(`${range("in")}.matches(":disabled") && ${range("out")}.matches(":disabled")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
