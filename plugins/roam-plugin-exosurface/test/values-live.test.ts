// Ticks, picks, numbers and times on a surface in Pi Roam, in real browsers: shared-page#acceptance-units on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { holdBack, letGo } from "../demo/surface-page.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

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

void it("says why a word is no number and a wrong time no time, where the person sees it far down the page, and a later act leaves it to be read", { skip }, async () => {
  const lines = Array.from({ length: 60 }, (_, n) => insert(`l${String(n)}`, plain, { "": `line ${String(n)}` }));
  const surface = await openSurface([...lines, ...BLOCKS]);
  try {
    const { browser } = surface;
    /** The reason is on the screen, with nothing over it, while its field is. */
    const seen = async (why: string, field: string) => {
      await browser.wait(`((alert) => { if (alert?.innerText.trim() !== ${JSON.stringify(why)}) return false;
        const inView = (one) => { const { top, bottom, left, width } = one.getBoundingClientRect(), hit = document.elementFromPoint(left + width / 2, (top + bottom) / 2); return top >= 0 && bottom <= innerHeight && (one === hit || one.contains(hit)); };
        return inView(alert) && inView(${field}); })(document.querySelector("[role=alert]"))`);
    };
    await stopClock(browser);
    await browser.evaluate(`${surface.part("rice", ".val")}.scrollIntoView({ block: "center" })`);
    await surface.fill("rice", "lots", "Enter");
    await surface.values({ rice: "20 kilograms" });
    await seen("Use a number, like 50 or 30 pages.", surface.part("rice", ".val"));
    // An act that goes well right after it.
    await surface.tick("todo");
    await surface.saved((blocks) => { assert.deepEqual(blocks.get("todo")?.value, { holds: "check", value: true }); });
    await seen("Use a number, like 50 or 30 pages.", surface.part("rice", ".val"));
    await surface.fill("time", "noon", "Enter");
    await surface.values({ time: "09:00" });
    await seen("Use a time like 14:00 or 2pm.", surface.part("time", ".when"));
    // It could be read by now: it stands until the next act that goes well.
    await sixLater(browser);
    await seen("Use a time like 14:00 or 2pm.", surface.part("time", ".when"));
    await surface.fill("time", "12:00", "Enter");
    await browser.wait(`document.querySelector("[role=alert]") === null`);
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
