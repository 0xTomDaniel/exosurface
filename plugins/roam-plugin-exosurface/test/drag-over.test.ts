// Whole blocks selected by a drag of the mouse from empty space, in real browsers on a surface in Pi Roam:
// shared-page#acceptance-drag-blocks, -drag-back, -drag-delete and -drag-move. One server for all; each test has people, browsers and
// a surface of its own.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { EXO, FIELD } from "./asking-hands.ts";
import { dragOverOn, REACH } from "./drag-over-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const heading = (ref: string, words: string) => insert(ref, { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": words });
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const FIVE = [line("a", "Pack bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go")];
const WORDS = ["Pack bags", "Book the train", "Lock the door", "Leave the keys", "Go"];
const LEFT = ["Pack bags", "Go"];

const openSurface = await oneServer();
/** Ann on a surface with these blocks, in a window with room beside the lines. */
async function open(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks, WIDE);
  t.after(() => ann.close());
  return {
    ann, hers: keepingOn(ann.browser), hand: handleOn(ann.browser), mouse: dragOverOn(ann.browser), ...undoingOn(ann.browser),
    order: async () => (await ann.exo.read()).blocks.map(({ ref }) => ref).join(" "),
    saved: (refs: string) => ann.saved((now) => { assert.equal([...now.keys()].join(" "), refs); }),
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}

void it("acceptance-drag-blocks: a drag from beside the second line to beside the fourth, or back up, selects exactly the three, moves nothing and stays; Escape ends it, and the handles select and open their menu as ever", { skip }, async (t) => {
  const { ann, hers, hand, mouse, noErrors } = await open(t, FIVE);
  const before = await ann.exo.read();
  for (const [refs, side] of [[["b", "d"], "left"], [["d", "b"], "left"], [["b", "d"], "right"], [["d", "b"], "right"]] as const) {
    await mouse.over(refs, side);
    await hers.chosen(["b", "c", "d"]);
    // From where it began to the pointer.
    const [reach, top, end] = [await ann.browser.evaluate<Readonly<Record<"top" | "bottom", number>>>(`${REACH}.getBoundingClientRect().toJSON()`), (await mouse.beside("b")).y, (await mouse.beside("d")).y];
    assert.ok(Math.abs(reach.top - top) < 3 && Math.abs(reach.bottom - end) < 3, "the rectangle");
    await mouse.letGo();
    await hers.chosen(["b", "c", "d"]);
    assert.equal(await ann.browser.evaluate(`${REACH} === null && getSelection().isCollapsed`), true, "no rectangle is left, and no words are selected");
    await ann.press("Escape");
    await hers.chosen([]);
  }
  await hers.shows(WORDS);
  assert.deepEqual(await ann.exo.read(), before);
  // Shift takes it on from where it began.
  await mouse.selects(["b", "c"]);
  await hers.hold("e", "shift");
  await hers.chosen(["b", "c", "d", "e"]);
  await hand.press("c");
  assert.ok((await hand.items()).includes("Duplicate"));
  assert.equal(await ann.browser.evaluate(`document.querySelector("[role=menu] .dim").textContent`), "4 selected");
  await ann.press("Escape");
  await ann.press("Escape");
  await hers.chosen([]);
  await hand.press("a");
  assert.ok((await hand.items()).includes("Comment"), "one block's own menu");
  noErrors();
});

void it("acceptance-drag-blocks: from between two blocks, from below the last one and by the page's edge it selects what it reaches; a press that slips a little puts the cursor there", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, [line("a", "Pack bags"), line("b", "Book the train"), heading("h", "The way"), line("d", "Leave the keys"), line("e", "Go")]);
  const { bottom, left } = await mouse.box("b");
  // The room above a heading.
  await mouse.presses({ x: left + 300, y: bottom + 6 });
  await mouse.goes({ x: left + 320, y: bottom + 8 });
  await hers.chosen([]);
  await mouse.goes(await mouse.beside("d"));
  await hers.chosen(["h", "d"]);
  await mouse.goes(await mouse.beside("a"));
  await hers.chosen(["a", "b"]);
  await mouse.letGo();
  const end = await mouse.box("e");
  await mouse.presses({ x: end.left + 200, y: end.bottom + 90 });
  await mouse.goes({ x: end.left + 260, y: end.bottom + 40 });
  await hers.chosen([]);
  await mouse.goes(await mouse.beside("d"));
  await hers.chosen(["d", "e"]);
  // Beyond the page's column, over what is no part of it.
  await mouse.goes({ x: 3, y: (await mouse.beside("h")).y });
  await hers.chosen(["h", "d", "e"]);
  await mouse.letGo();
  await hers.chosen(["h", "d", "e"]);
  // The click of its end began no line there.
  assert.equal(await ann.browser.evaluate(`document.activeElement.matches(".txt")`), false);
  const at = await mouse.beside("b");
  await mouse.presses(at);
  await mouse.goes({ x: at.x + 3, y: at.y + 2 });
  await mouse.letGo();
  await hers.chosen([]);
  assert.match(await ann.caret(), /^b: /);
  noErrors();
});

void it("acceptance-drag-blocks: a press beside a line that is no drag does what it did: one puts the cursor there, a second one selects the word, and one with Shift selects from the cursor on", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, FIVE);
  const at = await mouse.beside("b");
  const press = async (clickCount: number, modifiers = 0) => { for (const type of ["mousePressed", "mouseReleased"]) await ann.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount, modifiers }); };
  const words = () => ann.browser.evaluate<string>("String(getSelection())");
  await press(1);
  assert.equal(await ann.caret(), "b: |Book the train");
  await press(2);
  assert.equal(await words(), "Book");
  await ann.putCaret("b", 8);
  await press(1, 8);
  assert.equal(await words(), "Book the");
  await hers.chosen([]);
  noErrors();
});

void it("acceptance-drag-blocks: a drag that begins on a handle, a button, a link, a field, a comment, a drawing or words selects no blocks by this", { skip }, async (t) => {
  const { ann, hers, hand, mouse, noErrors } = await open(t, [
    line("a", "Pack bags"), line("b", "See [the train](https://example.com/train) now"), line("c", "Lock the door"),
    insert("tick", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Tick" }),
    insert("time", { type: "input", text: true, value: { holds: "time", value: "09:30" } }, { "": "Leave" }),
    insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "default" } }, { "": "Book it" }),
    insert("card", { type: "group", text: true, value: { as: "card" } }, { "": "Hotel" }), line("in", "Two nights", "card"),
    insert("way", { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }),
    line("last", "Go"),
  ]);
  await hand.press("c");
  await hand.choose("Comment");
  await ann.wait(`${FIELD}.checkVisibility()`);
  await ann.type("Which key?");
  await ann.press("Enter");
  await ann.wait(`document.querySelector(".thread .msg")?.checkVisibility()`);
  const last = await mouse.beside("last");
  // Open comments among the lines are no block: over them it selects the blocks it has reached.
  const { y } = await hand.middle(`document.querySelector(".thread")`);
  for (const [from, chosen] of [["a", ["a", "b", "c"]], ["tick", ["tick"]]] as const) {
    await mouse.over([from]);
    await mouse.goes({ x: 5, y });
    await hers.chosen(chosen);
    await mouse.letGo();
    await ann.press("Escape");
    await hers.chosen([]);
    assert.ok(await ann.browser.evaluate(`document.querySelector(".thread").checkVisibility()`));
  }
  for (const [what, from] of [
    ["a comment", `document.querySelector(".thread .msg")`],
    ["what Exo did", `[...document.querySelectorAll(".sheet *")].findLast((one) => /^.?added \\d+ blocks/.test(one.textContent.replace(/^Exo/, "")))`], ["words", ann.part("a", ".txt")], ["a tick", ann.part("tick", ".ck")], ["a time", ann.part("time", ".when")],
    ["a button", `document.querySelector('.b[data-id="go"] .a2ui-button')`], ["a card", `document.querySelector('.b[data-id="card"] .viz')`], ["a drawing", `document.querySelector('.b[data-id="way"] .viz')`],
  ] as const) {
    await ann.wait(`${from} !== null`);
    // The drag before may have scrolled the page.
    await ann.browser.evaluate(`${ann.part("a", ".txt")}.scrollIntoView({ block: "center" })`);
    await mouse.presses(await hand.middle(from));
    await mouse.goes(await mouse.beside("last"));
    // From words it selects those, and with them the blocks they touch (drag-words.test.ts).
    if (what === "words") {
      await mouse.goes(await hand.middle(ann.part("last", ".txt")));
      assert.equal(await ann.browser.evaluate(`${REACH} === null`), true, what);
      await hers.chosen(["a", "b", "c", "tick", "time", "go", "card", "way", "last"]);
    } else assert.equal(await ann.browser.evaluate(`${REACH} === null && document.querySelector(".chosen") === null`), true, what);
    await ann.press("Escape");
    await mouse.letGo();
    // Else the browser drags the words it selected at the next press on them.
    await ann.browser.evaluate("getSelection().removeAllRanges()");
  }
  await ann.browser.evaluate(`${ann.part("a", ".txt")}.scrollIntoView({ block: "center" })`);
  await hand.lift("a", { below: "b" });
  assert.deepEqual(await hand.lifted(), ["a"]);
  assert.equal(await ann.browser.evaluate(`${REACH} === null && document.querySelector(".chosen") === null`), true, "a handle");
  await ann.press("Escape");
  await hand.letGo();
  // Last: the browser drags a link itself, and the page hears no more of the mouse.
  await mouse.presses(await hand.middle(`document.querySelector('.b[data-id="b"] a')`));
  await mouse.goes(last);
  assert.equal(await ann.browser.evaluate(`${REACH} === null && document.querySelector(".chosen") === null`), true, "a link");
  noErrors();
});

void it("acceptance-drag-blocks: a finger's drag from beside a line selects no blocks by this, and the same drag with the mouse does", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, FIVE);
  // Behind the lines: before them a handle is too near for a finger to miss.
  const beside = await mouse.beside("a", "right");
  const from = { ...beside, x: beside.x + 40 };
  for (const [type, touchPoints] of [["touchStart", [from]], ["touchMove", [{ x: from.x, y: from.y + 30 }]], ["touchMove", [{ x: from.x, y: from.y + 60 }]]] as const) await ann.browser.call("Input.dispatchTouchEvent", { type, touchPoints });
  assert.equal(await ann.browser.evaluate(`${REACH} === null && document.querySelector(".chosen") === null`), true, "a finger");
  await ann.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  // The same drag with the mouse does.
  await mouse.selects(["a", "b"]);
  await hers.chosen(["a", "b"]);
  noErrors();
});

void it("acceptance-drag-back: turned back to the third line before letting go it leaves the second and the third, and in reverse the third and the fourth", { skip }, async (t) => {
  const { hers, mouse, order, noErrors } = await open(t, FIVE);
  for (const [refs, all, left] of [[["b", "d", "c"], ["b", "c", "d"], ["b", "c"]], [["d", "b", "c"], ["b", "c", "d"], ["c", "d"]]] as const) {
    await mouse.over(refs.slice(0, 2));
    await hers.chosen(all);
    await mouse.goes(await mouse.beside(refs[2]));
    await hers.chosen(left);
    await mouse.letGo();
    await hers.chosen(left);
  }
  // Past where it began, to the other side.
  await mouse.selects(["c", "e", "a"]);
  await hers.chosen(["a", "b", "c"]);
  assert.equal(await order(), "a b c d e");
  noErrors();
});

for (const key of ["Delete", "Backspace"] as const)
  void it(`acceptance-drag-delete: ${key} takes away the three as one act, with the cursor in one of them before, and one Undo brings them back; the next press of it is the line's above`, { skip }, async (t) => {
    const { ann, hers, mouse, saved, undo, noErrors } = await open(t, FIVE);
    await ann.putCaret("c", 4);
    const { revision } = await ann.exo.read();
    await mouse.selects(["d", "b"]);
    await hers.chosen(["b", "c", "d"]);
    await ann.press(key);
    await hers.shows(LEFT);
    await saved("a e");
    assert.equal((await ann.exo.read()).revision, revision + 1, "the document counts one for each act");
    // The cursor is at the end of the line above: there Backspace takes a letter, and Delete has none.
    await ann.press(key);
    await hers.shows(key === "Delete" ? LEFT : ["Pack bag", "Go"]);
    if (key === "Backspace") {
      await undo();
      await hers.shows(LEFT);
    }
    await undo();
    await hers.shows(WORDS);
    await saved("a b c d e");
    // In a line or in Exo's field it is a letter's.
    await mouse.selects(["b", "d"]);
    await ann.putCaret("e");
    await ann.press("Backspace");
    await ann.says("e", "G");
    await hers.shows([...WORDS.slice(0, 4), "G"]);
    await mouse.selects(["b", "d"]);
    await ann.click(EXO);
    await ann.wait(`document.activeElement === ${FIELD}`);
    await hers.chosen(["b", "c", "d"]);
    await ann.type("Hi!");
    await ann.press(key);
    await ann.wait(`${FIELD}.value === ${JSON.stringify(key === "Delete" ? "Hi!" : "Hi")}`);
    await hers.shows([...WORDS.slice(0, 4), "G"]);
    noErrors();
  });

void it("acceptance-drag-delete: with a kept line among the three nothing goes, and the surface says why", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, FIVE);
  assert.ok((await ann.exo.act({ do: "keep", ref: "c", keep: "words" })).ok);
  await hers.says("c", "kept by Exo");
  const before = await ann.exo.read();
  await mouse.selects(["b", "d"]);
  await ann.press("Delete");
  await ann.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
  await hers.shows(WORDS);
  assert.deepEqual(await ann.exo.read(), before);
  noErrors();
});

void it("acceptance-drag-move: the handle of one of the three moves them all below the fifth, as one act, and they stay selected", { skip }, async (t) => {
  const { ann, hers, hand, mouse, saved, undo, noErrors } = await open(t, FIVE);
  const { revision } = await ann.exo.read();
  await mouse.selects(["b", "d"]);
  await hand.lift("c", { below: "e" });
  assert.deepEqual(await hand.lifted(), ["b", "c", "d"]);
  await hand.letGo();
  await hers.shows(["Pack bags", "Go", "Book the train", "Lock the door", "Leave the keys"]);
  await saved("a e b c d");
  await hers.chosen(["b", "c", "d"]);
  assert.equal((await ann.exo.read()).revision, revision + 1);
  await undo();
  await saved("a b c d e");
  noErrors();
});

void it("acceptance-drag-blocks: a move of the pointer over 400 lines runs as much of the page's code as over 20", { skip }, async (t) => {
  const work: number[] = [];
  for (const count of [20, 400]) {
    const { ann, hers, mouse, noErrors } = await open(t, Array.from({ length: count }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)));
    const { browser } = ann;
    // On before the page starts: only then does the browser count the turns of a loop too, and not calls alone.
    const counts = () => browser.call("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
    await browser.call("Profiler.enable");
    await counts();
    await browser.reload();
    await ann.upToDate();
    await mouse.over(["l2", "l3"]);
    await hers.chosen(["l2", "l3"]);
    // What the browser does for the page is counted by what is asked of it.
    await browser.evaluate(`(() => {
      window.asked = 0;
      const count = (of, name) => { const own = Object.getOwnPropertyDescriptor(of, name); Object.defineProperty(of, name, { ...own, ...(own.value ? { value(...given) { window.asked++; return own.value.apply(this, given); } } : { get() { window.asked++; return own.get.call(this); } }) }); };
      for (const [of, ...names] of [[Element.prototype, "getBoundingClientRect", "checkVisibility", "querySelector", "querySelectorAll", "closest", "children", "classList"], [Document.prototype, "elementsFromPoint", "elementFromPoint", "querySelector", "querySelectorAll"], [DOMTokenList.prototype, "toggle", "add", "remove"]]) for (const name of names) count(of, name);
      // The page's own turns, one a frame, come as often as time goes by.
      window.requestAnimationFrame = () => 0;
    })()`);
    interface Run { readonly result: readonly { readonly url: string; readonly functions: readonly { readonly ranges: readonly { readonly count: number }[] }[] }[] }
    const runs: number[] = [];
    // The same places on the screen, one line further each time; the least of them has nothing else of the page's in it.
    for (let n = 4; n < 12; n++) {
      const to = await mouse.beside(`l${String(n)}`);
      await browser.evaluate("void (window.asked = 0)");
      // The browser counts no call of a function that it made faster meanwhile. Beginning anew lets go of all it made so; within one
      // move it does that only to React, whose share (its own file, apart from the plugins') says nothing of the lines and is left out.
      await counts();
      await handleOn(browser).mouse("mouseMoved", to);
      const { result } = (await browser.call("Profiler.takePreciseCoverage")) as Run;
      const own = result.filter(({ url }) => url.includes("/web/plugins.")).flatMap(({ functions }) => functions.flatMap(({ ranges }) => ranges.map((range) => range.count)));
      assert.ok(own.length > 0, "the page's code is counted");
      runs.push(own.reduce((all, one) => all + one, 0) + (await browser.evaluate<number>("window.asked")));
      await hers.chosen(Array.from({ length: n - 1 }, (_, at) => `l${String(at + 2)}`));
    }
    work.push(Math.min(...runs));
    await browser.call("Profiler.disable");
    await mouse.letGo();
    noErrors();
  }
  t.diagnostic(`one move over 20 lines: ${String(work[0])}, over 400: ${String(work[1])}`);
  assert.ok((work[0] ?? 0) > 5, "it is counted");
  assert.equal(work[1], work[0]);
});
void it("block-range-drag: within a column it selects that column's lines, from one into another the columns as one, and with a line above them that line too", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, [line("a", "Pack bags"), insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("p", "Train", "left"), line("q", "Tram", "left"), line("r", "Bus", "left"), insert("right", COLUMN, { "": "" }, "set"), line("x", "Hotel", "right"), line("z", "Go")]);
  await mouse.over(["p", "q"]);
  await hers.chosen(["p", "q"]);
  const x = await mouse.box("x");
  await mouse.goes({ x: x.left + 40, y: x.bottom - 4 });
  await hers.chosen(["set"]);
  await mouse.goes(await mouse.beside("q"));
  await hers.chosen(["p", "q"]);
  await mouse.goes(await mouse.beside("a"));
  await hers.chosen(["a", "set"]);
  await mouse.letGo();
  // From the room under the shorter column: over its line, out below the set, and into the other column.
  await mouse.presses({ x: x.left + 40, y: x.bottom + 20 });
  await mouse.goes({ x: x.left + 60, y: x.bottom - 6 });
  await hers.chosen(["x"]);
  const z = await mouse.box("z");
  await mouse.goes({ x: x.left + 60, y: z.top + 8 });
  await hers.chosen(["z"]);
  const r = await mouse.box("r");
  await mouse.goes({ x: r.left + 60, y: r.bottom - 6 });
  await hers.chosen(["set"]);
  await mouse.letGo();
  await ann.press("Delete");
  await hers.shows(["Pack bags", "Go"]);
  noErrors();
});

void it("block-range-drag: over a folded heading and in a narrow window, where columns stand below each other, it selects what is seen there", { skip }, async (t) => {
  const { ann, hers, hand, mouse, noErrors } = await open(t, [line("a", "Pack bags"), heading("h", "Food"), line("m", "Bread"), line("n", "Milk"), heading("w", "The way"), insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("p", "Train", "left"), line("q", "Tram", "left"), insert("right", COLUMN, { "": "" }, "set"), line("x", "Hotel", "right")]);
  await ann.click(`document.querySelector('.b[data-id="h"] .fold')`);
  await ann.wait(`document.querySelector('[data-id="m"]').checkVisibility() === false`);
  await mouse.selects(["a", "h"]);
  await hers.chosen(["a", "h"]);
  await mouse.selects(["w", "a"]);
  await hers.chosen(["a", "h", "m", "n", "w"]);
  await ann.browser.size({ width: 390, height: 844, phone: false });
  for (const side of ["left", "right"] as const) {
    await mouse.selects(["q", "p"], side);
    await hers.chosen(["p", "q"]);
    await mouse.selects(["w", "p"], side);
    await hers.chosen(["w", "set"]);
    await mouse.selects(["x", "q"], side);
    await hers.chosen(["set"]);
  }
  await hand.there("p", true);
  noErrors();
});

void it("block-range-drag: while it goes on, lines that someone else adds, removes and moves are selected or not by where they stand then", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, FIVE);
  await mouse.over(["b", "d"]);
  await hers.chosen(["b", "c", "d"]);
  assert.ok((await ann.exo.act(insert("new", plain, { "": "Buy a ticket" }, null, "c"))).ok);
  // The pointer stays where it is, at the line that is there now.
  await hers.chosen(["b", "new", "c"]);
  assert.ok((await ann.exo.act({ do: "remove", ref: "b" })).ok);
  await hers.chosen(["new", "c", "d"]);
  await mouse.goes(await mouse.beside("c"));
  await hers.chosen(["new", "c"]);
  // They stand as a, new, c, d, e: the last one goes between the two, and then the pointer is at it.
  assert.ok((await ann.exo.act({ do: "move", ref: "e", parent: null, before: "c" })).ok);
  await hers.chosen(["new", "e"]);
  await mouse.goes(await mouse.beside("c"));
  await hers.chosen(["new", "e", "c"]);
  // And out of it again: the pointer is where the line below stands now.
  assert.ok((await ann.exo.act({ do: "move", ref: "e", parent: null, before: null })).ok);
  await hers.chosen(["new", "c", "d"]);
  await mouse.goes(await mouse.beside("c"));
  await hers.chosen(["new", "c"]);
  await mouse.letGo();
  await hers.chosen(["new", "c"]);
  noErrors();
});

void it("block-range-drag: the page scrolls at its edge and selects on; Escape before letting go ends all of it", { skip }, async (t) => {
  const { ann, hers, mouse, noErrors } = await open(t, Array.from({ length: 60 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}`)));
  await mouse.over(["l3", "l5"]);
  const { x } = await mouse.beside("l5");
  await mouse.goes({ x, y: WIDE.height - 5 });
  await ann.wait(`document.querySelector('[data-id="l50"]').matches(".chosen")`);
  assert.deepEqual(await ann.browser.evaluate(`["l2", "l3"].map((ref) => document.querySelector('[data-id="' + ref + '"]').matches(".chosen"))`), [false, true]);
  assert.ok(await ann.browser.evaluate<boolean>(`${REACH}.getBoundingClientRect().top < 0`), "the rectangle still begins where it began");
  await ann.press("Escape");
  await hers.chosen([]);
  await mouse.goes({ x, y: 400 });
  await hers.chosen([]);
  await mouse.letGo();
  assert.equal(await ann.browser.evaluate(`document.activeElement.matches(".txt")`), false);
  noErrors();
});

void it("block-range-drag: a button that came up unheard lets go, and a line can be typed in after it", { skip }, async (t) => {
  const { ann, hers, hand, mouse, noErrors } = await open(t, FIVE);
  await mouse.over(["b", "c"]);
  await hand.mouse("mouseMoved", await mouse.beside("e"), 0);
  await hers.chosen(["b", "c"]);
  assert.equal(await ann.browser.evaluate(`${REACH} === null`), true);
  await mouse.letGo();
  await ann.click(ann.part("a", ".txt"));
  await ann.typeEach("!");
  await ann.wait(`document.querySelector('[data-id="a"] .txt').textContent.includes("!")`);
  await hers.chosen([]);
  noErrors();
});
