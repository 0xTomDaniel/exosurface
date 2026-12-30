// Several selected blocks and one act for all of them, on a surface in Pi Roam, in real browsers: shared-page#acceptance-range-delete,
// -range-undo, -range-kept and -range-menu. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { ctrlJ, EXO, FIELD, SEND } from "./asking-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { KEEP_ALL, keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { PRIORITIES, priorityOn } from "./priority-hands.ts";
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
  const hand = handleOn(surface.browser);
  /** Ann selects from one block to another, and opens the menu of one of them. */
  const selects = async (from: string, to: string, on: string) => {
    await pages[0].hold(from, "shift");
    await pages[0].hold(to, "shift");
    await hand.press(on);
  };
  return {
    surface, bobs, hand, selects, ...undoingOn(surface.browser),
    /** Ann selects from one block to another, and presses Delete in the menu of one of them. */
    deletes: async (from: string, to: string, on: string) => {
      await selects(from, to, on);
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

void it("acceptance-range-menu: the menu says that three are selected; a priority chosen in it is on all three, for another person too, as one act that one Undo takes back", { skip }, async () => {
  const { surface, bobs, hand, selects, undo } = await open(FIVE);
  try {
    const tags = async (said: string) => {
      for (const browser of [surface.browser, bobs])
        for (const [ref, its] of [["bags", ""], ["train", said], ["door", said], ["keys", said], ["go", ""]] as const) await priorityOn(browser).says(ref, its);
    };
    const { revision } = await surface.exo.read();
    await selects("train", "keys", "door");
    assert.equal(await surface.browser.evaluate(`document.querySelector("[role=menu] .dim").textContent`), "3 selected");
    assert.deepEqual(await hand.items(), ["Ask Exo", KEEP_ALL, "Priority…", "Turn into…", "Duplicate", "Move up", "Move down", "Delete"]);
    await hand.choose("Priority…");
    assert.deepEqual(await hand.items(), PRIORITIES);
    await hand.choose("High");
    await tags("High");
    await keepingOn(surface.browser).chosen([]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ priority }) => priority), [null, "high", "high", "high", null]); });
    assert.equal((await surface.exo.read()).revision, revision + 1);
    await undo();
    await tags("");
    await surface.saved((blocks) => { assert.ok([...blocks.values()].every(({ priority }) => priority === null)); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-range-menu: Turn into makes all three to-dos in one act, one Undo makes them lines again; one that is a to-do already keeps its tick", { skip }, async () => {
  const ticked = insert("door", { type: "input", text: true, value: { holds: "check", value: true } }, { "": "Lock the door" });
  const { surface, bobs, hand, selects, undo } = await open([...FIVE.slice(0, 2), ticked, ...FIVE.slice(3)]);
  try {
    /** What each box on a page is; null: the line has none. */
    const boxes = async (wanted: Readonly<Record<string, boolean | null>>) => {
      for (const browser of [surface.browser, bobs])
        await browser.wait(`Object.entries(${JSON.stringify(wanted)}).every(([ref, is]) => { const box = document.querySelector('.b[data-id="' + ref + '"] .ck'); return (box && !box.hidden ? box.checked : null) === is; })`);
    };
    const before = { bags: null, train: null, door: true, keys: null, go: null };
    await boxes(before);
    const { revision } = await surface.exo.read();
    await selects("train", "keys", "train");
    await hand.choose("Turn into…");
    assert.deepEqual(await hand.items(), ["Text", "Big heading", "Heading", "Bullet", "To-do", "Time and plan", "Number or amount", "Callout"]);
    await hand.choose("To-do");
    await boxes({ ...before, train: false, keys: false });
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ type }) => type), ["text", "input", "input", "input", "text"]); });
    assert.equal((await surface.exo.read()).revision, revision + 1);
    await undo();
    await boxes(before);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ type }) => type), ["text", "text", "input", "text", "text"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-range-menu: a duplicate of a heading, a kept line and a card stands right below them in their order, with refs of its own and kept by nobody; one Undo takes it away", { skip }, async () => {
  const heading = insert("day", { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": "Monday" });
  // The last line is in the heading's section and not selected.
  const { surface, both, hand, selects, undo } = await open([heading, line("bags", "Pack bags"), insert("hotel", card, { "": "Hotel" }), line("nights", "Two nights", "hotel"), line("go", "Go")]);
  try {
    assert.ok((await surface.exo.act({ do: "keep", ref: "bags", keep: "words" }, { do: "priority", ref: "bags", priority: "low" })).ok);
    await keepingOn(surface.browser).says("bags", "kept by Exo");
    const before = await surface.exo.read();
    await selects("day", "hotel", "bags");
    await hand.choose("Duplicate");
    await both(["Monday", "Pack bags", "Two nights", "Monday", "Pack bags", "Two nights", "Go"]);
    await surface.saved((blocks) => {
      const all = [...blocks.values()];
      const copy = all.slice(4, 8);
      assert.deepEqual([...all.slice(0, 4), ...all.slice(8)].map(({ ref }) => ref), ["day", "bags", "hotel", "nights", "go"]);
      assert.deepEqual(copy.map(({ words }) => words[""]), ["Monday", "Pack bags", "Hotel", "Two nights"]);
      assert.deepEqual(copy.map(({ parent }) => parent), [null, null, null, copy[2]?.ref]);
      assert.deepEqual(copy.map(({ priority }) => priority), [null, "low", null, null]);
      assert.ok(copy.every(({ keep }) => keep === null));
      assert.equal(blocks.get("bags")?.keep?.what, "words");
      assert.equal(blocks.size, 9);
    });
    assert.equal((await surface.exo.read()).revision, before.revision + 1);
    await undo();
    await both(["Monday", "Pack bags", "Two nights", "Go"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-range-menu: a selection of unlike blocks offers only what all of them allow", { skip }, async () => {
  const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
  const { surface, hand } = await open([
    insert("day", { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": "Monday" }), line("bags", "Pack bags"), insert("hotel", card, { "": "Hotel" }), line("nights", "Two nights", "hotel"),
    insert("both", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", stack, { "": "" }, "both"), line("must", "Must see", "left"), insert("right", stack, { "": "" }, "both"), line("rain", "If it rains", "right"),
  ]);
  try {
    const hers = keepingOn(surface.browser);
    for (const [chosen, offered] of [
      [["day", "bags"], ["Priority…", "Turn into…", "Duplicate"]],
      [["day", "bags", "hotel"], ["Priority…", "Duplicate"]],
      [["bags", "hotel", "both"], ["Duplicate"]],
    ] as const) {
      await surface.browser.evaluate(`${hand.handle(chosen[0])}.focus()`);
      for (let n = 1; n < chosen.length; n++) await hers.shiftArrow("ArrowDown");
      await hers.chosen(chosen);
      await hand.press("bags");
      const items = await hand.items();
      assert.deepEqual(["Comment", "Priority…", "Sort list by priority", "Turn into…", "Duplicate"].filter((name) => items.includes(name)), offered, chosen.join());
      await surface.press("Escape");
      await surface.press("Escape");
      await surface.putCaret("nights");
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("rule: three selected lines stay selected while the focus goes into Exo's field, by mouse, by Ctrl+J and by finger; Escape there, from the words or from Send, closes the field alone, and a press into a line ends the selection", { skip }, async () => {
  const surface = await openSurface(FIVE);
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const [hers, his] = [keepingOn(surface.browser), keepingOn(bob.browser)];
    const annSelects = async () => {
      await hers.hold("train", "shift");
      await hers.hold("keys", "shift");
    };
    for (const [person, page, selects, opens, press] of [
      [surface, hers, annSelects, () => surface.click(EXO), surface.click],
      [surface, hers, async () => {
        await annSelects();
        await handleOn(surface.browser).press("door");
      }, () => ctrlJ(surface.browser), surface.click],
      [bob, his, async () => {
        await handleOn(bob.browser).tap("train", "Select more");
        await his.hold("keys", "tap");
      }, () => bob.tap(EXO), bob.tap],
    ] as const) {
      await selects();
      await page.chosen(["train", "door", "keys"]);
      for (const from of [FIELD, SEND]) {
        await opens();
        await person.wait(`document.activeElement === ${FIELD} && !document.querySelector("[role=menu]")`);
        // With nothing written it sends nothing, and the field stays.
        await press(SEND);
        await page.chosen(["train", "door", "keys"]);
        await person.browser.evaluate(`${from}.focus()`);
        await person.press("Escape");
        await person.wait(`!${FIELD}.checkVisibility()`);
        await page.chosen(["train", "door", "keys"]);
      }
      await press(person.part("go", ".txt"));
      await page.chosen([]);
    }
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
