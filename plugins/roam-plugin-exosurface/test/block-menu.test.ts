// The menu of a block's handle on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { insert, plain } from "./every-kind.ts";
import { onOneServer } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const openSurface = await onOneServer(skip);
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const LINES = [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")];

void it("a person deletes a line by the handle's menu, with the mouse and with keys; both see it", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    await bob.putCaret("three", 4);
    await hers.key("two", "Enter");
    await surface.press("Escape");
    assert.deepEqual(await hers.items(), [], "Escape closes it");
    assert.equal(await surface.browser.evaluate(`document.activeElement === ${hers.handle("two")}`), true, "and the handle has the focus again");
    await hers.press("two");
    await hers.choose("Delete");
    for (const one of [hers, his]) await one.shows(["Pack bags", "Lock the door"]);
    assert.equal(await bob.caret(), "three: Lock| the door", "whoever types keeps the cursor");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["one", "three"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a kept line stays when its removal is refused, the menu then offers none, and a reader has no handles", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    // Kept while her menu is open: it still has Delete.
    await hers.press("one");
    assert.ok((await hers.items()).includes("Delete"));
    assert.ok((await surface.exo.act({ do: "keep", ref: "one", keep: "words" })).ok);
    await hers.choose("Delete");
    await surface.shows("Nothing was changed.");
    await hers.shows(["Pack bags", "Book the train", "Lock the door"]);
    await surface.upToDate();
    await surface.browser.evaluate(`${hers.handle("one")}.click()`);
    assert.ok(!(await hers.items()).includes("Delete"));

    await his.there("two", true);
    await surface.role(bob, "viewer");
    await his.there("two", false);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Move up, Move down and their keys move a line for both; the keys leave the cursor where it is", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    await hers.press("one");
    assert.deepEqual((await hers.items()).filter((name) => name.startsWith("Move")), ["Move down"]);
    await hers.choose("Move down");
    for (const one of [hers, his]) await one.shows(["Book the train", "Pack bags", "Lock the door"]);
    await surface.putCaret("one", 4);
    await hers.arrow("ArrowDown");
    await surface.typeEach("ed");
    for (const one of [hers, his]) await one.shows(["Book the train", "Lock the door", "Packed bags"]);
    await hers.arrow("ArrowUp");
    await hers.arrow("ArrowUp");
    for (const one of [hers, his]) await one.shows(["Packed bags", "Book the train", "Lock the door"]);
    assert.equal(await surface.caret(), "one: Packed| bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
