// Ticks, picks, numbers and times on a surface in Pi Roam, in real browsers: shared-page#acceptance-units on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import type { InputBlock } from "../editor/blocks.ts";
import { insert } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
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
    await bob.browser.evaluate(`(() => { const send = WebSocket.prototype.send; const late = []; WebSocket.prototype.send = function (...sent) { late.push([this, sent]); }; window.letGo = () => { WebSocket.prototype.send = send; for (const [one, sent] of late) send.apply(one, sent); }; })()`);
    await bob.tick("todo");
    await bob.values({ todo: true });
    await surface.role(bob, "viewer");
    await bob.browser.evaluate("window.letGo()");
    await bob.shows("You do not have the right to do this on this surface.");
    await bob.values({ todo: false });
    await bob.browser.wait(`${bob.part("todo", ".ck")}.disabled && ${bob.part("rice", ".val")}.readOnly && ${bob.part("time", ".when")}.readOnly`);
    await surface.values({ todo: false });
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
