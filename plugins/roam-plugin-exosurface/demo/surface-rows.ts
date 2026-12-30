// The step `rows` of demo/surface: Ann and Bob move, write in and comment on the steps of a timeline, the rows of a table, of bars and
// of a list of amounts, and the lines of a card, in two browsers on one surface of a real Pi Roam server. Then each is pictured at
// both widths, in light and dark.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, insert, plain, rowOf, table, wideTable } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const dollars = (number: number) => ({ number, unit: "$" });
const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const BLOCKS = [
  drawing("day", "timeline", [{ id: "when", holds: "time" }, { id: "is", holds: "state" }, { id: "how", holds: "words" }], "The day"),
  rowOf("day", "pack", "Pack bags", { when: { time: "08:00" }, is: { state: "done" } }, { "cell:how": "" }),
  rowOf("day", "train", "Book the train", { when: { time: "09:00" }, is: { state: "now" } }, { "cell:how": "by phone" }),
  rowOf("day", "door", "Lock the door", { when: { time: "10:00" }, is: { state: "next" } }, { "cell:how": "" }),
  rowOf("day", "go", "Leave", { when: { time: "14 May" } }, { "cell:how": "from the north station" }),
  ...table("costs").map((one) => (one.block.ref === "costs-2" ? { ...one, words: { ...one.words, "": "Taxi between the airport and the accommodation" } } : one)),
  drawing("ways", "bars", [{ id: "n", holds: "number" }], "What we spend"),
  rowOf("ways", "food", "Food", { n: dollars(700) }), rowOf("ways", "fun", "Museums", { n: dollars(120) }), rowOf("ways", "bed", "Hotel", { n: dollars(480) }),
  drawing("goals", "fills", [{ id: "n", holds: "number" }, { id: "of", holds: "goal" }], "Saved so far"),
  rowOf("goals", "ann", "Ann", { n: dollars(300), of: dollars(400) }), rowOf("goals", "bob", "Bob", { n: dollars(90), of: dollars(400) }),
  insert("trip", card, { "": "To buy" }), ...[["bread", "Bread"], ["milk", "Milk"], ["eggs", "Eggs"]].map(([ref = "", words = ""]) => insert(ref, plain, { "": words }, "trip")),
];

export async function rows(pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, WIDE);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    /** A hand reaches only what is in sight. */
    const seen = async (ref: string) => { for (const { browser } of [surface, bob]) await browser.evaluate(`document.querySelector('[data-id="${ref}"]').scrollIntoView({ block: "center" })`); };
    const both = async (what: string, parent: string, refs: readonly string[]) => {
      for (const { browser } of [surface, bob]) await browser.wait(`[...document.querySelectorAll('[data-id="${parent}"] .b')].map((one) => one.dataset.id).join() === "${refs.join()}"`);
      await surface.saved((now) => { assert.deepEqual([...now.values()].filter((one) => one.parent === parent).map(({ ref }) => ref), refs); });
      console.log(`ok   ${what}; both see: ${refs.join(", ")}`);
    };
    /** The same moment on both screens. */
    const pictured = async (what: string) => { for (const [who, { browser }] of [["ann", surface], ["bob", bob]] as const) await browser.screenshot(join(pictures, `rows-${what}-${who}.png`)); };
    await both("the timeline before", "day", ["pack", "train", "door", "go"]);
    await pictured("before");
    await hers.drag("train", { below: "door" });
    await both("shared-page#acceptance-item: the second step dragged below the third", "day", ["pack", "door", "train", "go"]);
    await surface.browser.wait(`${surface.part("train", ".cm")} !== null`);
    await surface.browser.evaluate(`${surface.part("train", ".cm")}.click()`);
    await surface.browser.wait(`document.activeElement === ${FIELD}`);
    await surface.typeEach("Which one?");
    await surface.press("Enter");
    for (const { browser } of [surface, bob]) await browser.wait(`[...document.querySelectorAll(".sheet .bub")].map((one) => one.closest(".b").dataset.id + one.firstChild.data).join() === "train1"`);
    console.log("ok   shared-page#acceptance-item: Ann's comment is counted on that step, for both");
    await pictured("item");

    await surface.putCaret("train", 4);
    await Promise.all([surface.typeEach(" quickly"), his.drag("train", { above: "pack" })]);
    await both("shared-page#acceptance-move-race: Bob moves the step Ann types in", "day", ["train", "pack", "door", "go"]);
    for (const one of [surface, bob]) await one.says("train", "Book quickly the train");
    assert.equal(await surface.caret(), "train: Book quickly| the train");
    console.log("ok   her words are in it once and her cursor is at its letter: Book quickly| the train");
    await pictured("race");

    for (const [parent, first, second, third] of [["costs", "costs-1", "costs-2", "costs-3"], ["ways", "food", "fun", "bed"]] as const) {
      await seen(second);
      await his.drag(first, { below: second });
      await both("dragged by the handle", parent, [second, first, third]);
      await hers.press(first);
      await hers.choose("Move down");
      await both("Move down in the menu", parent, [second, third, first]);
      await surface.putCaret(first);
      await hers.arrow("ArrowUp");
      await both("Ctrl, Shift and an arrow", parent, [second, first, third]);
    }
    await seen("bob");
    await his.drag("ann", { below: "bob" });
    await both("an amount dragged", "goals", ["bob", "ann"]);
    await seen("milk");
    await hers.drag("bread", { below: "milk" });
    await both("a line in a card dragged within it", "trip", ["milk", "bread", "eggs"]);

    const cell = (one: Pick<typeof bob, "part">) => one.part("costs-3", '[data-slot="cell:who"]');
    await bob.browser.wait(`${cell(bob)}?.contentEditable === "plaintext-only"`);
    await bob.browser.evaluate(`${cell(bob)}.focus(); getSelection().selectAllChildren(${cell(bob)}); getSelection().collapseToEnd()`);
    await bob.typeEach(" and Ann");
    await surface.browser.wait(`${cell(surface)}.textContent === "Bob and Ann"`);
    await surface.fill("pack", "7:30", "Enter");
    await surface.fill("costs-1", "1300", "Enter");
    await surface.fill("bed", "700", "Enter");
    for (const [ref, field, value] of [["pack", ".when", "07:30"], ["costs-1", ".val", "$1300"], ["bed", ".val", "$700"]] as const) await bob.browser.wait(`${bob.part(ref, field)}.value === "${value}"`);
    console.log("ok   Bob types in a table's cell, Ann sets a step's time, a cell's number and a bar's; both see them");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  for (const viewport of [WIDE, NARROW]) {
    await looks(viewport, pictures);
    await talks(viewport, pictures);
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: steps, rows and the lines of a card moved, written in and commented on by two people");
}

const FIELD = `document.querySelector(".asking .box:not([hidden]) textarea")`;
/** The comments of a step, a table's row, a bar and an amount, open at one width, and a reply being written while Bob moves the rows. */
async function talks(viewport: typeof WIDE, pictures: string): Promise<void> {
  const surface = await openSurface([...BLOCKS.slice(0, 5), ...wideTable("w"), ...BLOCKS.slice(9, 16)], viewport);
  try {
    const { browser } = surface;
    const name = String(viewport.width);
    const bob = await surface.another("Bob");
    const his = handleOn(bob.browser);
    const under = async (what: string, ref: string, next: string | null) => {
      await browser.wait(`(() => {
        const at = (find) => document.querySelector(find)?.getBoundingClientRect();
        const [row, comments, next] = [at('.about[data-id="${ref}"]'), at(".thread"), ${next === null ? "null" : `at('[data-id="${next}"]')`}];
        return row && comments && comments.top >= row.bottom - 1 && comments.top - row.bottom < 40 && (next === null || next?.top >= comments.bottom - 1);
      })()`);
      console.log(`ok   shared-page#acceptance-item: at ${name} pixels the comments of ${what} are right under it`);
    };
    /** Comments on a row that has no comment yet. */
    const discuss = async (ref: string) => {
      await browser.wait(`${surface.part(ref, ":is(.cm, .bub)")}?.ariaLabel?.startsWith("Comment")`);
      await browser.evaluate(`${surface.part(ref, ":is(.cm, .bub)")}.click()`);
      await browser.wait(`document.activeElement === ${FIELD}`);
      await surface.typeEach("Which one is it?");
      await surface.press("Enter");
      await browser.wait(`document.querySelector(".thread .msg") !== null && ${FIELD} === null`);
    };
    for (const [what, ref, next] of [["a step", "train", "door"], ["a bar", "food", "fun"], ["an amount", "ann", "bob"]] as const) {
      await discuss(ref);
      await under(what, ref, next);
      if (ref === "train") await browser.screenshot(join(pictures, `rows-comments-step-${name}.png`));
      await browser.evaluate(`document.querySelector(".thread .shut").click()`);
      await browser.wait(`document.querySelector(".thread") === null`);
    }

    const widths = () => browser.evaluate<string>(`[...document.querySelectorAll('[data-id="w"] th')].map((one) => Math.round(one.getBoundingClientRect().width)).join(", ")`);
    await discuss("w-1");
    await browser.evaluate(`document.querySelector(".thread .shut").click()`);
    await browser.wait(`document.querySelector(".thread") === null`);
    const before = await widths();
    await browser.evaluate(`${surface.part("w-1", ".bub")}.click()`);
    await under("a row of a wide table", "w-1", "w-2");
    assert.equal(await widths(), before);
    console.log(`ok   its columns are as wide as before: ${before}`);
    await bob.browser.wait(`${bob.part("w-1", ".bub")}?.firstChild.data === "1"`);
    await browser.evaluate(`document.querySelector(".thread .answer").click()`);
    await browser.wait(`document.activeElement === ${FIELD}`);
    await surface.typeEach("Is it near");
    const scrolled = await browser.evaluate<number>(`((one) => { one.scrollLeft = 160; return one.scrollLeft; })(document.querySelector('[data-id="w"] .scroll'))`);
    const [seen, shown] = await browser.evaluate<readonly DOMRect[]>(`[document.querySelector(".thread"), document.querySelector('[data-id="w"] .scroll')].map((one) => one.getBoundingClientRect().toJSON())`);
    assert.ok(seen && shown && seen.left >= shown.left && seen.right <= shown.right && (await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0);
    console.log(`ok   the table scrolled by ${String(scrolled)}: the comments stand from ${String(Math.round(seen.left))} to ${String(Math.round(seen.right))}, in what is seen of it from ${String(Math.round(shown.left))} to ${String(Math.round(shown.right))}, nothing is wider than the page`);
    for (const colors of ["light", "dark"] as const) {
      await browser.colorScheme(colors);
      await browser.screenshot(join(pictures, `rows-comments-table-${name}-${colors}.png`));
    }
    await browser.colorScheme("light");

    await browser.evaluate(`window.left = 0; ${FIELD}.addEventListener("blur", () => { left++; }); ${FIELD}.setSelectionRange(5, 5)`);
    await his.drag("w-3", { above: "w-1" });
    await his.drag("w-1", { below: "w-2" });
    await browser.wait(`[...document.querySelectorAll('[data-id="w"] .b')].map((one) => one.dataset.id).join() === "w-3,w-2,w-1"`);
    await under("the row, last now that Bob moved another and then it", "w-1", null);
    await surface.type(" really");
    const reply = await browser.evaluate(`[document.activeElement === ${FIELD}, left, ${FIELD}.value, ${FIELD}.selectionStart]`);
    assert.deepEqual(reply, [true, 0, "Is it really near", 12]);
    console.log("ok   Ann's reply kept its words and its cursor, and never lost the focus: Is it really| near");
    await browser.screenshot(join(pictures, `rows-comments-moved-${name}.png`));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}

/** The whole surface, with a hand on a row, at one width. */
async function looks(viewport: typeof WIDE, pictures: string): Promise<void> {
  const surface = await openSurface(BLOCKS, viewport);
  try {
    const { browser } = surface;
    const name = String(viewport.width);
    const hers = handleOn(browser);
    assert.ok((await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
    await browser.size({ ...viewport, height: viewport.phone ? 2100 : 1700 });
    for (const ref of ["pack", "costs-2", "food", "ann", "bread"]) await hers.there(ref, true);
    await hers.mouse("mouseMoved", await hers.middle(surface.part("costs-2", ".txt")), 0);
    for (const colors of ["light", "dark"] as const) {
      await browser.colorScheme(colors);
      await browser.screenshot(join(pictures, `rows-${name}-${colors}.png`));
    }
    await hers.lift("train", { below: "door" });
    await browser.screenshot(join(pictures, `rows-dragged-${name}.png`));
    await surface.press("Escape");
    await hers.letGo();
    console.log(`ok   at ${name} pixels every step and row has its handle, and nothing is wider than the page`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
