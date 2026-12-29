// Several selected blocks moved together, in real browsers on a surface in Pi Roam: shared-page#acceptance-range-move, -range-keys and
// -range-heading, and what Exo's turn reads of it. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { changesIn } from "../demo/itinerary.ts";
import { holdBack, letGo, NARROW } from "../demo/surface-page.ts";
import { SurfaceActs } from "../contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { storedTurns } from "./stored.ts";
import { exoOf } from "./support.ts";
import { undoingOn } from "./undoing-hands.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const heading = (ref: string, words: string, level: 2 | 3 = 2) => insert(ref, { type: "text", text: true, value: { as: "heading", level } }, { "": words });
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const FIVE = [line("a", "Pack bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go")];
/** The two lines under the first heading are kept as one. */
const KEPT_IN_SECTION = [heading("h", "Food"), line("p", "Bread"), line("q", "Milk"), { do: "keep", ref: "p", keep: "words", with: ["q"] } as unknown as Insert, heading("g", "The way"), line("r", "Train")];
const FIRST = ["Pack bags", "Book the train", "Lock the door", "Leave the keys", "Go"];
const MOVED = ["Pack bags", "Go", "Book the train", "Lock the door", "Leave the keys"];

const openSurface = await oneServer();
/** Ann and Bob, each on a page of their own. */
async function two(t: TestContext, blocks: readonly Insert[], by: "Exo" | "its document" = "its document") {
  const ann = await openSurface(by === "Exo" ? [] : blocks);
  t.after(() => ann.close());
  if (by === "Exo") {
    // Drawn as Exo draws, so that it knows them; the last line in a round of its own: what a person removes of its latest is told as taken back.
    const exo = await (await ann.page.server.client(exoOf(ann.session), context)).get(SurfaceActs, { session: ann.session }, context);
    const drawn = blocks.map(({ block: { ref, type, value }, words, parent }) => ({ ref, type, value, words, parent }));
    for (const [n, part] of [drawn.slice(0, -1), drawn.slice(-1)].entries()) await exo.insert({ id: `draws ${String(n)}`, round: n + 1, asked: { revision: n, blocks: part } as never }, context);
    await ann.upToDate();
    // Out of the line that a blank surface has to start on.
    await ann.browser.evaluate("document.activeElement.blur()");
  }
  const bob = await ann.another("Bob");
  const [hers, his, hand] = [keepingOn(ann.browser), keepingOn(bob.browser), handleOn(ann.browser)];
  const order = async () => (await ann.exo.read()).blocks.map(({ ref }) => ref).join(" ");
  return {
    ann, bob, hers, his, hand, order, ...undoingOn(ann.browser),
    /** Ann selects from one block to another. */
    selects: async (from: string, to: string) => {
      await hers.hold(from, "shift");
      await hers.hold(to, "shift");
    },
    both: async (lines: readonly string[]) => { for (const one of [hers, his]) await one.shows(lines); },
    saved: (refs: string) => ann.saved((now) => { assert.equal([...now.keys()].join(" "), refs); }),
    /** The changes that each turn of Exo's reads, once there are `count` turns; and no more come soon. */
    told: async (count: number) => {
      const turns = () => storedTurns(ann.page.server.dataDir, ann.session).map(changesIn);
      for (const end = Date.now() + 20_000; turns().length < count && Date.now() < end;) await sleep(50);
      await sleep(3500);
      return turns();
    },
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}

void it("acceptance-range-move: three selected lines dragged by one of them below the fifth stand there in their order, as one act with one Undo and one Redo, and another person sees no state between", { skip }, async (t) => {
  const { ann, bob, hers, hand, selects, both, saved, undo, redo, noErrors } = await two(t, FIVE);
  const { revision } = await ann.exo.read();
  await bob.browser.evaluate(`(() => {
    const lines = () => [...document.querySelectorAll(".sheet .txt")].filter((one) => one.checkVisibility()).map((one) => one.textContent).join("|");
    window.seen = [lines()];
    new MutationObserver(() => { if (window.seen.at(-1) !== lines()) window.seen.push(lines()); }).observe(document.querySelector(".sheet"), { childList: true, subtree: true });
  })()`);
  await selects("b", "d");
  await hand.lift("c", { below: "e" });
  assert.deepEqual(await hand.lifted(), ["b", "c", "d"], "the page shows what goes along");
  await hand.letGo();
  await both(MOVED);
  await hers.chosen(["b", "c", "d"]);
  await saved("a e b c d");
  assert.equal((await ann.exo.read()).revision, revision + 1, "the document counts one for each act");
  assert.deepEqual(await bob.browser.evaluate("window.seen"), [FIRST.join("|"), MOVED.join("|")]);
  await undo();
  await both(FIRST);
  await saved("a b c d e");
  await redo();
  await both(MOVED);
  await saved("a e b c d");
  noErrors();
});

void it("acceptance-range-keys: selected and moved a step at a time with the keyboard alone, by the arrow keys and by the menu; the selection and the focus stay", { skip }, async (t) => {
  const { ann, hers, hand, both, saved, noErrors } = await two(t, [...FIVE, line("f", "Sleep")]);
  const stays = async () => {
    await hers.chosen(["b", "c", "d"]);
    assert.equal(await ann.browser.evaluate(`document.activeElement === ${hand.handle("d")}`), true, "the focus");
  };
  await hand.there("b", true);
  await ann.browser.evaluate(`${hand.handle("b")}.focus()`);
  for (let more = 0; more < 2; more++) await hers.shiftArrow("ArrowDown");
  await stays();
  await hand.arrow("ArrowDown");
  await both([...MOVED, "Sleep"]);
  await stays();
  await hand.arrow("ArrowDown");
  await saved("a e f b c d");
  await stays();
  for (const now of ["a e b c d f", "a b c d e f", "b c d a e f"]) {
    await ann.press("Enter");
    await hand.byKeys(ann.press, "Move up");
    await saved(now);
    await stays();
  }
  await ann.press("Enter");
  assert.deepEqual((await hand.items()).filter((name) => name.startsWith("Move")), ["Move down"], "at the top");
  await hand.byKeys(ann.press, "Move down");
  await both([...FIRST, "Sleep"]);
  noErrors();
});

void it("the keys move what is selected with the mouse too, wherever the cursor is", { skip }, async (t) => {
  const { ann, hand, selects, saved, noErrors } = await two(t, FIVE);
  await selects("b", "c");
  await hand.arrow("ArrowDown");
  await saved("a d b c e");
  await ann.putCaret("e");
  await selects("b", "c");
  await hand.arrow("ArrowUp");
  await saved("a b c d e");
  noErrors();
});

void it("acceptance-range-heading: a line and a heading dragged below another section stand there with the lines under the heading, and Exo is told once", { skip }, async (t) => {
  const { hand, selects, both, saved, told, undo, noErrors } = await two(t, [line("x", "Pack bags"), heading("food", "Food"), line("p", "Bread"), line("q", "Milk"), heading("way", "The way"), line("r", "Train")], "Exo");
  await selects("x", "food");
  await hand.lift("food", { below: "r" });
  assert.deepEqual(await hand.lifted(), ["x", "food", "p", "q"], "the page shows what goes along");
  await hand.letGo();
  await both(["The way", "Train", "Pack bags", "Food", "Bread", "Milk"]);
  await saved("way r x food p q");
  assert.deepEqual(await told(1), [[{ how: "moved, each heading with its section", number: 2, refs: ["x", "food"] }]]);
  await undo();
  await saved("x food p q way r");
  noErrors();
});

void it("blocks that a selected heading takes along are not moved twice: a smaller heading and its line, before a plain line", { skip }, async (t) => {
  const { hand, selects, saved, noErrors } = await two(t, [line("a", "Pack bags"), line("b", "Go"), heading("food", "Food"), heading("sweet", "Sweet", 3), line("p", "Cake"), line("q", "Figs")]);
  await selects("food", "q");
  await hand.drag("sweet", { above: "b" });
  await saved("a food sweet p q b");
  noErrors();
});

void it("by a finger, after Select more", { skip }, async (t) => {
  const { ann, hers, hand, both, noErrors } = await two(t, FIVE);
  await ann.browser.size(NARROW);
  await hand.tap("b", "Select more");
  await hers.hold("d", "tap");
  await hers.chosen(["b", "c", "d"]);
  await hand.dragByFinger("c", { below: "e" });
  await both(MOVED);
  await hers.chosen(["b", "c", "d"]);
  await hand.tap("c");
  assert.ok((await hand.items()).includes("Delete"), "a tap without a drag opens their menu");
  await ann.press("Escape");
  noErrors();
});

void it("a kept group of which one line is selected moves whole", { skip }, async (t) => {
  const { hand, selects, saved, noErrors } = await two(t, [line("a", "Pack bags"), line("g", "Passport"), line("h", "Tickets"), line("i", "Money"), line("z", "Go"), { do: "keep", ref: "g", keep: "words", with: ["h", "i"] } as unknown as Insert]);
  await selects("a", "g");
  await hand.lift("a", { below: "z" });
  assert.deepEqual(await hand.lifted(), ["a", "g", "h", "i"]);
  await hand.letGo();
  await saved("z a g h i");
  await hand.arrow("ArrowUp");
  await saved("a g h i z");
  noErrors();
});

void it("a selected heading and a kept line of its section move with all of the section, and one Undo brings them back", { skip }, async (t) => {
  const { ann, hand, selects, saved, undo, noErrors } = await two(t, KEPT_IN_SECTION);
  const { revision } = await ann.exo.read();
  await selects("h", "p");
  await hand.drag("p", { below: "r" });
  await saved("g r h p q");
  assert.equal((await ann.exo.read()).revision, revision + 1);
  await undo();
  await saved("h p q g r");
  noErrors();
});

void it("several go into a column and out of it, and together into a new one at a line's right edge", { skip }, async (t) => {
  const { ann, hers, his, hand, selects, noErrors } = await two(t, [line("a", "Pack bags"), insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("p", "Train", "left"), insert("right", COLUMN, { "": "" }, "set"), line("q", "Bus", "right"), line("b", "Lock the door"), line("c", "Leave the keys"), line("d", "Go")]);
  const saved = (wanted: string) => ann.saved((now) => { assert.equal([...now.values()].filter(({ type }) => type === "text").map(({ ref, parent }) => (parent === null ? ref : `${parent}/${ref}`)).join(" "), wanted); });
  await selects("b", "c");
  await hand.drag("b", { below: "p" });
  await saved("a left/p left/b left/c right/q d");
  await hand.drag("c", { below: "d" });
  await saved("a left/p right/q d b c");
  await hand.drag("b", { rightOf: "a" });
  for (const one of [hers, his]) await one.shows(["Pack bags", "Lock the door", "Leave the keys", "Train", "Bus", "Go"]);
  await hand.beside("a", "b");
  const { blocks } = await ann.exo.read();
  const parentOf = (ref: string) => blocks.find((block) => block.ref === ref)?.parent;
  assert.ok(parentOf("b") !== null && parentOf("b") === parentOf("c") && parentOf("a") !== parentOf("b"), "both in the one new column");
  noErrors();
});

for (const [what, blocks, [from, to], [one, below], now] of [
  ["one of them", FIVE, ["b", "d"], ["c", "e"], "a b d e c"],
  ["a line that a selected heading takes along", [heading("h", "Food"), line("p", "Bread"), line("q", "Milk"), heading("g", "The way"), line("r", "Train")], ["h", "p"], ["p", "r"], "h q g r p"],
  ["the kept group of a line that a selected heading takes along", KEPT_IN_SECTION, ["h", "p"], ["p", "r"], "h g r p q"],
] as const)
  void it(`a move is refused whole, with the reason, when someone else moved ${what} meanwhile`, { skip }, async (t) => {
    const { ann, bob, hand, selects, saved, noErrors } = await two(t, blocks);
    await selects(from, to);
    await holdBack(ann.browser);
    await hand.drag(from, { below: blocks.at(-1)?.block.ref ?? "" });
    await handleOn(bob.browser).drag(one, { below });
    await saved(now);
    await letGo(ann.browser);
    await ann.shows("was moved by someone else since");
    await ann.upToDate();
    await saved(now);
    noErrors();
  });

for (const [what, act, lines] of [
  ["moved", (hand) => hand.drag("c", { below: "e" }), MOVED],
  ["removed", async (hand) => { await hand.press("c"); await hand.choose("Delete"); }, ["Pack bags", "Go"]],
] as const satisfies readonly (readonly [string, (hand: ReturnType<typeof handleOn>) => Promise<void>, readonly string[]])[])
  void it(`Exo's turn reads of one change: the three selected lines, ${what} together`, { skip }, async (t) => {
    const { hand, selects, both, told, noErrors } = await two(t, FIVE, "Exo");
    await selects("b", "d");
    await act(hand);
    await both(lines);
    assert.deepEqual(await told(1), [[{ how: what, number: 3, refs: ["b", "c", "d"] }]]);
    noErrors();
  });

void it("rule: the menu of selected blocks closes when someone else removes or moves one of them, and when the person may change nothing more", { skip }, async (t) => {
  const { ann, bob, hers, his, hand, selects, noErrors } = await two(t, FIVE);
  const closed = () => ann.wait(`document.querySelector("[role=menu]") === null`);
  await selects("b", "d");
  await hand.press("c");
  assert.ok((await ann.exo.act({ do: "remove", ref: "c" })).ok);
  await closed();
  await hers.chosen(["b", "d"]);
  await hand.press("b");
  await handleOn(bob.browser).drag("b", { below: "d" });
  await closed();
  await hers.chosen(["d", "b"]);
  await his.hold("d", "shift");
  await his.hold("b", "shift");
  await handleOn(bob.browser).press("b");
  await ann.role(bob, "viewer");
  await bob.wait(`document.querySelector("[role=menu]") === null`);
  await his.chosen([]);
  noErrors();
});
