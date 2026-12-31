// Words of several lines selected by a drag of the mouse, in real browsers on a surface in Pi Roam: shared-page#acceptance-drag-scope,
// -drag-copy, -drag-words-move and -drag-types-again. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { EXO, FIELD } from "./asking-hands.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { clientOf, exoOf } from "./support.ts";
import { makeSession, placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";
import { undoingOn } from "./undoing-hands.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const WORDS = ["Pack the bags", "Book the train", "Lock the door", "Leave the keys", "Go home now"];
const REFS = ["a", "b", "c", "d", "e"];
const FIVE = REFS.map((ref, n) => line(ref, WORDS[n] ?? ""));
/** From the middle of the second line to the middle of the fourth. */
const [MID_B, MID_C, MID_D]: readonly [Letter, Letter, Letter] = [["b", 5], ["c", 5], ["d", 5]];
const B_TO_D = "the train\nLock the door\nLeave";
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };

const LINE_B = `document.querySelector('.b[data-id="b"] .txt')`;

const openSurface = await oneServer();
async function open(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks, WIDE);
  t.after(() => ann.close());
  const mouse = dragWordsOn(ann.browser);
  return {
    ann, mouse, hers: keepingOn(ann.browser), hand: handleOn(ann.browser), ...undoingOn(ann.browser),
    saved: (refs: string) => ann.saved((now) => { assert.equal([...now.keys()].join(" "), refs); }),
    /** Waits until these words are selected. */
    selected: async (words: string) => {
      const end = Date.now() + 5_000;
      let now = await mouse.words();
      for (; now !== words && Date.now() < end; now = await mouse.words()) await sleep(20);
      assert.equal(now, words);
    },
    /** A press in the line and a letter: it takes it. */
    types: async (ref: string) => {
      await ann.click(ann.part(ref, ".txt"));
      await ann.typeEach("!");
      await ann.wait(`${ann.part(ref, ".txt")}.textContent.includes("!")`);
      await ann.saved((now) => { assert.ok(now.get(ref)?.words[""]?.includes("!")); });
      assert.equal(await mouse.switched(), false);
    },
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}

void it("acceptance-drag-scope: from mid-B to mid-D and in reverse the exact words are selected, and the margin shows B, C and D", { skip }, async (t) => {
  const { ann, mouse, hers, selected, noErrors } = await open(t, FIVE);
  const before = await ann.exo.read();
  for (const way of [[MID_B, MID_D], [MID_D, MID_B]] as const) {
    await mouse.over(way);
    await selected(B_TO_D);
    await hers.chosen(["b", "c", "d"]);
    await mouse.letGo();
    await selected(B_TO_D);
    await hers.chosen(["b", "c", "d"]);
    // The words have the browser's color; the blocks only a sign in the margin.
    assert.equal(await ann.browser.evaluate(`getComputedStyle(document.querySelector('[data-id="c"]')).backgroundColor`), "rgba(0, 0, 0, 0)");
    assert.equal(await ann.browser.evaluate(`getComputedStyle(document.querySelector('[data-id="c"] > .hd')).opacity`), "1");
    await ann.press("Escape");
    await hers.chosen([]);
    await selected("");
    assert.equal(await mouse.switched(), false);
  }
  assert.deepEqual(await ann.exo.read(), before);
  noErrors();
});

void it("acceptance-drag-scope: turned back to C it is B and C; back in B its words alone and no block, and B is typed in at once", { skip }, async (t) => {
  const { ann, mouse, hers, selected, noErrors } = await open(t, FIVE);
  await mouse.over([MID_B, MID_D, MID_C]);
  await selected("the train\nLock ");
  await hers.chosen(["b", "c"]);
  await mouse.goes("b", 9);
  await selected("the ");
  await hers.chosen([]);
  await mouse.letGo();
  await selected("the ");
  assert.equal(await mouse.switched(), false);
  await ann.typeEach("a ");
  await ann.says("b", "Book a train");
  // To the very letter it began at: the cursor is there.
  await mouse.selects([["c", 5], ["d", 5], ["c", 5]]);
  await ann.typeEach("all ");
  await ann.says("c", "Lock all the door");
  noErrors();
});

void it("block-range-words: a double press and a drag select whole words over lines; to the edge of a line the next is not touched", { skip }, async (t) => {
  const { ann, mouse, hers, selected, noErrors } = await open(t, FIVE);
  // The second press of two stays down and goes on.
  const [at, to] = [await mouse.point("b", 6), await mouse.point("d", 7)];
  const press = (type: string, clickCount: number, { x, y } = at) => ann.browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  for (const [type, clickCount] of [["mousePressed", 1], ["mouseReleased", 1], ["mousePressed", 2]] as const) await press(type, clickCount);
  for (let n = 1; n <= 6; n++) await press("mouseMoved", 0, { x: at.x + ((to.x - at.x) * n) / 6, y: at.y + ((to.y - at.y) * n) / 6 });
  await selected("the train\nLock the door\nLeave the");
  await hers.chosen(["b", "c", "d"]);
  await press("mouseReleased", 2, to);
  await hers.chosen(["b", "c", "d"]);
  await mouse.selects([["b", 5], ["d", 0]]);
  await selected("the train\nLock the door");
  await hers.chosen(["b", "c"]);
  noErrors();
});

void it("acceptance-drag-copy: the end of B, all of C and the start of D are copied, line by line, in reverse too, with bold words, a link and a bullet among them, and pasted in an empty line", { skip }, async (t) => {
  const { ann, mouse, hers, noErrors } = await open(t, [
    line("a", "Pack the bags"), line("b", "Book **the fast** train"),
    insert("c", { type: "text", text: true, value: { as: "bullet" } }, { "": "See [the map](https://example.com/map) first" }),
    line("d", "Leave the keys"), line("e", "Go home now"), line("f", ""),
  ]);
  const copied = "train\nSee [the map](https://example.com/map) first\nLeave";
  for (const way of [[["b", 14], ["d", 5]], [["d", 5], ["b", 14]]] as const) {
    await mouse.selects(way);
    await hers.chosen(["b", "c", "d"]);
    await mouse.copy();
    await ann.click(EXO);
    await ann.wait(`document.activeElement === ${FIELD}`);
    // Asked about them, the blocks stay.
    await hers.chosen(["b", "c", "d"]);
    await mouse.paste();
    await ann.wait(`${FIELD}.value === ${JSON.stringify(copied)}`);
    await ann.browser.evaluate(`${FIELD}.select()`);
    await ann.press("Backspace");
    await ann.press("Escape");
    await ann.click(ann.part("e", ".txt"));
    await hers.chosen([]);
  }
  await mouse.selects([["b", 14], ["d", 5]]);
  await mouse.copy();
  await ann.click(ann.part("f", ".txt"));
  await mouse.paste();
  await ann.saved((now) => { assert.deepEqual([...now.values()].slice(5).map(({ words }) => words[""]), ["train", "See [the map](https://example.com/map) first", "Leave"]); });
  // From inside bold words.
  await mouse.selects([["b", 9], ["c", 3]]);
  await mouse.copy();
  await ann.click(EXO);
  await ann.wait(`document.activeElement === ${FIELD}`);
  await mouse.paste();
  await ann.wait(`${FIELD}.value === ${JSON.stringify("fast** train\nSee")}`);
  noErrors();
});

void it("acceptance-drag-words-move: the handle of one moves the whole three below the fifth, as one act, and then the blocks are what is selected; their menu takes them whole", { skip }, async (t) => {
  const { ann, mouse, hers, hand, selected, saved, undo, noErrors } = await open(t, FIVE);
  const { revision } = await ann.exo.read();
  await mouse.selects([MID_B, MID_D]);
  await hand.lift("c", { below: "e" });
  assert.deepEqual(await hand.lifted(), ["b", "c", "d"]);
  await hand.letGo();
  await saved("a e b c d");
  await hers.chosen(["b", "c", "d"]);
  await selected("");
  assert.equal(await mouse.switched(), false);
  assert.equal((await ann.exo.read()).revision, revision + 1);
  await undo();
  await saved(REFS.join(" "));
  // Undo puts the cursor in the first line it brought back.
  await ann.wait(`document.activeElement === ${ann.part("b", ".txt")}`);
  await mouse.selects([MID_D, MID_B]);
  await hand.press("d");
  assert.equal(await ann.browser.evaluate(`document.querySelector("[role=menu] .dim").textContent`), "3 selected");
  // The menu shut again leaves the words.
  await ann.press("Escape");
  await selected(B_TO_D);
  await hand.press("b");
  await hand.choose("Delete");
  await saved("a e");
  await hers.shows(["Pack the bags", "Go home now"]);
  await undo();
  await saved(REFS.join(" "));
  noErrors();
});

void it("block-range-words: Delete, Backspace, Cut, Enter and a letter change nothing, here and on another person's page; Undo then is as ever", { skip }, async (t) => {
  const { ann, mouse, hers, selected, types, undo, noErrors } = await open(t, FIVE);
  const bob = await ann.another("Bob");
  const before = await ann.exo.read();
  await mouse.selects([MID_B, MID_D]);
  for (const key of ["Delete", "Backspace", "Enter"] as const) await ann.press(key);
  await mouse.cut();
  await ann.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "k", code: "KeyK", windowsVirtualKeyCode: 75, text: "k" });
  await ann.browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "k", code: "KeyK", windowsVirtualKeyCode: 75 });
  await ann.typeEach("x");
  await selected(B_TO_D);
  await hers.chosen(["b", "c", "d"]);
  await hers.shows(WORDS);
  await keepingOn(bob.browser).shows(WORDS);
  assert.deepEqual(await ann.exo.read(), before);
  await types("e");
  await mouse.selects([MID_B, MID_D]);
  await undo();
  await ann.says("e", "Go home now");
  assert.equal(await mouse.switched(), false);
  await ann.typeEach("?");
  await ann.wait(`document.activeElement.textContent.includes("?")`);
  noErrors();
});

void it("block-range-words: a drag of words that are selected within one line is the browser's, and so is one that stays in its line", { skip }, async (t) => {
  const { ann, mouse, hers, selected, noErrors } = await open(t, FIVE);
  await mouse.over([["b", 5], ["b", 9]]);
  assert.equal(await mouse.switched(), false);
  await mouse.letGo();
  await selected("the ");
  assert.equal(await ann.browser.evaluate(`document.activeElement === ${ann.part("b", ".txt")}`), true);
  await hers.chosen([]);
  await mouse.over([["b", 6], ["d", 5]]);
  assert.equal(await mouse.switched(), false);
  await hers.chosen([]);
  await mouse.letGo();
  noErrors();
});

void it("block-range-words: out of one column into another the set of columns is touched, and within one its lines", { skip }, async (t) => {
  const { mouse, hers, noErrors } = await open(t, [line("a", "Pack the bags"), insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("p", "The night train", "left"), line("q", "The last tram", "left"), insert("right", COLUMN, { "": "" }, "set"), line("x", "A small hotel", "right"), line("z", "Go home now")]);
  await mouse.selects([["p", 4], ["q", 4]]);
  await hers.chosen(["p", "q"]);
  await mouse.selects([["q", 4], ["x", 3]]);
  await hers.chosen(["set"]);
  await mouse.selects([["z", 3], ["q", 4]]);
  await hers.chosen(["set", "z"]);
  noErrors();
});

for (const [how, ends] of [
  ["let go outside the window, unheard", async ({ hand }) => { await hand.mouse("mouseMoved", { x: 500, y: 600 }, 0); }],
  ["Escape", async ({ ann, mouse, hers, selected }) => {
    await ann.press("Escape");
    await hers.chosen([]);
    await mouse.goes("c", 3);
    await selected("");
    await hers.chosen([]);
    await mouse.letGo();
  }],
  ["the pointer lost", async ({ ann, mouse }) => {
    await ann.browser.evaluate(`void document.querySelector(".sheet").dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, pointerId: window.pointer }))`);
    await mouse.letGo();
  }],
  ["the tab hidden", async ({ ann, mouse }) => {
    await ann.browser.evaluate(`(() => { let hidden = true; Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden }); document.dispatchEvent(new Event("visibilitychange")); hidden = false; document.dispatchEvent(new Event("visibilitychange")); })()`);
    await mouse.letGo();
  }],
] as readonly (readonly [string, (on: Awaited<ReturnType<typeof open>>) => Promise<void>])[])
  void it(`acceptance-drag-types-again: ${how}, over three lines and back in its own: every line takes letters again`, { skip }, async (t) => {
    const on = await open(t, FIVE);
    const { ann, mouse, types, noErrors } = on;
    await ann.browser.evaluate(`void addEventListener("pointerdown", ({ pointerId }) => { window.pointer = pointerId; }, true)`);
    for (const [way, ref] of [[[MID_B, MID_D], "a"], [[MID_B, MID_D, ["b", 8]], "b"], [[MID_D, MID_B], "d"]] as const) {
      await mouse.over(way);
      assert.equal(await mouse.switched(), true);
      await ends(on);
      await types(ref);
    }
    noErrors();
  });

void it("acceptance-drag-types-again: another person types in the lines it began and ends in: the same words stay selected, and the drag goes on", { skip }, async (t) => {
  const { ann, mouse, hers, selected, types, noErrors } = await open(t, FIVE);
  const bob = await ann.another("Bob");
  await mouse.over([MID_B, MID_D]);
  await bob.putCaret("b", 0);
  await bob.typeEach("Now: ");
  await ann.says("b", "Now: Book the train");
  await selected(B_TO_D);
  await bob.putCaret("d", 5);
  await bob.typeEach(" all");
  await ann.says("d", "Leave all the keys");
  await selected(B_TO_D);
  // Exo gives C a look: it is drawn anew.
  assert.ok((await ann.exo.act({ do: "text", ref: "c", old: "the", new: "**the**" })).ok);
  await ann.wait(`${ann.part("c", ".txt strong.look")}?.checkVisibility()`);
  await selected(B_TO_D);
  await hers.chosen(["b", "c", "d"]);
  await mouse.goes("d", 9);
  await selected(`${B_TO_D} all`);
  await mouse.letGo();
  assert.ok((await ann.exo.act(insert("new", plain, { "": "Buy a ticket" }, null, "c"))).ok);
  await selected("the train\nBuy a ticket\nLock the door\nLeave all");
  await hers.chosen(["b", "new", "c", "d"]);
  await types("d");
  await types("b");
  noErrors();
});

void it("block-range-words: let go, the selection stands while Exo and another person write in other lines; written in its own lines it has the selected words that are left, and none of the new ones", { skip }, async (t) => {
  const { ann, mouse, hers, selected, types, noErrors } = await open(t, FIVE);
  const bob = await ann.another("Bob");
  const exoWrites = async (ref: string, old: string, now: string, line: string) => {
    assert.ok((await ann.exo.act({ do: "text", ref, old, new: now })).ok);
    await ann.says(ref, line);
  };
  const copied = async () => {
    await mouse.copy();
    return ann.browser.evaluate<string>("window.copied");
  };
  // Before the page's own, which lets no other hear of it.
  await ann.browser.evaluate(`void addEventListener("copy", ({ clipboardData }) => { const { setData } = clipboardData; clipboardData.setData = function (type, words) { window.copied = words; setData.call(this, type, words); }; }, true)`);
  for (const way of [[MID_B, MID_D], [MID_D, MID_B]] as const) {
    await mouse.selects(way);
    await exoWrites("e", "home", "back", "Go back now");
    await exoWrites("e", "back", "home", "Go home now");
    await bob.putCaret("a");
    await bob.typeEach("?");
    await ann.says("a", "Pack the bags?");
    await bob.press("Backspace");
    await ann.says("a", "Pack the bags");
    await selected(B_TO_D);
    await exoWrites("c", "door", "gate", "Lock the gate");
    await selected("the train\nLock the gate\nLeave");
    // Over its two ends.
    await exoWrites("b", "Book the", "Take a", "Take a train");
    await selected(" train\nLock the gate\nLeave");
    await exoWrites("d", "Leave the", "Drop all", "Drop all keys");
    await selected(" train\nLock the gate");
    // None of its selected words is left in D: it is not touched.
    assert.equal(await copied(), " train\nLock the gate");
    await hers.chosen(["b", "c"]);
    await exoWrites("d", "Drop all", "Leave the", "Leave the keys");
    await exoWrites("b", "Take a", "Book the", "Book the train");
    await exoWrites("c", "gate", "door", "Lock the door");
    await ann.press("Escape");
    await hers.chosen([]);
  }
  await types("c");
  noErrors();
});

for (const gone of ["b", "d"] as const)
  void it(`acceptance-drag-types-again: another person removes the line it ${gone === "b" ? "began" : "ends"} in: the selection ends, and the lines take letters`, { skip }, async (t) => {
    const { ann, mouse, hers, selected, types, saved, noErrors } = await open(t, FIVE);
    const bob = await ann.another("Bob");
    const his = handleOn(bob.browser);
    await mouse.over([MID_B, MID_D]);
    await his.press(gone);
    await his.choose("Delete");
    await saved(REFS.filter((ref) => ref !== gone).join(" "));
    await hers.shows(WORDS.filter((_, n) => REFS[n] !== gone));
    await selected("");
    await hers.chosen([]);
    await mouse.goes("c", 3);
    await selected("");
    await mouse.letGo();
    await types("c");
    await types("a");
    noErrors();
  });

void it("acceptance-drag-types-again: the surface is put in Trash in the middle of it: nothing that is shown then is switched, and after Restore its lines take letters", { skip }, async () => {
  const server = await startRoam();
  try {
    await setStartApp(server, await owner(server, context));
    const things = await thingsStore(server.host, context);
    const mia = await person(server, { name: "Mia" }, context);
    const other = await RoamWindow.signedIn(server, mia);
    await other.open();
    const { place } = placeAndSession(await other.surface());
    const plan = await makeSession(things, place, "Plan", mia);
    const exo = await clientOf(server, exoOf(plan), plan);
    assert.ok((await exo.act(...FIVE)).ok);
    await other.listing("Home", "Plan");
    const page = await RoamWindow.signedIn(server, mia);
    await page.open(`/at/w/${plan}`);
    await page.inView(plan);
    await page.browser.wait(`${LINE_B}?.contentEditable === "plaintext-only"`);
    const mouse = dragWordsOn(page.browser);
    await mouse.over([MID_B, MID_D]);
    assert.equal(await mouse.switched(), true);
    await other.deleteSurface(plan);
    await page.browser.wait(`document.querySelector("[data-exo-trashed]") !== null`);
    await mouse.goesTo({ x: 500, y: 300 });
    assert.equal(await mouse.switched(), false);
    await mouse.letGo();
    await other.undoDelete("Home", "Plan");
    await page.inView(plan);
    await page.browser.wait(`${LINE_B}?.contentEditable === "plaintext-only"`);
    await page.browser.click('.b[data-id="b"] .txt');
    await page.type("!");
    await page.browser.wait(`${LINE_B}.textContent.includes("!")`);
    assert.equal(await mouse.switched(), false);
  } finally {
    await RoamWindow.closeAll();
    await server.close(context);
  }
});

void it("acceptance-drag-scope: a move of the pointer over 400 lines runs as much of the page's code as over 20", { skip }, async (t) => {
  const work: number[] = [];
  for (const count of [20, 400]) {
    const { ann, hers, hand, mouse, noErrors } = await open(t, Array.from({ length: count }, (_, n) => line(`l${String(n)}`, `Line number ${String(n)}`)));
    const { browser } = ann;
    // On before the page starts: only then does the browser count the turns of a loop too, and not calls alone.
    const counts = () => browser.call("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
    await browser.call("Profiler.enable");
    await counts();
    await browser.reload();
    await ann.upToDate();
    await ann.wait(`${ann.part("l2", ".txt")}?.contentEditable === "plaintext-only"`);
    await mouse.over([["l2", 5], ["l3", 5]]);
    await hers.chosen(["l2", "l3"]);
    await browser.evaluate(`(() => {
      window.asked = 0;
      const count = (of, name) => { const own = Object.getOwnPropertyDescriptor(of, name); Object.defineProperty(of, name, { ...own, ...(own.value ? { value(...given) { window.asked++; return own.value.apply(this, given); } } : { get() { window.asked++; return own.get.call(this); } }) }); };
      for (const [of, ...names] of [[Element.prototype, "getBoundingClientRect", "checkVisibility", "querySelector", "querySelectorAll", "closest", "matches", "children", "classList"], [Document.prototype, "querySelector", "querySelectorAll"], [TreeWalker.prototype, "nextNode", "previousNode", "lastChild"], [DOMTokenList.prototype, "toggle", "add", "remove"]]) for (const name of names) count(of, name);
      window.requestAnimationFrame = () => 0;
    })()`);
    interface Run { readonly result: readonly { readonly url: string; readonly functions: readonly { readonly ranges: readonly { readonly count: number }[] }[] }[] }
    const runs: number[] = [];
    // The least of them has nothing else of the page's in it.
    for (let n = 4; n < 12; n++) {
      const to = await mouse.point(`l${String(n)}`, 5);
      await browser.evaluate("void (window.asked = 0)");
      // The browser counts no call of a function that it made faster meanwhile; beginning anew lets go of all it made so. React's own file is left out.
      await counts();
      await hand.mouse("mouseMoved", to);
      // The browser tells of the selection right after the move.
      await browser.evaluate(`new Promise((done) => setTimeout(done, 50))`);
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
