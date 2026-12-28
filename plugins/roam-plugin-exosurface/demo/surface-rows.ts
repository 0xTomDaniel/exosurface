// The step `rows` of demo/surface: Ann and Bob move, write in and comment on the steps of a timeline, the rows of a table, of bars and
// of a list of amounts, and the lines of a card, in two browsers on one surface of a real Pi Roam server. Then each is pictured at
// both widths, in light and dark.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { BlockBody } from "../editor/blocks.ts";
import { drawing, insert, plain, rowOf, table } from "../test/every-kind.ts";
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
    await surface.browser.wait(`document.activeElement === document.querySelector(".thread textarea")`);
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
  for (const viewport of [WIDE, NARROW]) await looks(viewport, pictures);
  console.log(`pictures: ${pictures}`);
  console.log("ok: steps, rows and the lines of a card moved, written in and commented on by two people");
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
