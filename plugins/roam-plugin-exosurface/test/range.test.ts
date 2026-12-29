// Several selected blocks and one act for all of them, on a surface in Pi Roam, in real browsers: shared-page#acceptance-range-delete,
// -range-undo and -range-kept. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const FIVE = [line("bags", "Pack bags"), line("train", "Book the train"), line("door", "Lock the door"), line("keys", "Leave the keys"), line("go", "Go")];
const ALL = ["Pack bags", "Book the train", "Lock the door", "Leave the keys", "Go"];
const LEFT = ["Pack bags", "Go"];

const openSurface = await oneServer();
/** Ann and Bob, each on a page of their own. */
const open = async (blocks: readonly Insert[]) => {
  const surface = await openSurface(blocks);
  const { browser: bobs } = await surface.another("Bob");
  const pages = [keepingOn(surface.browser), keepingOn(bobs)] as const;
  return {
    surface, bobs, ...undoingOn(surface.browser),
    /** Ann selects from one block to another, and presses Delete in the menu of one of them. */
    deletes: async (from: string, to: string, on: string) => {
      const [hers, hand] = [pages[0], handleOn(surface.browser)];
      await hers.hold(from, "shift");
      await hers.hold(to, "shift");
      await hand.press(on);
      assert.ok((await hand.items()).includes("Delete"));
      await hand.choose("Delete");
    },
    both: async (lines: readonly string[]) => { for (const page of pages) await page.shows(lines); },
  };
};

void it("acceptance-range-delete: one press of Delete removes the three selected lines of five as one act, and another person sees no state between", { skip }, async () => {
  const { surface, bobs, deletes, both } = await open(FIVE);
  try {
    const { revision } = await surface.exo.read();
    await bobs.evaluate(`(() => {
      const lines = () => [...document.querySelectorAll(".sheet .txt")].filter((one) => one.checkVisibility()).map((one) => one.textContent).join("|");
      window.seen = [lines()];
      new MutationObserver(() => { if (window.seen.at(-1) !== lines()) window.seen.push(lines()); }).observe(document.querySelector(".sheet"), { childList: true, subtree: true });
    })()`);
    await deletes("train", "keys", "door");
    await both(LEFT);
    assert.deepEqual(await bobs.evaluate("window.seen"), [ALL.join("|"), LEFT.join("|")]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["bags", "go"]); });
    // The document counts one for each act.
    assert.equal((await surface.exo.read()).revision, revision + 1);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-range-undo: one Undo brings all of them back in their first order, one Redo deletes them again", { skip }, async () => {
  const { surface, deletes, both, undo, redo } = await open(FIVE);
  try {
    await deletes("keys", "train", "train");
    await both(LEFT);
    await undo();
    await both(ALL);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], FIVE.map(({ block }) => block.ref)); });
    await redo();
    await both(LEFT);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["bags", "go"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [what, kept, blocks] of [
  ["a kept line among them", "train", FIVE.slice(0, 3)],
  ["a kept line inside a selected card", "nights", [line("bags", "Pack bags"), insert("hotel", card, { "": "Hotel" }), line("nights", "Two nights", "hotel"), line("door", "Lock the door")]],
] as const)
  void it(`acceptance-range-kept: with ${what} Delete removes nothing, and the surface says why`, { skip }, async () => {
    const { surface, deletes, both } = await open(blocks);
    try {
      assert.ok((await surface.exo.act({ do: "keep", ref: kept, keep: "words" })).ok);
      await keepingOn(surface.browser).says(kept, "kept by Exo");
      const before = await surface.exo.read();
      await deletes("bags", "door", "bags");
      await surface.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
      await both(blocks.filter(({ block }) => block.ref !== "hotel").map(({ words }) => words[""] ?? ""));
      assert.deepEqual(await surface.exo.read(), before);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
