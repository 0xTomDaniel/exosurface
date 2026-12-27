// Lines, sections and columns dragged by their handles with the mouse, by two people in two browsers on one surface in Pi Roam.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceView } from "../contract.ts";
import { changesIn } from "../demo/itinerary.ts";
import { holdBack, letGo, NARROW, openSurface } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { storedTurns } from "./stored.ts";
import { clientOf, exoOf, newSurface } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const heading = (ref: string, words: string) => insert(ref, { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": words });
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };

/** Ann and Bob, each in a browser, on the one server of this file. */
let opened: ReturnType<typeof open> | undefined;
async function open() {
  const ann = await openSurface([]);
  try {
    return { ann, bob: await ann.another("Bob"), pi: (await thingsStore(ann.page.server.host, context)).pi };
  } catch (error) {
    await ann.close();
    throw error;
  }
}
after(async () => { await (await opened)?.ann.close(); });

/** Both on a new surface with these blocks. */
async function two(blocks: readonly Insert[]) {
  const { ann, bob, pi } = await (opened ??= open());
  const { page, browser } = ann;
  const session = await newSurface(page.server, page.as);
  const exo = await clientOf(page.server, exoOf(session), session);
  const put = await exo.act(...blocks);
  assert.ok(put.ok);
  const address = page.origin + targetPath([pi, session], { kind: "workspace", workspace: session }, { kind: "view", view: SurfaceView });
  for (const one of [browser, bob.browser]) {
    await one.open(address);
    await one.wait(`document.querySelector('.sheet [data-id="${blocks[0]?.block.ref ?? ""}"]')`);
  }
  const order = async () => (await exo.read()).blocks.map(({ ref }) => ref);
  return {
    ann, bob, session, order, hers: handleOn(browser), his: handleOn(bob.browser),
    /** Waits until the blocks are saved in this order: whoever moves one sees it before. */
    saved: async (refs: readonly string[]) => {
      for (const end = Date.now() + 10_000; (await order()).join() !== refs.join() && Date.now() < end;) await sleep(20);
      assert.deepEqual(await order(), refs);
    },
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}

void it("acceptance-drag: a line dragged between two others shows there for both, and whoever types keeps the cursor", { skip }, async () => {
  const { ann, bob, hers, his, order, noErrors } = await two([line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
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

void it("acceptance-columns and -columns-close: a line dragged to another's right edge stands beside it, and out again both have the full width", { skip }, async () => {
  const { hers, his, order, noErrors } = await two([line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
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

void it("a whole set of columns is dragged by the handle above it", { skip }, async () => {
  const { ann, hers, his, noErrors } = await two([insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("one", "Pack bags", "left"), insert("right", COLUMN, { "": "" }, "set"), line("two", "Book the train", "right"), line("three", "Lock the door")]);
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

void it("acceptance-section: a heading dragged below another section takes its three lines along", { skip }, async () => {
  const { ann, session, hers, his, order, noErrors } = await two([heading("food", "Food"), line("a", "Bread"), line("b", "Milk"), line("c", "Eggs"), heading("way", "The way"), line("d", "Train")]);
  await hers.lift("food", { below: "d" });
  assert.deepEqual(await hers.lifted(), ["food", "a", "b", "c"], "the page shows what goes along");
  await hers.letGo();
  const now = ["The way", "Train", "Food", "Bread", "Milk", "Eggs"];
  await hers.shows(now);
  await his.shows(now);
  assert.deepEqual(await order(), ["way", "d", "food", "a", "b", "c"]);
  // Exo is asked to look at the heading alone, once.
  const asked = () => storedTurns(ann.page.server.dataDir, session).map((words) => changesIn(words).map(({ ref }) => ref));
  for (const end = Date.now() + 20_000; asked().length === 0 && Date.now() < end;) await sleep(50);
  assert.deepEqual(asked(), [["food"]]);
  noErrors();
});

void it("acceptance-conflicting-move: an older move changes nothing, and the person sees why", { skip }, async () => {
  const { ann, hers, his, saved, noErrors } = await two([line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")]);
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
