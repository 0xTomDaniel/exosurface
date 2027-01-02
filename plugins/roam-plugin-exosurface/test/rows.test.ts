// The steps of a timeline, the rows of a table, of bars and of a list of amounts, and the lines of a card, each a block that two
// people move, write in and comment on in two browsers on one surface in Pi Roam.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, insert, type Insert, plain, rowOf, table, wideTable } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { priorityOn, SORT } from "./priority-hands.ts";
import { undoingOn } from "./undoing-hands.ts";
import { seenUntil, watch } from "./words-seen.ts";

const openSurface = await oneServer();
const step = (ref: string, words: string, time: string, detail = "") => rowOf("day", ref, words, { when: { time }, is: { state: "next" } }, { "cell:how": detail });
const DAY = [
  drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "is", holds: "state" }, { id: "how", holds: "words" }], "The day"),
  step("pack", "Pack bags", "08:00"), step("train", "Book the train", "09:00", "by phone"), step("door", "Lock the door", "10:00"), step("go", "Leave", "14 May"),
];
const amounts = (ref: string, show: "bars" | "fills") => [
  drawing(ref, show, [{ id: "n", holds: "number" }], "Costs"),
  rowOf(ref, `${ref}-1`, "Food", { n: { number: 700, unit: "$" } }), rowOf(ref, `${ref}-2`, "Taxi", { n: { number: 80, unit: "$" } }), rowOf(ref, `${ref}-3`, "Hotel", { n: { number: 300, unit: "$" } }),
];
const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);

/** Ann and Bob on a surface with these blocks. */
async function two(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks);
  t.after(() => ann.close());
  const bob = await ann.another("Bob");
  return {
    ann, bob, hers: handleOn(ann.browser), his: handleOn(bob.browser),
    /** Waits until both see what `parent` holds in this order, each once, and it is saved so. */
    both: async (parent: string, refs: readonly string[]) => {
      for (const { browser } of [ann, bob]) await browser.wait(`[...document.querySelectorAll('[data-id="${parent}"] .b')].map((one) => one.dataset.id).join() === "${refs.join()}"`);
      await ann.saved((now) => { assert.deepEqual([...now.values()].filter((one) => one.parent === parent).map(({ ref }) => ref), refs); });
    },
    revision: async () => (await ann.exo.read()).revision,
    noErrors: () => { assert.deepEqual(ann.errors(), []); },
  };
}
type Hands = Awaited<ReturnType<typeof two>>["bob"];
/** Puts the cursor at the end of a row's cell, once that can be typed in. */
async function intoCell({ browser, part }: Pick<Hands, "browser" | "part">, ref: string, field: string): Promise<void> {
  const cell = part(ref, `[data-slot="cell:${field}"]`);
  await browser.wait(`${cell}?.contentEditable === "plaintext-only"`);
  // The place for a step's detail shows once the person is in the step.
  await browser.evaluate(`${part(ref, ".txt")}.focus(); ${cell}.focus(); getSelection().selectAllChildren(${cell}); getSelection().collapseToEnd()`);
}
const BOX = `document.querySelector(".asking .box:not([hidden]) textarea")`;
/** Opens the field for a comment on a row, by its mark. */
async function commentOn({ browser, part }: Pick<Hands, "browser" | "part">, ref: string): Promise<void> {
  const mark = part(ref, ":is(.cm, .bub)");
  await browser.wait(`${mark}?.ariaLabel?.startsWith("Comment")`);
  await browser.evaluate(`${mark}.click()`);
  await browser.wait(`document.activeElement === ${BOX}`);
}
/** Comments on a row that has none, and leaves the comments open. */
async function discuss(one: Pick<Hands, "browser" | "part" | "type" | "press">, ref: string, words = "Is it this one?"): Promise<void> {
  await commentOn(one, ref);
  await one.type(words);
  await one.press("Enter");
  await one.browser.wait(`document.querySelector(".thread .msg") !== null && ${BOX} === null`);
}
/** Opens the field for a reply in the only open thread. */
async function reply({ browser }: Pick<Hands, "browser">): Promise<void> {
  await browser.evaluate(`document.querySelector(".thread .answer").click()`);
  await browser.wait(`document.activeElement === ${BOX}`);
}
/** Closes the open comments by their button. */
async function shut({ browser }: Pick<Hands, "browser">): Promise<void> {
  await browser.evaluate(`document.querySelector(".thread .shut").click()`);
  await browser.wait(`document.querySelector(".thread") === null`);
}
/** Waits until the open comments are between a row, outlined, and the next one; null: the row is the last. */
const rightUnder = ({ browser }: Pick<Hands, "browser">, ref: string, next: string | null) => browser.wait(`(() => {
  const at = (find) => document.querySelector(find)?.getBoundingClientRect();
  const [row, comments, next] = [at('.about[data-id="${ref}"]'), at(".thread"), ${next === null ? "undefined" : `at('[data-id="${next}"]')`}];
  return row && comments && comments.top >= row.bottom - 1 && comments.top - row.bottom < 40 && ${next === null ? "true" : "next.top >= comments.bottom - 1"};
})()`);
const cellSays = ({ browser, part }: Pick<Hands, "browser" | "part">, ref: string, field: string, words: string) =>
  browser.wait(`${part(ref, `[data-slot="cell:${field}"]`)}?.textContent === ${JSON.stringify(words)}`);

void it("acceptance-item: the second of four steps dragged below the third shows there for both, and a comment on it is counted on it", { skip }, async (t) => {
  const { ann, bob, hers, both, noErrors } = await two(t, DAY);
  await hers.drag("train", { below: "door" });
  await both("day", ["pack", "door", "train", "go"]);
  await discuss(ann, "train", "Which one?");
  await rightUnder(ann, "train", "go");
  const counted = (one: Pick<Hands, "browser">) => one.browser.wait(`[...document.querySelectorAll(".sheet .bub")].map((one) => one.closest(".b").dataset.id + " " + one.firstChild.data).join() === "train 1"`);
  for (const one of [ann, bob]) await counted(one);
  await hers.drag("train", { above: "pack" });
  await both("day", ["train", "pack", "door", "go"]);
  for (const one of [ann, bob]) await counted(one);
  noErrors();
});

void it("acceptance-move-race: a step that one types in while another moves it is there once, with her words, and her cursor stays at its letter", { skip }, async (t) => {
  const { ann, bob, his, both, noErrors } = await two(t, DAY);
  await ann.putCaret("train", 4);
  await ann.typeEach(" quickly");
  await Promise.all([ann.typeEach(" and well"), his.drag("train", { below: "door" })]);
  await both("day", ["pack", "door", "train", "go"]);
  await ann.typeEach(",");
  assert.equal(await ann.caret(), "train: Book quickly and well,| the train");
  for (const one of [ann, bob]) await one.says("train", "Book quickly and well, the train");
  // In its detail too, and when the others move around it.
  await intoCell(ann, "train", "how");
  await his.drag("train", { above: "pack" });
  await both("day", ["train", "pack", "door", "go"]);
  await ann.typeEach(" today");
  for (const one of [ann, bob]) await cellSays(one, "train", "how", "by phone today");
  await ann.saved((now) => { assert.deepEqual(now.get("train")?.words, { "": "Book quickly and well, the train", "cell:how": "by phone today" }); });
  noErrors();
});

for (const [what, blocks] of [["a table's row", table("a")], ["a bar", amounts("a", "bars")], ["an amount", amounts("a", "fills")]] as const)
  void it(`acceptance-item: ${what} moves by its handle, its menu and the keys, each one act`, { skip }, async (t) => {
    const { ann, hers, both, revision, noErrors } = await two(t, blocks);
    const before = await revision();
    await hers.drag("a-1", { below: "a-2" });
    await both("a", ["a-2", "a-1", "a-3"]);
    await hers.press("a-1");
    assert.deepEqual((await hers.items()).filter((name) => name.startsWith("Move")), ["Move up", "Move down"]);
    await hers.choose("Move down");
    await both("a", ["a-2", "a-3", "a-1"]);
    await ann.putCaret("a-1", 2);
    await hers.arrow("ArrowUp");
    await both("a", ["a-2", "a-1", "a-3"]);
    assert.equal(await revision(), before + 3);
    assert.match(await ann.caret(), /^a-1: F[lo]\|/);
    noErrors();
  });

void it("acceptance-item: a person types in a row's name and its words, and sets its number; both see it, and Enter makes no line", { skip }, async (t) => {
  const { ann, bob, both, revision, noErrors } = await two(t, table("a"));
  await ann.putCaret("a-2");
  await ann.press("Enter");
  await ann.typeEach(" home");
  await intoCell(ann, "a-2", "who");
  await ann.typeEach("Cat");
  await ann.press("Enter");
  await ann.paste("and\nDan");
  for (const one of [ann, bob]) {
    await one.says("a-2", "Taxi home");
    await cellSays(one, "a-2", "who", "Catand Dan");
  }
  await ann.saved((now) => { assert.deepEqual(now.get("a-2")?.words, { "": "Taxi home", "cell:who": "Catand Dan" }); });
  const before = await revision();
  await ann.fill("a-2", "95.5", "Enter");
  await bob.browser.wait(`${bob.part("a-2", ".val")}.value === "$95.5"`);
  await ann.saved((now) => { assert.deepEqual(now.get("a-2")?.value, { fields: { cost: { number: 95.5, unit: "$" } } }); });
  assert.equal(await revision(), before + 1);
  for (const said of ["$12oops", "lots"]) {
    await ann.fill("a-2", said, "Enter");
    await ann.shows("Use a number, like 50 or 30 pages.");
    await ann.browser.wait(`${ann.part("a-2", ".val")}.value === "$95.5"`);
  }
  assert.equal(await revision(), before + 1, "nothing is saved");
  await both("a", ["a-1", "a-2", "a-3"]);
  noErrors();
});

void it("acceptance-item: a step's time is set, also in words, and a bar's and an amount's number", { skip }, async (t) => {
  const { ann, bob, noErrors } = await two(t, [...DAY, ...amounts("b", "bars"), ...amounts("f", "fills")]);
  await ann.fill("pack", "7pm", "Enter");
  await ann.fill("go", "15 May", "Enter");
  await ann.fill("b-2", "350", "Enter");
  await ann.fill("f-2", "5 kg", "Enter");
  for (const [ref, field, shown] of [["pack", ".when", "19:00"], ["go", ".when", "15 May"], ["b-2", ".val", "$350"], ["f-2", ".val", "5 kg"]] as const) await bob.browser.wait(`${bob.part(ref, field)}.value === "${shown}"`);
  await bob.browser.wait(`${bob.part("b-2", ".track i")}.style.width === "50%"`);
  await ann.saved((now) => {
    assert.deepEqual(["pack", "go", "b-2", "f-2"].map((ref) => (now.get(ref)?.value as { readonly fields: object }).fields), [
      { when: { time: "19:00" }, is: { state: "next" } }, { when: { time: "15 May" }, is: { state: "next" } }, { n: { number: 350, unit: "$" } }, { n: { number: 5, unit: "kg" } },
    ]);
  });
  noErrors();
});

void it("acceptance-item: a line in a card moves within its card, and is offered no place outside; a step neither", { skip }, async (t) => {
  const { ann, hers, both, noErrors } = await two(t, [line("first", "Before"), insert("trip", card, { "": "Trip" }), line("a", "Bread", "trip"), line("b", "Milk", "trip"), line("c", "Eggs", "trip"), ...DAY, line("last", "After")]);
  await hers.drag("a", { below: "b" });
  await both("trip", ["b", "a", "c"]);
  await ann.putCaret("a", 1);
  await hers.arrow("ArrowDown");
  await both("trip", ["b", "c", "a"]);
  for (const [ref, holder] of [["a", "trip"], ["train", "day"]] as const) {
    await hers.lift(ref, { above: "first" });
    const [mark, around] = await ann.browser.evaluate<readonly DOMRect[]>(`[".dropmark", '[data-id="${holder}"]'].map((one) => document.querySelector(one).getBoundingClientRect().toJSON())`);
    assert.ok(mark && around && mark.top >= around.top && mark.bottom <= around.bottom, `${ref}: the mark stays inside`);
    await ann.press("Escape");
    await hers.letGo();
  }
  await both("trip", ["b", "c", "a"]);
  noErrors();
});

void it("acceptance-item: a table's columns stay in line, a long name wraps between words, and at 390 pixels every handle is there and nothing is too wide", { skip }, async (t) => {
  const long = "Transportation reservations for everybody travelling";
  const { ann, hers, noErrors } = await two(t, [...table("a").map((one) => (one.block.ref === "a-2" ? { ...one, words: { ...one.words, "": long } } : one)), ...DAY, ...amounts("b", "bars"), ...amounts("f", "fills"), insert("trip", card, { "": "Trip" }), line("in", "Bread", "trip"), line("in2", "Milk", "trip")]);
  const { browser } = ann;
  for (const size of [DESKTOP, NARROW]) {
    await browser.size(size);
    await hers.there("a-2", true);
    const lefts = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll('[data-id="a"] tr')].map((row) => [...row.cells].map((cell) => Math.round(cell.getBoundingClientRect().left)).join())`);
    assert.deepEqual([lefts.length, new Set(lefts).size, lefts[0]?.split(",").length], [4, 1, 3], lefts.join(" | "));
    // Each word stands in one row of letters.
    assert.deepEqual(await browser.evaluate(`((text) => [...text.data.matchAll(/\\S+/g)].filter(({ 0: word, index }) => { const range = document.createRange(); range.setStart(text, index); range.setEnd(text, index + word.length); return range.getClientRects().length > 1; }).map(([word]) => word))(${ann.part("a-2", ".txt")}.firstChild)`), []);
    assert.ok(await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth") <= 0, "nothing wider than the page");
    for (const ref of ["a-1", "a-2", "a-3", "pack", "train", "b-1", "f-1", "in", "in2"]) {
      assert.equal(await browser.evaluate(`((one) => { one.scrollIntoView({ block: "center" }); const { left, top, width, height } = one.getBoundingClientRect(); return document.elementFromPoint(left + width / 2, top + height / 2) === one; })(${hers.handle(ref)})`), true, `the handle of ${ref} at ${String(size.width)}`);
    }
  }
  noErrors();
});

void it("acceptance-item: the menu of a row has Comment and Duplicate and no Turn into; a duplicate stands right below with all its cells, and a comment opens with the row outlined", { skip }, async (t) => {
  const { ann, hers, both, noErrors } = await two(t, table("a"));
  await hers.press("a-1");
  const items = await hers.items();
  assert.deepEqual(["Comment", "Duplicate", "Turn into…"].map((name) => items.includes(name)), [true, true, false], items.join());
  await hers.choose("Duplicate");
  await ann.browser.wait(`document.querySelectorAll('[data-id="a"] tr.b').length === 4`);
  const copy = await ann.browser.evaluate<string>(`document.querySelectorAll('[data-id="a"] tr.b')[1].dataset.id`);
  await both("a", ["a-1", copy, "a-2", "a-3"]);
  await ann.saved((now) => { assert.deepEqual([now.get(copy)?.words, now.get(copy)?.value], [{ "": "Flights", "cell:who": "Ann" }, { fields: { cost: { number: 1200, unit: "$", as: "$1,200" } } }]); });
  await hers.press(copy);
  await hers.choose("Comment");
  await ann.browser.wait(`document.activeElement === ${BOX}`);
  assert.deepEqual(await ann.browser.evaluate(`[...document.querySelectorAll(".about")].map((one) => one.dataset.id)`), [copy]);
  noErrors();
});

void it("rule: bars compare like units, and a percentage is out of 100", { skip }, async (t) => {
  const part = (n: number, number: number) => rowOf("p", `p-${String(n)}`, "Part", { n: { number, unit: "%" } });
  const { ann, bob, noErrors } = await two(t, [...amounts("b", "bars"), drawing("p", "bars", [{ id: "n", holds: "number" }], "Done"), part(1, 25), part(2, 50)]);
  const wide = (refs: readonly string[], widths: readonly string[]) => bob.browser.wait(`${JSON.stringify(refs)}.map((ref) => document.querySelector('[data-id="' + ref + '"] .track i').style.width).join() === "${widths.join()}"`);
  await wide(["p-1", "p-2"], ["25%", "50%"]);
  await ann.fill("b-3", "350", "Enter");
  await wide(["b-1", "b-3"], ["100%", "50%"]);
  await ann.fill("b-1", "5 kg", "Enter");
  await ann.fill("b-2", "175", "Enter");
  await wide(["b-1", "b-2", "b-3"], ["100%", "50%", "100%"]);
  noErrors();
});

for (const [what, blocks] of [["a table's row", table("a")], ["a bar", amounts("a", "bars")], ["an amount", amounts("a", "fills")]] as const)
  void it(`acceptance-item: the comments of ${what} open right under it, the last one's too, and leave nothing behind when they close`, { skip }, async (t) => {
    const { ann, noErrors } = await two(t, blocks);
    const rows = () => ann.browser.evaluate<number>(`document.querySelector('[data-id="a"] > .viz').querySelectorAll("*").length`);
    await ann.browser.wait(`document.querySelectorAll('[data-id="a"] .b .cm').length === 3`);
    for (const ref of ["a-1", "a-3"]) {
      await discuss(ann, ref);
      await shut(ann);
    }
    const before = await rows();
    const count = async (ref: string) => { await ann.browser.evaluate(`${ann.part(ref, ".bub")}.click()`); };
    await count("a-1");
    await rightUnder(ann, "a-1", "a-2");
    await count("a-3");
    await rightUnder(ann, "a-3", null);
    await shut(ann);
    assert.equal(await rows(), before);
    noErrors();
  });

void it("acceptance-item: a reply being written keeps its words, cursor and composition while the rows around it, and its own, are moved, added and removed", { skip }, async (t) => {
  for (const [parent, blocks, cell, [first, second, third]] of [["a", table("a"), "cell:who", ["a-1", "a-2", "a-3"]], ["day", DAY.slice(0, 4), "cell:how", ["pack", "train", "door"]]] as const) {
    await t.test(parent, async (inner) => {
      const { ann, both, noErrors } = await two(inner, blocks);
      const { browser, exo } = ann;
      await discuss(ann, second);
      await reply(ann);
      await ann.typeEach("Which one");
      await browser.evaluate(`window.lost = []; for (const what of ["blur", "compositionend"]) ${BOX}.addEventListener(what, () => lost.push(what)); ${BOX}.setSelectionRange(5, 5)`);
      await browser.call("Input.imeSetComposition", { text: " x", selectionStart: 2, selectionEnd: 2 });
      const act = async (...edits: Parameters<typeof exo.act>) => { assert.ok((await exo.act(...edits)).ok); };
      await act({ do: "move", ref: third, parent, before: first });
      await both(parent, [third, first, second]);
      await rightUnder(ann, second, null);
      await act({ do: "move", ref: second, parent, before: first });
      await both(parent, [third, second, first]);
      await rightUnder(ann, second, first);
      await act(rowOf(parent, "new", "New", {}, { [cell]: "" }), { do: "move", ref: "new", parent, before: first }, { do: "remove", ref: third });
      await both(parent, [second, "new", first]);
      await rightUnder(ann, second, "new");
      assert.deepEqual(await browser.evaluate("lost"), [], "the field never lost the focus");
      await ann.type(" y");
      assert.deepEqual(await browser.evaluate(`[document.activeElement === ${BOX}, ${BOX}.value, ${BOX}.selectionStart]`), [true, "Which y one", 7]);
      noErrors();
    });
  }
});

void it("acceptance-item: Exo's words in a row come as if typed under a reply being written, which stays right under the row and keeps its words and cursor", { skip }, async (t) => {
  const { ann, noErrors } = await two(t, table("a"));
  await discuss(ann, "a-1");
  await reply(ann);
  await ann.typeEach("Which one");
  await ann.browser.evaluate(`${BOX}.setSelectionRange(5, 5)`);
  const words = "The tram goes up the hill to the castle every ten minutes. ".repeat(6).trim();
  await watch(ann.browser, "a-1");
  assert.ok((await ann.exo.act({ do: "text", ref: "a-1", old: "Flights", new: words })).ok);
  const coming = (await seenUntil(ann.browser, words)).filter(({ all, eye }) => all === words && eye !== words);
  assert.ok(coming.length > 5 && coming.every(({ eye }) => words.startsWith(eye)), `it came in ${String(coming.length)} steps`);
  await rightUnder(ann, "a-1", "a-2");
  assert.deepEqual(await ann.browser.evaluate(`[document.activeElement === ${BOX}, ${BOX}.value, ${BOX}.selectionStart]`), [true, "Which one", 5]);
  noErrors();
});

void it("acceptance-item: open comments stay under their row when another person sorts its drawing by priority, and so does the reply being written", { skip }, async (t) => {
  const { ann, bob, his, both, noErrors } = await two(t, table("a"));
  assert.ok((await ann.exo.act({ do: "priority", ref: "a-1", priority: "low" }, { do: "priority", ref: "a-3", priority: "high" })).ok);
  await priorityOn(bob.browser).says("a-3", "High");
  await discuss(ann, "a-1");
  await reply(ann);
  await ann.typeEach("Which one");
  await his.press("a-2");
  await his.choose(SORT);
  await both("a", ["a-3", "a-2", "a-1"]);
  await rightUnder(ann, "a-1", null);
  assert.deepEqual(await ann.browser.evaluate(`[document.activeElement === ${BOX}, ${BOX}.value]`), [true, "Which one"]);
  noErrors();
});

void it("acceptance-undo: Ctrl+Z in a comment on a row takes back the comment's own letters alone, in a cell of its table the cell's, and a row moved goes back with its comments under it", { skip }, async (t) => {
  const { ann, hers, both, revision, noErrors } = await two(t, table("a"));
  const { undo } = undoingOn(ann.browser);
  await intoCell(ann, "a-1", "who");
  await ann.typeEach(" and Bob");
  await ann.saved((now) => { assert.equal(now.get("a-1")?.words["cell:who"], "Ann and Bob"); });
  const before = await revision();
  await commentOn(ann, "a-1");
  await ann.type("Which one");
  await undo();
  await ann.browser.wait(`${BOX}.value === ""`);
  // With no letters left there, it takes back nothing of the page's either.
  await undo();
  assert.deepEqual(await ann.browser.evaluate(`[document.activeElement === ${BOX}, ${BOX}.value]`), [true, ""]);
  await cellSays(ann, "a-1", "who", "Ann and Bob");
  assert.equal(await revision(), before);

  // A press in a cell closes the field, as one in a line does.
  await ann.browser.evaluate(`${ann.part("a-1", '[data-slot="cell:who"]')}.click()`);
  await intoCell(ann, "a-1", "who");
  await ann.browser.wait(`${BOX} === null`);
  await undo();
  await cellSays(ann, "a-1", "who", "Ann");
  await ann.saved((now) => { assert.equal(now.get("a-1")?.words["cell:who"], "Ann"); });

  await discuss(ann, "a-1");
  await reply(ann);
  await hers.drag("a-1", { below: "a-2" });
  await both("a", ["a-2", "a-1", "a-3"]);
  await rightUnder(ann, "a-1", "a-3");
  // In the reply the key is the reply's: the move goes back once the cursor is not there.
  await ann.browser.evaluate(`${BOX}.blur()`);
  await undo();
  await both("a", ["a-1", "a-2", "a-3"]);
  await rightUnder(ann, "a-1", "a-2");
  noErrors();
});

void it("acceptance-item: open comments leave a wide table's columns as they are and stay in view when it is scrolled sideways", { skip }, async (t) => {
  const { ann, noErrors } = await two(t, wideTable("w"));
  const { browser } = ann;
  const widths = () => browser.evaluate<string>(`[...document.querySelectorAll('[data-id="w"] th')].map((one) => one.getBoundingClientRect().width.toFixed(1)).join()`);
  await discuss(ann, "w-1", "A comment that is longer than the table is wide on a phone, so that it has to go on in another line");
  await shut(ann);
  for (const size of [DESKTOP, NARROW]) {
    await browser.size(size);
    await browser.wait(`document.querySelector('[data-id="w-1"] .bub')`);
    const before = await widths();
    await browser.evaluate(`${ann.part("w-1", ".bub")}.click()`);
    await rightUnder(ann, "w-1", "w-2");
    assert.equal(await widths(), before, `at ${String(size.width)}`);
    const scrolled = await browser.evaluate<number>(`((one) => { one.scrollLeft = 1000; return one.scrollLeft; })(document.querySelector('[data-id="w"] .scroll'))`);
    if (size === NARROW) assert.ok(scrolled > 100, `scrolled by ${String(scrolled)}`);
    const [seen, table] = await browser.evaluate<readonly DOMRect[]>(`[".thread", '[data-id="w"] .scroll'].map((one) => document.querySelector(one).getBoundingClientRect().toJSON())`);
    assert.ok(seen && table && seen.left >= table.left && seen.right <= table.right && seen.width > size.width / 2, `all in view at ${String(size.width)}: ${JSON.stringify([seen, table])}`);
    assert.ok(await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth") <= 0, "nothing wider than the page");
    await shut(ann);
  }
  noErrors();
});

void it("acceptance-item: open comments are named after their row, Tab goes there from it, and the keys that move a row move nothing from there", { skip }, async (t) => {
  const { ann, both, revision, noErrors } = await two(t, [line("top", "Before"), ...table("a")]);
  await discuss(ann, "a-1");
  await reply(ann);
  await both("a", ["a-1", "a-2", "a-3"]);
  assert.equal(await ann.browser.evaluate(`document.querySelector(".thread").ariaLabel`), "Comments on Flights");
  const before = await revision();
  await ann.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowUp", code: "ArrowUp", windowsVirtualKeyCode: 38, modifiers: 10 });
  await ann.browser.evaluate(`document.querySelector(".thread .shut").focus()`);
  await ann.browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers: 8 });
  assert.equal(await ann.browser.evaluate(`document.activeElement.closest("[data-id]").dataset.id`), "a-1", "Shift and Tab go back to the row");
  assert.equal(await revision(), before);
  noErrors();
});

void it("acceptance-item: with comments open a row is dropped above and below them, never in them", { skip }, async (t) => {
  const { ann, hers, both, noErrors } = await two(t, table("a"));
  await discuss(ann, "a-1");
  await rightUnder(ann, "a-1", "a-2");
  await hers.lift("a-3", { above: "a-2" });
  const [mark, comments] = await ann.browser.evaluate<readonly DOMRect[]>(`[".dropmark", ".thread"].map((one) => document.querySelector(one).getBoundingClientRect().toJSON())`);
  assert.ok(mark && comments && mark.top >= comments.bottom, "the mark is below the comments");
  await hers.letGo();
  await both("a", ["a-1", "a-3", "a-2"]);
  await rightUnder(ann, "a-1", "a-3");
  noErrors();
});

void it("the cursor in a row's name or cell stays at its letter when Exo gives the table another field; in a cell whose field goes it is let go, and is not pulled back when the field returns", { skip }, async (t) => {
  const [who, cost, paid] = [{ id: "who", holds: "words" }, { id: "cost", holds: "number" }, { id: "paid", holds: "state" }] as const;
  const { ann, noErrors } = await two(t, [drawing("costs", "table", [who, cost], "Costs"), rowOf("costs", "fly", "Flights", { cost: { number: 1200, unit: "$" } }, { "cell:who": "Ann" })]);
  const isOut = () => ann.browser.evaluate("document.activeElement === document.body");
  const gives = async (...fields: readonly (typeof who | typeof cost | typeof paid)[]) => {
    await ann.browser.evaluate(`window.was = ${ann.part("fly", ".txt")}`);
    assert.ok((await ann.exo.act({ do: "value", ref: "costs", field: "fields", value: fields })).ok);
    await ann.wait("!window.was.isConnected");
  };
  await ann.putCaret("fly", 3);
  await gives(who, cost, paid);
  assert.equal(await ann.caret(), "fly: Fli|ghts");
  await intoCell(ann, "fly", "who");
  await gives(who, cost);
  assert.equal(await ann.caret(), "fly: Ann|");
  await gives(cost);
  assert.equal(await isOut(), true);
  await gives(who, cost);
  await ann.wait(`${ann.part("fly", '[data-slot="cell:who"]')}?.contentEditable === "plaintext-only"`);
  assert.equal(await isOut(), true);
  noErrors();
});
