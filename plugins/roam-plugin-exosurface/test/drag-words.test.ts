// Words of several lines selected by a drag of the mouse, in real browsers on a surface in Pi Roam: shared-page#acceptance-drag-scope,
// -drag-copy, -drag-words-move, -drag-types-again, -drag-words-delete, -drag-words-undo and -drag-words-kept. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { owner, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { EXO, FIELD } from "./asking-hands.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { commenter } from "./comments/screen.ts";
import { drawing, insert, type Insert, plain, rowOf } from "./every-kind.ts";
import { inNextRound, KEEP, keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { clientOf, exoOf, personAt } from "./support.ts";
import { makeSession, placeAndSession, RoamWindow, setStartApp, startRoam } from "./support/roam-window.ts";
import { undoingOn } from "./undoing-hands.ts";
import { hold, offeredBy } from "./writing-live.ts";

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
const WORDS = ["Pack the bags", "Book the train", "Lock the door", "Leave the keys", "Go home now"];
const REFS = ["a", "b", "c", "d", "e"];
const FIVE = REFS.map((ref, n) => line(ref, WORDS[n] ?? ""));
/** From the middle of the second line to the middle of the fourth. */
const [MID_B, MID_C, MID_D]: readonly [Letter, Letter, Letter] = [["b", 5], ["c", 5], ["d", 5]];
const B_TO_D = "the train\nLock the door\nLeave";
const COLUMNS: BlockBody = { type: "group", text: false, value: { as: "columns" } };
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };

/** Makes so much that is not needed that the browser clears its memory: what the page still waits with has to outlast that. */
const CLEARS = `void (() => { for (let n = 0; n < 300; n++) Array.from({ length: 10_000 }, () => ({})); })()`;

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

void it("block-range-words: Enter and a paste change nothing, here and on another person's page; Undo then is as ever", { skip }, async (t) => {
  const { ann, mouse, hers, selected, types, undo, noErrors } = await open(t, FIVE);
  const bob = await ann.another("Bob");
  const before = await ann.exo.read();
  await mouse.selects([MID_B, MID_D]);
  await mouse.copy();
  await ann.press("Enter");
  await mouse.paste();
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

/** B to D taken out: what is left of both in one line. */
const JOINED = ["Pack the bags", "Book  the keys", "Go home now"];
/** The lines a page shows, as `keepingOn` reads them. */
const SEEN = `JSON.stringify([...document.querySelectorAll(".sheet .txt")].filter((one) => one.checkVisibility()).map((one) => one.textContent))`;
/** `open` with Bob beside her: what both show and what is saved, and every state that Bob's page shows. */
async function openTwo(t: TestContext, blocks: readonly Insert[]) {
  const on = await open(t, blocks);
  const bob = await on.ann.another("Bob");
  await bob.browser.evaluate(`(() => { window.states = [${SEEN}]; new MutationObserver(() => { const now = ${SEEN}; if (now !== window.states.at(-1)) window.states.push(now); }).observe(document.querySelector(".sheet"), { childList: true, subtree: true, characterData: true }); })()`);
  // What a cut gives the clipboard, before the page's own listener, which lets no other hear of it.
  await on.ann.browser.evaluate(`void addEventListener("cut", ({ clipboardData }) => { const { setData } = clipboardData; clipboardData.setData = function (type, words) { window.cut = words; setData.call(this, type, words); }; }, true)`);
  return {
    ...on, bob,
    both: async (lines: readonly string[]) => {
      const named = (where: string) => (cause: unknown) => { throw new Error(`${where}: not these lines`, { cause }); };
      for (const [name, { browser }] of [["Ann", on.ann], ["Bob", bob]] as const) await keepingOn(browser).shows(lines).catch(named(`${name}'s page`));
      await on.ann.saved((now) => { assert.deepEqual([...now.values()].flatMap(({ words }) => Object.values(words)), lines); }).catch(named("saved"));
    },
    states: () => bob.browser.evaluate<readonly string[]>("window.states"),
    cutWords: () => on.ann.browser.evaluate<string | null>("window.cut ?? null"),
  };
}
/**
 * `window.opensEmpty` from when the page has taken in a text with no letters, that of the line `made`: then it goes over that line alone
 * (text-opens.test.ts), and over all of them for anything else that comes meanwhile.
 */
const opensEmpty = (made: string) => `(() => {
  const data = Object.getOwnPropertyDescriptor(MessageEvent.prototype, "data"), hidden = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "hidden");
  let came = false, over;
  Object.defineProperty(MessageEvent.prototype, "data", { ...data, get() {
    const got = data.get.call(this);
    came ||= got instanceof ArrayBuffer && new TextDecoder().decode(got).includes('"text":""');
    return got;
  } });
  // The page asks of each line it goes over whether it is hidden; what it does in one go ends before the next microtask.
  Object.defineProperty(HTMLElement.prototype, "hidden", { ...hidden, get() {
    const ref = came && this.matches(".txt") ? this.closest(".b")?.dataset.id : undefined;
    if (ref !== undefined && over === undefined) {
      over = new Set();
      queueMicrotask(() => {
        window.opensEmpty ||= over.size === 1 && over.has(${JSON.stringify(made)});
        over = undefined;
      });
    }
    if (ref !== undefined) over.add(ref);
    return hidden.get.call(this);
  } });
})()`;
type Two = Awaited<ReturnType<typeof openTwo>>;
const WAYS_OUT: readonly (readonly [string, (on: Two) => Promise<void>])[] = [
  ["Delete", ({ ann }) => ann.press("Delete")],
  ["Backspace", ({ ann }) => ann.press("Backspace")],
  ["Cut", ({ mouse }) => mouse.cut()],
];

void it("acceptance-drag-words-delete: by Delete, Backspace and Cut, forward and in reverse, the start of B and the end of D are one line, C is gone, A and E stay; one act, one undo, and another person sees nothing between", { skip }, async (t) => {
  const on = await openTwo(t, FIVE);
  const { ann, mouse, hers, both, saved, undo, noErrors } = on;
  for (const [name, takesOut] of WAYS_OUT) for (const way of [[MID_B, MID_D], [MID_D, MID_B]] as const) {
    await mouse.selects(way);
    const { revision } = await ann.exo.read();
    await takesOut(on);
    await both(JOINED);
    await saved("a b e");
    assert.equal((await ann.exo.read()).revision, revision + 1, name);
    assert.equal(await ann.caret(), "b: Book | the keys");
    await hers.chosen([]);
    assert.equal(await mouse.switched(), false);
    await undo();
    await both(WORDS);
    await saved(REFS.join(" "));
  }
  assert.equal(await on.cutWords(), B_TO_D);
  assert.deepEqual([...new Set(await on.states())].sort(), [JSON.stringify(WORDS), JSON.stringify(JOINED)].sort());
  noErrors();
});

void it("acceptance-drag-words-delete: a comment on D stands at the joined line, as after Backspace at the start of D, and at D again after the undo", { skip }, async (t) => {
  const { ann, mouse, both, undo, noErrors } = await openTwo(t, FIVE);
  const cat = await personAt(ann.page.server, "Cat");
  await (await commenter(ann.page.server, ann.session, cat)).add("keys", "d", "Under the mat?");
  const commentsOf = (ref: string) => `[...document.querySelectorAll('.b[data-id="${ref}"] .tail button')].some((one) => /\\d/.test(one.textContent))`;
  await ann.wait(commentsOf("d"));
  await mouse.selects([MID_B, MID_D]);
  await ann.press("Delete");
  await both(JOINED);
  await ann.wait(commentsOf("b"));
  await undo();
  await both(WORDS);
  await ann.wait(`${commentsOf("d")} && !${commentsOf("b")}`);
  noErrors();
});

const todo = (ref: string, words: string, value: boolean) => insert(ref, { type: "input", text: true, value: { holds: "check", value } }, { "": words });
const [B, C, E] = [line("b", "Book the train"), line("c", "Lock the door"), line("e", "Go home now")];
const [BULLET, HEADING]: readonly BlockBody[] = [{ type: "text", text: true, value: { as: "bullet" } }, { type: "text", text: true, value: { as: "heading", level: 2 } }];
const TABLE = drawing("t", "table", [{ id: "who", holds: "words" }], "Costs");
const STEPS = drawing("t", "timeline", [], "The day");
/** The last line, what is dragged over, and the words then saved of each block that has any, by its ref. */
const ENDS: readonly (readonly [string, readonly Insert[], Letter, Letter, Readonly<Record<string, string>>])[] = [
  ["a bullet", [B, C, insert("d", BULLET ?? plain, { "": "Leave the keys" }), E], MID_B, MID_D, { b: "Book  the keys", e: "Go home now" }],
  ["a heading", [B, C, insert("d", HEADING ?? plain, { "": "Leave the keys" }), E], MID_B, MID_D, { b: "Book  the keys", e: "Go home now" }],
  ["a to-do without its tick", [B, C, todo("d", "Leave the keys", false), E], MID_B, MID_D, { b: "Book  the keys", e: "Go home now" }],
  ["a line selected to its end", [B, C, line("d", "Leave the keys"), E], MID_B, ["d", 14], { b: "Book ", e: "Go home now" }],
  ["a ticked to-do", [B, C, todo("d", "Leave the keys", true), E], MID_B, MID_D, { b: "Book ", d: " the keys", e: "Go home now" }],
  ["a time", [B, C, insert("d", { type: "input", text: true, value: { holds: "time", value: "14:00" } }, { "": "Leave the keys" }), E], MID_B, MID_D, { b: "Book ", d: " the keys", e: "Go home now" }],
  ["an amount", [B, C, insert("d", { type: "input", text: true, value: { holds: "number", value: 12, unit: "$" } }, { "": "Leave the keys" }), E], MID_B, MID_D, { b: "Book ", d: " the keys", e: "Go home now" }],
  ["a table's row", [B, C, TABLE, rowOf("t", "r1", "The flights", {}, { "cell:who": "Ann" }), rowOf("t", "r2", "Leave the keys", {}, { "cell:who": "Bob" }), E], MID_B, ["r2", 5], { b: "Book ", r2: " the keys", e: "Go home now" }],
  ["a step", [B, C, STEPS, rowOf("t", "s1", "Pack the bags", {}), rowOf("t", "s2", "Leave the keys", {}), E], MID_B, ["s2", 5], { b: "Book ", s2: " the keys", e: "Go home now" }],
  ["a line in another column", [insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "" }, "set"), line("b", "Book the train", "left"), line("c", "Lock the door", "left"), insert("right", COLUMN, { "": "" }, "set"), line("d", "Leave the keys", "right"), E], MID_B, MID_D, { b: "Book ", d: " the keys", e: "Go home now" }],
];
for (const [last, blocks, from, to, left] of ENDS)
  void it(`acceptance-drag-words-delete: with ${last} at the end the words and what stands whole between go, as one act and one undo`, { skip }, async (t) => {
    const { ann, mouse, states, undo, noErrors } = await openTwo(t, blocks);
    const wordsNow = async () => { const { blocks: now } = await ann.exo.read(); return Object.fromEntries(now.flatMap(({ ref, words }) => (words[""] && !["t"].includes(ref) ? [[ref, words[""]]] : []))); };
    const before = await ann.exo.read();
    const first = await wordsNow();
    await mouse.selects([from, to]);
    await ann.press("Delete");
    await ann.saved((now) => { for (const [ref, words] of Object.entries(left)) assert.equal(now.get(ref)?.words[""], words); assert.ok(!now.has("c")); });
    assert.deepEqual(await wordsNow(), left);
    assert.equal((await ann.exo.read()).revision, before.revision + 1);
    for (const [ref, words] of Object.entries(left)) await ann.says(ref, words);
    assert.equal(await ann.caret(), "b: Book |" + (left["b"] ?? "").slice(5));
    const value = (all: typeof before) => all.blocks.find(({ ref }) => ref === "d")?.value;
    if ("d" in left) assert.deepEqual(value(await ann.exo.read()), value(before), "its value stays");
    await undo();
    await ann.saved((now) => { for (const [ref, words] of Object.entries(first)) assert.equal(now.get(ref)?.words[""], words); });
    assert.deepEqual((await ann.exo.read()).blocks.map(({ ref }) => ref), before.blocks.map(({ ref }) => ref));
    await ann.wait(`${ann.part("c", ".txt")}?.textContent === "Lock the door"`);
    // Before, after, and before again.
    assert.ok((await states()).length <= 3, JSON.stringify(await states()));
    noErrors();
  });

void it("acceptance-drag-words-undo: a letter stands where the words were and more follow it; one undo brings all five lines back, one redo takes them out again, with the letters", { skip }, async (t) => {
  const { ann, mouse, both, saved, undo, redo, noErrors } = await openTwo(t, FIVE);
  for (const way of [[MID_B, MID_D], [MID_D, MID_B]] as const) {
    const typed = ["Pack the bags", "Book a car, the keys", "Go home now"];
    await mouse.selects(way);
    for (const letter of "a car,") await mouse.letter(letter);
    assert.equal(await ann.caret(), "b: Book a car,| the keys");
    await both(typed);
    await undo();
    await both(WORDS);
    await saved(REFS.join(" "));
    await redo();
    await both(typed);
    await saved("a b e");
    await undo();
    await both(WORDS);
  }
  // At once, before anything is saved.
  await mouse.selects([MID_B, MID_D]);
  await mouse.letter(" ");
  await mouse.letter("x");
  await undo();
  await both(WORDS);
  noErrors();
});

void it("acceptance-drag-words-undo: a word composed by an input method, whose first key the page is told of, stands where the words were; one undo takes back all of it", { skip }, async (t) => {
  const { ann, mouse, both, undo, noErrors } = await openTwo(t, FIVE);
  await mouse.selects([MID_B, MID_D]);
  await ann.browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyK", windowsVirtualKeyCode: 229 });
  for (const text of ["k", "kan"]) await ann.browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await ann.type("缶");
  await both(["Pack the bags", "Book 缶 the keys", "Go home now"]);
  await undo();
  await both(WORDS);
  noErrors();
});

for (const kept of ["b", "c", "d"] as const)
  void it(`acceptance-drag-words-kept: with ${kept.toUpperCase()} kept nothing changes by Delete, Backspace, Cut or a letter, and the surface says why`, { skip }, async (t) => {
    const on = await openTwo(t, FIVE);
    const { ann, mouse, hers, hand, both, noErrors } = on;
    await hand.press(kept);
    await hand.choose(KEEP);
    await hers.says(kept, "kept");
    const before = await ann.exo.read();
    const says = `[...document.querySelectorAll(".exo-editor *")].some((one) => one.childElementCount === 0 && one.textContent.includes("Kept blocks can't be removed."))`;
    for (const [, takesOut] of [...WAYS_OUT, ["a letter", ({ mouse: keys }: Two) => keys.letter("x")] as const]) {
      await mouse.selects([MID_B, MID_D]);
      await takesOut(on);
      await ann.wait(says);
      await both(WORDS);
      await ann.press("Escape");
    }
    assert.deepEqual(await ann.exo.read(), before);
    assert.equal(await on.cutWords(), null);
    assert.equal((await on.states()).length, 1);
    noErrors();
  });

void it("block-range-join: what another person typed beside the words stays; typed among them meanwhile, nothing goes and the surface says why", { skip }, async (t) => {
  const { ann, bob, mouse, both, undo } = await openTwo(t, FIVE);
  await bob.putCaret("b", 0);
  await mouse.selects([MID_B, MID_D]);
  await bob.typeEach("Now: ");
  await ann.says("b", "Now: Book the train");
  await ann.press("Delete");
  await both(["Pack the bags", "Now: Book  the keys", "Go home now"]);
  await undo();
  await both(["Pack the bags", "Now: Book the train", "Lock the door", "Leave the keys", "Go home now"]);
  await mouse.selects([["b", 10], MID_D]);
  const { release } = await hold(ann);
  await ann.press("Delete");
  await bob.putCaret("b");
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("b")?.words[""], "Now: Book the trains"); });
  await release();
  await both(["Pack the bags", "Now: Book the trains", "Lock the door", "Leave the keys", "Go home now"]);
  await ann.shows("Nothing was changed.");
});

void it("block-range-join: from a line whose letters are not saved yet to a later one: the words go, and one undo brings them back", { skip }, async (t) => {
  const { ann, mouse, both, undo, redo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[made, 4], MID_D]);
  await ann.press("Delete");
  const after = ["Pack the bags", "Book the train", "Buy  the keys", "Go home now"];
  await keepingOn(ann.browser).shows(after);
  await release();
  await both(after);
  await undo();
  const all = ["Pack the bags", "Book the train", "Buy bread", "Lock the door", "Leave the keys", "Go home now"];
  await both(all);
  await redo();
  await both(after);
  await undo();
  await both(all);
  // The unsaved letters in the last line, and typed over at once.
  await ann.putCaret("d");
  const again = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy milk");
  const last = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([MID_B, [last, 4]]);
  await mouse.letter("x");
  await again.release();
  await both(["Pack the bags", "Book xmilk", "Go home now"]);
  await undo();
  await both([...all.slice(0, 5), "Buy milk", "Go home now"]);
  // And in a line between.
  await ann.putCaret("b");
  const between = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy salt");
  await mouse.selects([MID_B, MID_D]);
  await ann.press("Delete");
  await between.release();
  await both(["Pack the bags", "Book  the keys", "Buy milk", "Go home now"]);
  await undo();
  await both(["Pack the bags", "Book the train", "Buy salt", "Buy bread", "Lock the door", "Leave the keys", "Buy milk", "Go home now"]);
  noErrors();
});

for (const [where, after, from, to, bobs, letter] of [
  ["first", "b", null, MID_D, "d", undefined], ["last", "d", MID_B, null, "b", "x"], ["between", "b", MID_B, MID_D, "d", undefined],
] as const) void it(`block-range-join: another person types in an end meanwhile and the act is refused: every line stays, also the ${where} with letters not saved yet, and Undo and Redo do what they did before`, { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("e");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("e")?.words[""], "Go home now!"); });
  await ann.putCaret(after);
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made: Letter = [await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`), 4];
  // Something to redo.
  await undo();
  await redo();
  await undo();
  await ann.wait(`!document.querySelector(".sheet").textContent.includes("Buy")`);
  await redo();
  await ann.wait(`document.querySelector(".sheet").textContent.includes("Buy bread")`);
  await mouse.selects([from ?? made, to ?? made]);
  if (letter) await mouse.letter(letter);
  else await ann.press("Delete");
  await bob.putCaret(bobs, bobs === "d" ? 3 : 7);
  await bob.typeEach("s");
  const all = WORDS.map((words, n) => (n === 4 ? `${words}!` : REFS[n] !== bobs ? words : bobs === "d" ? "Leasve the keys" : "Book thse train"));
  await ann.saved((now) => { assert.equal(now.get(bobs)?.words[""], all[REFS.indexOf(bobs)]); });
  await release();
  const withMade = (words: string) => all.toSpliced(REFS.indexOf(after) + 1, 0, words);
  await both(withMade("Buy bread"));
  await ann.shows("Nothing was changed.");
  assert.deepEqual(await offeredBy(ann), letter ? [letter] : []);
  await undo();
  await both(withMade(""));
  await redo();
  await both(withMade("Buy bread"));
  noErrors();
});

void it("block-range-join: a second act on what the refused one left, and an Undo pressed before the answer: every line comes back once, with its letters", { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[made, 4], MID_D]);
  await ann.press("Delete");
  await mouse.selects([[made, 2], ["e", 3]]);
  await ann.press("Delete");
  await keepingOn(ann.browser).shows(["Pack the bags", "Book the train", "Buhome now"]);
  await bob.putCaret("d", 3);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
  await release();
  const all = ["Pack the bags", "Book the train", "Buy bread", "Lock the door", "Leasve the keys", "Go home now"];
  await both(all);
  assert.deepEqual(await offeredBy(ann), []);
  await ann.putCaret("a");
  const again = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy milk");
  const milk = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[milk, 4], MID_D]);
  await ann.press("Delete");
  await undo();
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leassve the keys"); });
  await again.release();
  const now = all.toSpliced(1, 0, "Buy milk").with(5, "Leassve the keys");
  await both(now);
  await undo();
  await both(now.with(1, ""));
  noErrors();
});

for (const [who, acts] of [["Exo", 1], ["another person", 2]] as const) void it(`block-range-join: ${who} changes an end meanwhile and the refusal of ${acts === 1 ? "the act" : "two acts"} comes when the text of the new line is open: the line shows its letters, and what is typed there next is saved behind them`, { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[made, 4], MID_D]);
  await ann.press("Delete");
  if (acts === 2) {
    await mouse.selects([[made, 2], ["e", 3]]);
    await ann.press("Delete");
  }
  if (who === "Exo") await inNextRound(ann, { do: "text", ref: "d", old: "Leave", new: "Leasve" });
  else {
    await bob.putCaret("d", 3);
    await bob.typeEach("s");
  }
  await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
  // The line is made and its text comes, the only one with no letters; the acts on it wait.
  await ann.browser.evaluate(opensEmpty(made));
  await release(`"do":"join"`);
  await ann.wait("window.opensEmpty");
  await release();
  const withMade = (words: string) => ["Pack the bags", "Book the train", words, "Lock the door", "Leasve the keys", "Go home now"];
  await both(withMade("Buy bread"));
  assert.deepEqual(await offeredBy(ann), []);
  await ann.putCaret(made);
  await ann.typeEach("!");
  await both(withMade("Buy bread!"));
  await undo();
  await both(withMade("Buy bread"));
  await undo();
  await both(withMade(""));
  await redo();
  await both(withMade("Buy bread"));
  await redo();
  await both(withMade("Buy bread!"));
  if (acts === 2) {
    // The page is closed, and the surface opened again there and on another device.
    const address = await ann.browser.evaluate<string>("location.href");
    await ann.browser.open("about:blank");
    await keepingOn((await ann.openedAnew()).browser).shows(withMade("Buy bread!"));
    await ann.browser.open(address);
    await both(withMade("Buy bread!"));
  }
  noErrors();
});

/** Each selection from a letter of the new line on, or of the line named, and what is typed after it is taken out. */
type Goes = readonly [from: number | Letter, to: Letter, typed: string];
const ON_TOP: readonly (readonly [name: string, isOpen: boolean, bobs: "d" | "e", goes: readonly Goes[], decided: readonly string[] | undefined, offered: readonly string[]])[] = [
  ["two, the second over what was typed after the first", false, "d", [[4, MID_D, "ZZ"], [2, ["e", 3], "YY"]], undefined, ["YY", "ZZ"]],
  ["two, the second over what was typed after the first, and the text of the line is open before", true, "d", [[4, MID_D, "ZZ"], [2, ["e", 3], "YY"]], undefined, ["YY", "ZZ"]],
  ["two, the second behind what was typed after the first", false, "d", [[4, MID_D, "ZZ"], [6, ["e", 3], "YY"]], undefined, ["YY", "ZZ"]],
  ["two, the second behind what was typed after the first, and the text of the line is open before", true, "d", [[4, MID_D, "ZZ"], [6, ["e", 3], "YY"]], undefined, ["YY", "ZZ"]],
  ["three", false, "d", [[4, MID_D, "ZZ"], [6, ["e", 3], "YY"], [8, ["f", 5], "XX"]], undefined, ["XX", "YY", "ZZ"]],
  ["the first of two, the second is in other lines", false, "d", [[4, MID_D, "ZZ"], [["e", 3], ["f", 5], "YY"]], ["Pack the bags", "Book the train", "Buy bread", "Lock the door", "Leasve the keys", "Go YYthe cat"], ["ZZ"]],
  ["the first of two, the second takes the line away", false, "d", [[4, MID_D, "ZZ"], [["a", 5], ["e", 3], "YY"]], ["Pack YYhome now", "Lock the door", "Leasve the keys", "Feed the cat"], ["Buy bread", "ZZ"]],
  ["the second of two", false, "e", [[4, MID_D, "ZZ"], [6, ["e", 3], "YY"]], ["Pack the bags", "Book the train", "Buy ZZ the keys", "Gos home now", "Feed the cat"], ["YY"]],
];
for (const [name, isOpen, bobs, goes, decided, offered] of ON_TOP) void it(`block-range-join: of acts on top of each other are refused: ${name}: each letter typed after one is in its line or offered, once, and Undo and Redo do what they did before`, { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, [...FIVE, line("f", "Feed the cat")]);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  for (const [from, to, typed] of goes) {
    await mouse.selects([typeof from === "number" ? [made, from] : from, to]);
    await ann.press("Delete");
    await ann.typeEach(typed);
  }
  await bob.putCaret(bobs, bobs === "d" ? 3 : 2);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get(bobs)?.words[""], bobs === "d" ? "Leasve the keys" : "Gos home now"); });
  if (isOpen) {
    await ann.browser.evaluate(opensEmpty(made));
    await release(`"do":"join"`);
    await ann.wait("window.opensEmpty");
  }
  await release();
  const withMade = (words: string) => ["Pack the bags", "Book the train", words, "Lock the door", bobs === "d" ? "Leasve the keys" : "Leave the keys", bobs === "e" ? "Gos home now" : "Go home now", "Feed the cat"];
  const isOffered = async () => { assert.deepEqual((await offeredBy(ann)).toSorted(), offered); };
  await both(decided ?? withMade("Buy bread"));
  await isOffered();
  if (decided?.[0] !== undefined && decided[0] !== "Pack the bags") {
    noErrors();
    return;
  }
  if (decided && bobs === "d") await undo(); // What was typed after the act that was taken.
  if (decided) {
    await undo();
    await both(withMade("Buy bread"));
  }
  // Another person's words in the line stay.
  await bob.putCaret(made);
  await bob.typeEach("!");
  await both(withMade("Buy bread!"));
  await undo();
  await both(withMade("!"));
  await redo();
  await both(withMade("Buy bread!"));
  if (decided) {
    await redo();
    if (bobs === "d") await redo();
    await both(bobs === "d" ? decided.with(2, "Buy bread!") : withMade("Buy bread!"));
  } else {
    // Nothing of the acts is left to do again.
    await redo();
    await both(withMade("Buy bread!"));
  }
  await isOffered();
  noErrors();
});

void it("block-range-join: two acts on top of each other are refused: a Redo from before both is still there", { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("b");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("b")?.words[""], "Book the train!"); });
  await undo();
  await both(WORDS);
  const { release } = await hold(ann);
  for (const way of [[MID_B, MID_D], [["b", 3], ["e", 3]]] as const) {
    await mouse.selects(way);
    await ann.press("Delete");
  }
  await bob.putCaret("d", 3);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
  await release();
  await both(WORDS.with(3, "Leasve the keys"));
  await redo();
  await both(WORDS.with(3, "Leasve the keys").with(1, "Book the train!"));
  await undo();
  await both(WORDS.with(3, "Leasve the keys"));
  noErrors();
});

for (const letter of [undefined, "x"]) void it(`block-range-join: refused after the act before it is refused too: Undo still takes out what was typed in these lines before both${letter ? ", and a letter typed since and undone does not come back by Redo" : ""}`, { skip }, async (t) => {
  const { ann, bob, mouse, hand, both, undo, redo, noErrors } = await openTwo(t, FIVE);
  await ann.putCaret("b");
  await ann.typeEach("!");
  await ann.saved((now) => { assert.equal(now.get("b")?.words[""], "Book the train!"); });
  const { release } = await hold(ann);
  await hand.press("a");
  await hand.choose("Delete");
  await keepingOn(ann.browser).shows(["Book the train!", ...WORDS.slice(2)]);
  await mouse.selects([MID_B, MID_D]);
  await ann.press("Delete");
  const joined = JOINED.slice(1);
  await keepingOn(ann.browser).shows(joined);
  if (letter) {
    await ann.typeEach(letter);
    await keepingOn(ann.browser).shows(["Book x the keys", "Go home now"]);
    await undo();
    await keepingOn(ann.browser).shows(joined);
  }
  for (const ref of ["a", "d"]) {
    await bob.putCaret(ref, 3);
    await bob.typeEach("s");
  }
  await ann.saved((now) => { assert.deepEqual(["a", "d"].map((ref) => now.get(ref)?.words[""]), ["Pacsk the bags", "Leasve the keys"]); });
  await release();
  const all = (words: string) => ["Pacsk the bags", words, "Lock the door", "Leasve the keys", "Go home now"];
  await both(all("Book the train!"));
  if (letter) await redo();
  await undo();
  await both(all("Book the train"));
  await redo();
  await both(all("Book the train!"));
  noErrors();
});

void it("block-range-join: refused where the ends stay two lines, the first with letters not saved yet: it has them again and what was typed since, and a Redo from before the key is still there", { skip }, async (t) => {
  const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, FIVE.map((one) => (one.block.ref === "d" ? insert("d", { type: "input", text: true, value: { holds: "check", value: true } }, { "": "Leave the keys" }) : one)));
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[made, 4], MID_D]);
  await ann.press("Delete");
  await ann.typeEach("x");
  await bob.putCaret("c", 4);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("c")?.words[""], "Locks the door"); });
  await release();
  const withMade = (words: string) => ["Pack the bags", "Book the train", words, "Locks the door", "Leave the keys", "Go home now"];
  await both(withMade("Buy breadx"));
  assert.deepEqual(await offeredBy(ann), []);
  await undo();
  await both(withMade("Buy bread"));
  await undo();
  await both(withMade(""));
  // A key that is refused leaves the Redo.
  await mouse.selects([MID_B, MID_D]);
  const again = await hold(ann);
  await ann.press("Delete");
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("c")?.words[""], "Lockss the door"); });
  await again.release();
  const now = withMade("").with(3, "Lockss the door");
  await both(now);
  await ann.shows("Nothing was changed.");
  await redo();
  await both(now.with(2, "Buy bread"));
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
    await ann.browser.evaluate(CLEARS);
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
    const { ann, mouse, selected, types, noErrors } = on;
    await ann.browser.evaluate(`void addEventListener("pointerdown", ({ pointerId }) => { window.pointer = pointerId; }, true)`);
    for (const [way, ref] of [[[MID_B, MID_D], "a"], [[MID_B, MID_D, ["b", 8]], "b"], [[MID_D, MID_B], "d"]] as const) {
      await mouse.over(way);
      assert.equal(await mouse.switched(), true);
      await ann.browser.evaluate(CLEARS);
      await ends(on);
      await types(ref);
    }
    // And a drag within a line is that line's.
    await mouse.over([["c", 5], ["c", 9]]);
    await selected("the ");
    assert.equal(await mouse.switched(), false);
    await mouse.letGo();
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

const TITLED = [
  line("a", "Pack the bags"), insert("set", COLUMNS, {}), insert("left", COLUMN, { "": "Morning" }, "set"), line("p", "Water the plants", "left"), line("q", "Feed the cat", "left"),
  insert("right", COLUMN, { "": "Evening" }, "set"), line("r", "Take the lamp", "right"), line("z", "Go home"),
];
for (const [where, way, left] of [
  ["from a line above over a column's title into the column", [["a", 5], ["p", 6]], { a: "Pack ", left: "", p: "the plants" }],
  ["the same in reverse", [["p", 6], ["a", 5]], { a: "Pack ", left: "", p: "the plants" }],
  ["from a line above into a column's title", [["a", 5], ["left", 3]], { a: "Pack ", left: "ning" }],
  ["from a column's title into the column", [["left", 3], ["q", 5]], { left: "Mor", p: undefined, q: "the cat" }],
  ["over the title of the next column", [["q", 5], ["r", 5]], { q: "Feed ", right: "", r: "the lamp" }],
] as const satisfies readonly (readonly [string, readonly [Letter, Letter], Readonly<Record<string, string | undefined>>])[])
  void it(`acceptance-drag-words-delete, -undo: ${where}, by Delete and by letters typed over them, the selected words go and no others, also of a title that a person wrote, and one undo brings all back`, { skip }, async (t) => {
    const { ann, mouse, undo, noErrors } = await open(t, TITLED);
    const words = async () => Object.fromEntries((await ann.exo.read()).blocks.flatMap((block) => (block.words[""] === undefined ? [] : [[block.ref, block.words[""]]])));
    const stands = (all: Readonly<Record<string, string | undefined>>) => ann.saved((now) => { assert.deepEqual(Object.fromEntries([...now].flatMap(([ref, one]) => (one.words[""] === undefined ? [] : [[ref, one.words[""]]]))), Object.fromEntries(Object.entries(all).filter(([, said]) => said !== undefined))); });
    /** What a person sees: an empty title has no line. */
    const isSeen = async () => {
      const all = Object.entries(await words()).filter(([ref, said]) => said !== "" || !["left", "right"].includes(ref)).map(([, said]) => said);
      await ann.wait(`JSON.stringify([...document.querySelectorAll(".sheet .b")].filter((one) => one.checkVisibility({ checkOpacity: true })).map((one) => one.querySelector(".txt").textContent)) === ${JSON.stringify(JSON.stringify(all))}`);
    };
    for (const whose of ["Exo's", "a person's"]) {
      if (whose === "a person's")
        for (const ref of ["left", "right"]) {
          // The same letters, so that the same places are selected.
          await ann.putCaret(ref);
          await ann.press("Backspace");
          await ann.typeEach("g");
        }
      await ann.saved((now) => { assert.deepEqual(["left", "right"].map((ref) => now.get(ref)?.words[""]), ["Morning", "Evening"].map((one) => (whose === "Exo's" ? one : `${one.slice(0, -1)}g`))); });
      const before = await words();
      for (const typed of ["", "xy"]) {
        await mouse.selects(way);
        if (typed === "") await ann.press("Delete");
        for (const letter of typed) await mouse.letter(letter);
        const [first] = way[0][0] === "p" ? way[1] : way[0];
        await stands({ ...before, ...left, [first]: `${(left as Readonly<Record<string, string>>)[first] ?? ""}${typed}` });
        await isSeen();
        await undo();
        await stands(before);
        await isSeen();
      }
    }
    noErrors();
  });

const TITLED_LINES = ["Pack the bags", "Morning!", "Water the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"];
/** Where the selection goes, whose line Bob writes in so that it is refused, what both read then, and what she sees until then. */
const OVER_TITLE: readonly (readonly [name: string, way: readonly [Letter, Letter], bobs: readonly ["p" | "left", number], after: readonly string[], meanwhile: readonly string[], where: "act's line" | "line it did not write"])[] = [
  ["from a line above over the title into the column, where another wrote", [["a", 5], ["p", 6]], ["p", 3], TITLED_LINES.with(2, "Watser the plants"), ["Pack ", "the plants"], "act's line"],
  ["from a line above over the title, where another wrote, into the column", [["a", 5], ["p", 6]], ["left", 3], TITLED_LINES.with(1, "Morsning!"), ["Pack ", "the plants"], "act's line"],
  ["over the title alone, from the end of the line above", [["a", 13], ["left", 8]], ["left", 3], TITLED_LINES.with(1, "Morsning!"), ["Pack the bags", "Water the plants"], "line it did not write"],
  ["from the title's start into the column", [["left", 0], ["p", 6]], ["p", 3], TITLED_LINES.with(2, "Watser the plants"), ["Pack the bags", "", "the plants"], "act's line"],
];
for (const [name, way, [bobs, at], after, meanwhile, where] of OVER_TITLE)
  for (const typed of ["", "xy"]) void it(`block-range-join: a delete ${name}, is refused${typed ? " after letters were typed on it" : ""}: the title and the lines are back once, ${typed ? "the letters are offered or in their line, " : ""}Undo takes back what was typed before it alone, and a reload shows the same`, { skip }, async (t) => {
    const { ann, bob, mouse, both, undo, redo, noErrors } = await openTwo(t, TITLED);
    await ann.putCaret("left");
    await ann.typeEach("!");
    await both(TITLED_LINES);
    const { release } = await hold(ann);
    await mouse.selects(way);
    await ann.press("Delete");
    await ann.typeEach(typed);
    const first = way[0][0] === "a" ? 0 : 1;
    await ann.wait(`${SEEN} === ${JSON.stringify(JSON.stringify([...meanwhile.with(first, (meanwhile[first] ?? "") + typed), ...TITLED_LINES.slice(3)]))}`);
    await bob.putCaret(bobs, at);
    await bob.typeEach("s");
    await ann.saved((now) => { assert.equal(now.get(bobs)?.words[""], after[bobs === "left" ? 1 : 2]); });
    await release();
    // What is typed in a line that the act did not write stays there, as anywhere.
    const stays = typed !== "" && where === "line it did not write";
    const now = stays ? after.with(0, `${after[0] ?? ""}${typed}`) : after;
    await both(now);
    assert.deepEqual(await offeredBy(ann), typed === "" || stays ? [] : [typed]);
    if (stays) {
      await undo();
      await both(after);
    }
    await undo();
    await both(after.with(1, after[1]?.replace("!", "") ?? ""));
    await redo();
    await both(after);
    await ann.browser.reload();
    await both(after);
    for (const ref of ["a", "left", "p"]) {
      await ann.putCaret(ref);
      await ann.typeEach("?");
    }
    await both(after.map((one, n) => (n < 3 ? `${one}?` : one)));
    noErrors();
  });

/** What is selected from the first letter of a column's title, and then what stands with "xy" typed, and the line and letter the cursor is at. */
const FROM_TITLE: readonly (readonly [name: string, way: readonly [Letter, Letter], lines: readonly string[], caret: string])[] = [
  ["into its column", [["left", 0], ["p", 6]], ["Pack the bags", "xy", "the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"], "left: xy|"],
  ["from its column up to there", [["p", 6], ["left", 0]], ["Pack the bags", "xy", "the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"], "left: xy|"],
  // All of the first column goes: what is typed stands before what is left, as with two lines.
  ["into the next column", [["left", 0], ["r", 5]], ["Pack the bags", "xythe lamp", "Go home"], "r: xy|the lamp"],
  ["to below the columns", [["left", 0], ["z", 3]], ["Pack the bags", "xyhome"], "z: xy|home"],
];
const HOW: Readonly<Record<string, readonly [undos: number, does: (on: Awaited<ReturnType<typeof openTwo>>) => Promise<unknown>]>> = {
  "typed after Delete": [2, async ({ ann, mouse }) => { await ann.press("Delete"); for (const letter of "xy") await mouse.letter(letter); }],
  "typed over them": [1, async ({ mouse }) => { for (const letter of "xy") await mouse.letter(letter); }],
  "typed after a cut": [2, async ({ mouse }) => { await mouse.cut(); for (const letter of "xy") await mouse.letter(letter); }],
  "typed over them by an input method": [1, async ({ ann: { browser } }) => {
    await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyX", windowsVirtualKeyCode: 229 });
    for (const text of ["x", "xy"]) await browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await browser.call("Input.insertText", { text: "xy" });
  }],
};
/** At that width: how the letters come after the first of these selections, and after each other one. */
const HOW_AT: readonly (readonly [width: typeof WIDE, first: readonly string[], others: readonly string[]])[] = [
  [WIDE, Object.keys(HOW), ["typed after Delete", "typed over them"]],
  [NARROW, ["typed over them", "typed after a cut"], []],
];
for (const [width, first, others] of HOW_AT)
  for (const [at, [name, way, lines, caret]] of FROM_TITLE.entries())
    for (const how of at === 0 ? first : others) void it(`acceptance-drag-words-delete: words from the first letter of a column's title ${name}, and letters ${how}, at ${String(width.width)}: the letters stand where the cursor is and are saved, and Undo brings all back`, { skip }, async (t) => {
      const on = await openTwo(t, TITLED);
      await on.ann.browser.size(width);
      await on.mouse.selects(way);
      const [undos, does] = HOW[how] ?? assert.fail();
      await does(on);
      await on.both(lines);
      assert.equal(await on.ann.caret(), caret);
      for (let left = undos; left > 0; left--) await on.undo();
      await on.both(["Pack the bags", "Morning", "Water the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"]);
      on.noErrors();
    });

void it("acceptance-drag-words-delete: letters typed over the words from the first letter of a column's title into the next one's title stand before what is left of that", { skip }, async (t) => {
  const { ann, mouse, noErrors } = await open(t, TITLED);
  await mouse.selects([["left", 0], ["right", 4]]);
  await mouse.letter("x");
  const saved = (words: string) => ann.saved((now) => { assert.deepEqual([...now.values()].flatMap((one) => one.words[""] ?? []), ["Pack the bags", words, "Take the lamp", "Go home"]); });
  await saved("xing");
  // The column is alone now, and has a new line for its title.
  await mouse.letter("y");
  await saved("xying");
  assert.equal(await ann.caret(), "right: xy|ing");
  noErrors();
});

/** What the next column begins with when its title is taken whole with the first column, what stands below, and where "xy" stands then. */
const SLIDER = insert("first", { type: "input", text: true, value: { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } } }, { "": "Nights" }, "right");
const LAMP = [line("r", "Take the lamp", "right"), line("z", "Go home")];
const NEXT_BEGINS: readonly (readonly [name: string, next: readonly Insert[], caret: string])[] = [
  ["a line", LAMP, "r: xy|Take the lamp"],
  ["a slider", [SLIDER, ...LAMP], "r: xy|Take the lamp"],
  ["a diagram", [insert("first", { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }, "right"), ...LAMP], "first: xy|The way"],
  ["a table", [drawing("first", "table", [{ id: "who", holds: "words" }], "Costs", "right"), rowOf("first", "row", "Taxi", {}, { "cell:who": "Ann" }), ...LAMP], "first: xy|Costs"],
  ["a slider and nothing below", [SLIDER], "new: xy|"],
];
for (const [name, next, caret] of NEXT_BEGINS)
  for (const how of ["typed after Delete", "typed over them"]) void it(`acceptance-drag-words-delete: words from the first letter of a column's title to the end of the next one's, which begins with ${name}, and letters ${how}: they stand where the cursor is and are saved, and Undo brings all back`, { skip }, async (t) => {
    const on = await openTwo(t, [...TITLED.slice(0, TITLED.findIndex(({ block }) => block.ref === "r")), ...next]);
    const words = async () => (await on.ann.exo.read()).blocks.map((block) => [block.ref, block.words]);
    const before = await words();
    await on.mouse.selects([["left", 0], ["right", "Evening".length]]);
    const [undos, does] = HOW[how] ?? assert.fail();
    await does(on);
    const at = await on.ann.caret();
    assert.equal(caret === "new: xy|" ? at.replace(/^.*(?=: )/, "new") : at, caret);
    const ref = at.slice(0, at.indexOf(": "));
    await on.ann.saved((now) => { assert.equal(now.get(ref)?.words[""], at.slice(ref.length + 2).replace("|", "")); });
    await sleep(500);
    assert.equal(await on.ann.caret(), at, "and it stays there");
    // A new line is an act of its own.
    for (let left = caret === "new: xy|" ? 2 : undos; left > 0; left--) await on.undo();
    await on.ann.saved((now) => { assert.equal(now.get("left")?.words[""], "Morning"); });
    assert.deepEqual(await words(), before);
    on.noErrors();
  });

void it("a title emptied by a delete over its column keeps its line while the cursor is in it; then the line goes, and the one she goes to stays where it is", { skip }, async (t) => {
  const many = (name: string) => Array.from({ length: 40 }, (_, n) => line(`${name}${String(n)}`, `Line ${String(n)}`));
  const { ann, mouse, noErrors } = await open(t, [...many("above"), ...TITLED, ...many("below")]);
  const top = (ref: string) => ann.browser.evaluate<number>(`Math.round(${ann.part(ref, ".txt")}.getBoundingClientRect().top)`);
  await ann.browser.evaluate(`${ann.part("q", ".txt")}.scrollIntoView({ block: "center" })`);
  await mouse.selects([["left", 0], ["p", 6]]);
  await ann.press("Delete");
  await ann.saved((now) => { assert.deepEqual(["left", "p"].map((ref) => now.get(ref)?.words[""]), ["", "the plants"]); });
  assert.equal(await ann.caret(), "left: |");
  await ann.browser.evaluate(`${ann.part("q", ".txt")}.scrollIntoView({ block: "center" })`);
  const stood = await top("q");
  await ann.click(ann.part("q", ".txt"));
  await ann.wait(`${ann.part("left", ".txt")} === null`);
  assert.equal(await top("q"), stood);
  noErrors();
});
