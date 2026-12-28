// What a person is told of their work on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { inspect } from "node:util";
import { openEstimate, PRESS, pressLater } from "../demo/estimate.ts";
import { breakable, holdBack, letGo, NARROW, WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const LINE = [insert("b1", plain, { "": "pack bags" })];

void it("says that letters are not saved yet once they are late, moves no line, and is gone when they are saved", { skip }, async () => {
  const surface = await openSurface(LINE);
  try {
    const top = () => surface.browser.evaluate<number>(`${surface.part("b1", ".txt")}.getBoundingClientRect().top`);
    await surface.putCaret("b1");
    const before = await top();
    await holdBack(surface.browser);
    await surface.type(" tonight");
    assert.equal((await surface.words()).includes("Not saved yet"), false, "not at once");
    await surface.shows("Not saved yet.");
    assert.equal(await top(), before);
    await letGo(surface.browser);
    await surface.browser.wait(`document.querySelector(".status") === null`);
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], "pack bags tonight"); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("stands while letters are not saved, a batch that ended with an error among them, and goes once it is taken", { skip }, async () => {
  const surface = await openSurface(LINE);
  try {
    const { browser } = surface;
    await surface.putCaret("b1");
    await breakable(browser);
    await browser.evaluate("lose()");
    await surface.type(" to");
    await browser.wait("lost > 0");
    await browser.evaluate("cut()"); // The batch's call ends with an error now: nobody knows whether it was taken.
    await browser.wait(`Object.values(localStorage).some((kept) => kept.includes('"uncertain":true'))`);
    await surface.shows("Not saved yet.");
    for (const letter of "night") {
      await surface.type(letter);
      await new Promise((done) => setTimeout(done, 500));
      assert.ok((await surface.words()).includes("Not saved yet."), `after "${letter}"`);
    }
    await surface.says("b1", "pack bags tonight");
    await browser.evaluate("back()");
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], "pack bags tonight"); });
    await browser.wait(`document.querySelector(".status") === null`);
    await surface.says("b1", "pack bags tonight");
  } finally {
    await surface.close();
  }
});

void it("offers refused words for copying, with the reason, until the person removes them; the page is read only at once", { skip }, async () => {
  const surface = await openSurface(LINE);
  try {
    const bob = await surface.another("Bob");
    await bob.putCaret("b1");
    await holdBack(bob.browser);
    await bob.type(" tonight");
    await surface.role(bob, "viewer");
    await bob.browser.wait(`${bob.part("b1", ".txt")}.contentEditable === "false"`);
    await letGo(bob.browser);
    await bob.shows("You may not write on this surface.");
    const offered = `document.querySelector(".refused .said")?.textContent`;
    await bob.browser.wait(`${offered} === " tonight"`);
    await bob.says("b1", "pack bags");
    await bob.browser.reload();
    await bob.browser.wait(`${offered} === " tonight"`);
    const button = (words: string) => `[...document.querySelectorAll(".refused button")].find((one) => one.textContent === "${words}")`;
    await bob.browser.evaluate(`navigator.clipboard.writeText = async (words) => { window.copied = words; }; ${button("Copy")}.click()`);
    await bob.browser.wait(`window.copied === " tonight" && ${button("Copied")}`);
    await bob.browser.evaluate(`${button("Remove")}.click()`);
    await bob.browser.wait(`document.querySelector(".status") === null`);
    await surface.says("b1", "pack bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a second tab has the surface; Use it here takes it back, and a press that waited goes once", { skip }, async () => {
  const estimate = await openEstimate();
  try {
    const { browser } = estimate.page;
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.savedAs({ quantity: "6", price: "7" });
    await holdBack(browser);
    await estimate.press();
    await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
    await browser.wait(`document.querySelector(".status")?.textContent.includes("This surface is open in another tab.") && document.querySelector(".sheet") === null`);
    await letGo(browser);
    await browser.evaluate(`[...document.querySelectorAll(".status button")].find((one) => one.textContent === "Use it here").click()`);
    await estimate.total("42");
    // One more press behind it, with a total of its own: a second turn of the first would be there by then.
    await pressLater(estimate, "1", "427");
    await estimate.ended(3);
    assert.equal(estimate.turns().filter((words) => PRESS.test(words)).length, 2);
    // The first tab took its press back when it lost the surface. The server may note that, and nothing else.
    const { errors } = estimate.page.server;
    assert.deepEqual([browser.errors, errors.filter((one) => !inspect(one, { depth: 5 }).includes("aborted by its caller"))], [[], []]);
  } finally {
    await estimate.close();
  }
});

for (const viewport of [WIDE, NARROW])
  void it(`the line a person types in at the very foot stays in sight over it, ${String(viewport.width)} pixels wide`, { skip }, async () => {
    const surface = await openSurface(Array.from({ length: 60 }, (_, n) => insert(`l${String(n)}`, plain, { "": `Line ${String(n)}` })), viewport);
    try {
      const { browser } = surface;
      const inSight = () => browser.wait(`((line, bar) => line.matches(".txt") && bar && line.getBoundingClientRect().bottom <= bar.getBoundingClientRect().top)(document.activeElement, document.querySelector(".status"))`);
      const top = () => browser.evaluate<number>(`${surface.part("l59", ".txt")}.getBoundingClientRect().top`);
      await browser.evaluate(`${surface.part("l59", ".txt")}.scrollIntoView({ block: "end" })`);
      await surface.putCaret("l59");
      await holdBack(browser);
      await surface.type(" a");
      const before = await top();
      await surface.shows("Not saved yet.");
      await inSight();
      await surface.type("b");
      await surface.says("l59", "Line 59 ab");
      await inSight();
      for (const lines of [61, 62]) {
        await surface.press("Enter");
        await browser.wait(`document.querySelectorAll(".sheet .b").length === ${String(lines)} && document.activeElement !== ${surface.part("l59", ".txt")}`);
        await inSight();
      }
      assert.ok((await top()) < before, "the page went up under the person's line");
      // Someone who reads further up is left there, and nothing scrolls back when the line goes.
      await browser.evaluate(`${surface.part("l5", ".txt")}.scrollIntoView({ block: "center" })`);
      const reading = await top();
      await letGo(browser);
      await browser.wait(`document.querySelector(".status") === null`);
      assert.equal(await top(), reading);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
