// Lines, sections and columns dragged by their handles with the mouse, by two people in two browsers on one surface in Pi Roam.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { changesIn } from "../demo/itinerary.ts";
import { holdBack, letGo, NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { onOneServer } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { storedTurns } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const heading = (ref: string, words: string) => insert(ref, { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": words });
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };

const openSurface = await onOneServer(skip);
/** Ann and Bob on a surface with these blocks. */
async function two(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks);
  t.after(() => ann.close());
  const bob = await ann.another("Bob");
  const order = async () => (await ann.exo.read()).blocks.map(({ ref }) => ref);
  return {
    ann, bob, order, hers: handleOn(ann.browser), his: handleOn(bob.browser),
    /** Waits until the blocks are saved in this order: whoever moves one sees it before. */
    saved: (refs: readonly string[]) => ann.saved((now) => { assert.deepEqual([...now.keys()], refs); }),
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}

void it("acceptance-drag: a line dragged between two others shows there for both, and whoever types keeps the cursor", { skip }, async (t) => {
  const { ann, bob, hers, his, order, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
  await bob.putCaret("two", 4);
  await ann.putCaret("two", 0);
  await hers.drag("three", { below: "one" });
  const now = ["Pack bags", "Lock the door", "Book the train"];
  await hers.shows(now);
  await his.shows(now);
  assert.equal(await ann.caret(), "two: |Book the train");
  // The line someone types in is dragged by another.
  await hers.drag("two", { above: "one" });
  await his.shows(["Book the train", "Pack bags", "Lock the door"]);
  assert.equal(await bob.caret(), "two: Book| the train");
  await bob.typeEach("!");
  await hers.shows(["Book! the train", "Pack bags", "Lock the door"]);
  // Escape lets go without a move.
  const hersIs = await ann.caret();
  await hers.lift("one", { below: "three" });
  await ann.press("Escape");
  // A hand lets go later than that: what the page put off until after the key is done by then.
  await ann.browser.evaluate("new Promise((done) => setTimeout(done))");
  await hers.letGo();
  assert.deepEqual(await order(), ["two", "one", "three"]);
  assert.equal(await ann.caret(), hersIs, "her cursor too");
  noErrors();
});

void it("acceptance-columns and -columns-close: a line dragged to another's right edge stands beside it, and out again both have the full width", { skip }, async (t) => {
  const { hers, his, order, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
  await hers.drag("two", { rightOf: "one" });
  for (const one of [hers, his]) await one.beside("one", "two");
  await hers.drag("two", { below: "three" });
  for (const one of [hers, his]) {
    await one.shows(["Pack bags", "Lock the door", "Book the train"]);
    await one.full("one");
  }
  assert.deepEqual(await order(), ["one", "three", "two"]);
  noErrors();
});

void it("a whole set of columns is dragged by the handle above it", { skip }, async (t) => {
  const { ann, hers, his, noErrors } = await two(t, [insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("one", "Pack bags", "left"), insert("right", COLUMN, { "": "" }, "set"), line("two", "Book the train", "right"), line("three", "Lock the door")]);
  await hers.drag("set", { below: "three" });
  for (const one of [hers, his]) {
    await one.shows(["Lock the door", "Pack bags", "Book the train"]);
    await one.beside("one", "two");
  }
  // On a narrow page the columns stand as single lines, each with its own handle.
  await ann.browser.size(NARROW);
  await hers.there("set", false);
  await hers.there("one", true);
  await ann.browser.size(DESKTOP);
  noErrors();
});

void it("acceptance-section: a heading dragged below another section takes its three lines along", { skip }, async (t) => {
  const { ann, hers, his, order, noErrors } = await two(t, [heading("food", "Food"), line("a", "Bread"), line("b", "Milk"), line("c", "Eggs"), heading("way", "The way"), line("d", "Train")]);
  await hers.lift("food", { below: "d" });
  assert.deepEqual(await hers.lifted(), ["food", "a", "b", "c"], "the page shows what goes along");
  await hers.letGo();
  const now = ["The way", "Train", "Food", "Bread", "Milk", "Eggs"];
  await hers.shows(now);
  await his.shows(now);
  assert.deepEqual(await order(), ["way", "d", "food", "a", "b", "c"]);
  // Exo is asked to look at the heading alone, once.
  const asked = () => storedTurns(ann.page.server.dataDir, ann.session).map((words) => changesIn(words).map(({ ref }) => ref));
  for (const end = Date.now() + 20_000; asked().length === 0 && Date.now() < end;) await sleep(50);
  assert.deepEqual(asked(), [["food"]]);
  noErrors();
});

void it("acceptance-conflicting-move: an older move changes nothing, and the person sees why", { skip }, async (t) => {
  const { ann, hers, his, saved, noErrors } = await two(t, [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
  // What Ann's page sends stays on its way until Bob has moved the line.
  await holdBack(ann.browser);
  await hers.drag("one", { below: "two" });
  await hers.shows(["Book the train", "Pack bags", "Lock the door"]);
  await his.drag("one", { below: "three" });
  const now = ["Book the train", "Lock the door", "Pack bags"];
  await saved(["two", "three", "one"]);
  await letGo(ann.browser);
  await ann.shows("was moved by someone else since");
  await hers.shows(now);
  await his.shows(now);
  noErrors();
});

void it("a card, a toggle, a choice, a line in a column and a set have a handle; what a card, a toggle or a choice holds has none, and its keys move nothing", { skip }, async (t) => {
  const group = (ref: string, value: Extract<BlockBody, { type: "group" }>["value"], words: string, parent: string | null = null) => insert(ref, { type: "group", text: true, value } as BlockBody, { "": words }, parent);
  const check: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
  const surface = await two(t, [
    group("trip", { as: "card" }, "Trip"), insert("bags", plain, { "": "Pack bags" }, "trip"), insert("paid", check, { "": "Paid" }, "trip"),
    group("now", { as: "toggle", open: true }, "Now"), insert("door", plain, { "": "Lock the door" }, "now"), insert("keys", plain, { "": "Hand in the keys" }, "now"),
    insert("meal", { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } }, { "": "Meal" }), insert("fish", { type: "option", text: true, value: { sends: "fish" } }, { "": "Fish" }, "meal"),
    insert("set", { type: "group", text: false, value: { as: "columns" } }, {}),
    insert("left", COLUMN, { "": "" }, "set"), insert("train", plain, { "": "Book the train" }, "left"),
    insert("right", COLUMN, { "": "" }, "set"), group("costs", { as: "card" }, "Costs", "right"), insert("ticket", plain, { "": "Ticket" }, "costs"),
  ]);
  const { ann, bob, hers, order } = surface;
  for (const ref of ["trip", "now", "meal", "set", "train", "costs"]) await hers.there(ref, true);
  for (const ref of ["bags", "paid", "door", "keys", "fish", "ticket"]) await hers.there(ref, false);

  const before = await order();
  for (const ref of ["bags", "door"]) {
    await ann.putCaret(ref);
    await hers.arrow("ArrowDown");
    await ann.typeEach("!");
  }
  await bob.says("door", "Lock the door!");
  assert.deepEqual(await order(), before);
  surface.noErrors();
});
