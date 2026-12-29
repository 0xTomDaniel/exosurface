// The step `range` of demo/surface: Ann, 1100 pixels wide with a mouse, and Bob, 390 wide with a finger, select several blocks of one
// surface of a real Pi Roam server and tag, turn, duplicate and delete them by their menu, each as one act. Then they move several
// together: with the mouse, with the keyboard alone, with a finger, and a line with a heading and its section. Every check is what both pages show.
import assert from "node:assert/strict";
import { join } from "node:path";
import type { BlockBody } from "../editor/blocks.ts";
import { EXO, FIELD } from "../test/asking-hands.ts";
import { insert, plain } from "../test/every-kind.ts";
import { KEEP, keepingOn } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { priorityOn } from "../test/priority-hands.ts";
import { undoingOn } from "../test/undoing-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const LINES = [["bags", "Pack bags"], ["train", "Book the train"], ["door", "Lock the door"], ["keys", "Leave the keys"], ["go", "Go"]] as const;
const ALL = LINES.map(([, words]) => words);
const LEFT = ["Pack bags", "Go"];
const CHOSEN = ["train", "door", "keys"];
const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const SECTIONS = [["food", "Food", heading], ["bread", "Bread", plain], ["milk", "Milk", plain], ["way", "The way", heading], ["ticket", "Buy a ticket", plain]] as const;
const BELOW = SECTIONS.map(([, words]) => words);
const ITEM = (name: string) => `[...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent === ${JSON.stringify(name)})`;

export async function range(pictures: string): Promise<void> {
  const surface = await openSurface(LINES.map(([ref, words]) => insert(ref, plain, { "": words })), WIDE);
  let checks = 0;
  const check = (id: string, what: string) => { console.log(`ok ${String(++checks)} shared-page#${id}: ${what}`); };
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const people = [surface, bob];
    const [hers, his] = [keepingOn(surface.browser), keepingOn(bob.browser)];
    const [hand, finger] = [handleOn(surface.browser), handleOn(bob.browser)];
    const keys = undoingOn(surface.browser);
    const both = async (lines: readonly string[]) => { for (const one of [hers, his]) await one.shows(lines); };
    const revision = async () => (await surface.exo.read()).revision;
    const picture = async (name: string, { browser }: Pick<typeof bob, "browser">) => {
      for (const colors of ["dark", "light"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `range-${name}-${browser === surface.browser ? "1100" : "390"}-${colors}.png`));
      }
    };
    const annSelects = async () => {
      // Else the selection starts at the handle she pressed last.
      await surface.putCaret("go");
      await hers.hold("train", "shift");
      await hers.hold("keys", "shift");
      await hers.chosen(CHOSEN);
      await hand.press("door");
    };
    const bobSelects = async () => {
      await finger.tap("train", "Select more");
      await his.hold("keys", "tap");
      await his.chosen(CHOSEN);
      await finger.tap("door");
    };

    const tags = async (said: string) => { for (const { browser } of people) for (const ref of CHOSEN) await priorityOn(browser).says(ref, said); };
    /** Waits until these lines alone have a box, not ticked. */
    const boxes = async (refs: readonly string[]) => {
      for (const { browser } of people) await browser.wait(`JSON.stringify([...document.querySelectorAll(".sheet .b")].filter((one) => one.querySelector(".ck")?.hidden === false && !one.querySelector(".ck").checked).map((one) => one.dataset.id)) === ${JSON.stringify(JSON.stringify(refs))}`);
    };
    /** One act more, whatever it did to how many. */
    const inOneAct = async (does: () => Promise<void>) => {
      const was = await revision();
      await does();
      assert.equal(await revision(), was + 1);
    };
    const CHOSEN_WORDS = ALL.slice(1, 4);
    const TWICE = ["Pack bags", ...CHOSEN_WORDS, ...CHOSEN_WORDS, "Go"];
    await inOneAct(async () => {
      await annSelects();
      await hand.choose("Priority…");
      await hand.choose("High");
      await tags("High");
      await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ priority }) => priority), [null, "high", "high", "high", null]); });
    });
    await inOneAct(async () => {
      await annSelects();
      await hand.choose("Turn into…");
      await hand.choose("To-do");
      await boxes(CHOSEN);
      await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ type }) => type), ["text", "input", "input", "input", "text"]); });
    });
    await inOneAct(async () => {
      await annSelects();
      await hand.choose("Duplicate");
      await both(TWICE);
      await surface.saved((blocks) => { assert.equal(blocks.size, 8); });
    });
    for (const one of people) await picture("duplicated", one);
    await keys.undo();
    await both(ALL);
    await keys.undo();
    await boxes([]);
    await tags("High");
    await keys.undo();
    await tags("");
    check("acceptance-range-menu", "Ann gives the three a priority, makes them to-dos and duplicates them, each one act for both to see; three Undos take them back one by one");

    await bobSelects();
    await finger.touch(ITEM("Priority…"));
    await finger.touch(ITEM("Low"));
    await tags("Low");
    await undoingOn(bob.browser).undo();
    await tags("");
    await bobSelects();
    await finger.touch(ITEM("Duplicate"));
    await both(TWICE);
    await undoingOn(bob.browser).undo();
    await both(ALL);
    check("acceptance-range-menu", "Bob gives them a priority and duplicates them with a finger, and takes each back");

    const before = await revision();
    await annSelects();
    await picture("menu", surface);
    await hand.choose("Delete");
    await both(LEFT);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["bags", "go"]); });
    assert.equal(await revision(), before + 1);
    check("acceptance-range-delete", "Ann selects three lines of five and presses Delete once: both see only the first and the fifth, and the document has one act more");
    for (const one of people) await picture("deleted", one);
    await keys.undo();
    await both(ALL);
    for (const one of people) await picture("back", one);
    await keys.redo();
    await both(LEFT);
    await keys.undo();
    await both(ALL);
    check("acceptance-range-undo", "one Undo brings the three back in their first order, one Redo deletes them again, for both");

    await bobSelects();
    await picture("menu", bob);
    await finger.touch(`[...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent === "Delete")`);
    await both(LEFT);
    await undoingOn(bob.browser).undo();
    await both(ALL);
    check("acceptance-range-delete", "Bob does the same with a finger, and takes it back");

    // Where the circle stands, with no scrolling: the pictures show the lines too.
    const annPresses = async () => {
      const at = await hand.middle(EXO);
      for (const type of ["mousePressed", "mouseReleased"] as const) await hand.mouse(type, at);
    };
    for (const [person, page, selects, opens, press] of [[surface, hers, annSelects, annPresses, surface.click], [bob, his, bobSelects, () => finger.touch(EXO), bob.tap]] as const) {
      await selects();
      // The first closes their menu.
      await person.press("Escape");
      await opens();
      await person.wait(`document.activeElement === ${FIELD}`);
      await page.chosen(CHOSEN);
      await picture("asking", person);
      await person.press("Escape");
      await person.wait(`!${FIELD}.checkVisibility()`);
      await page.chosen(CHOSEN);
      await press(person.part("go", ".txt"));
      await page.chosen([]);
    }
    check("block-range-pick", "with three lines selected Ann, and Bob with a finger, opens Exo's field: the three stay selected, Escape closes the field alone, and a press into a line ends the selection");

    await hand.press("door");
    await hand.choose(KEEP);
    for (const one of [hers, his]) await one.says("door", "kept");
    const kept = await surface.exo.read();
    await annSelects();
    await hand.choose("Delete");
    await bobSelects();
    await finger.touch(`[...document.querySelectorAll("[role=menuitem]")].find((item) => item.textContent === "Delete")`);
    for (const one of people) {
      await one.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
      await picture("refused", one);
    }
    await both(ALL);
    assert.deepEqual(await surface.exo.read(), kept);
    check("acceptance-range-kept", "with a kept line among the three nothing goes, and each is told why");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  await movingSeveral(pictures, check);
  console.log(`pictures: ${pictures}`);
}

async function movingSeveral(pictures: string, check: (id: string, what: string) => void): Promise<void> {
  const surface = await openSurface([...LINES.map(([ref, words]) => insert(ref, plain, { "": words })), ...SECTIONS.map(([ref, words, body]) => insert(ref, body, { "": words }))], WIDE);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const [hers, his] = [keepingOn(browser), keepingOn(bob.browser)];
    const [hand, finger] = [handleOn(browser), handleOn(bob.browser)];
    const both = async (lines: readonly string[]) => { for (const one of [hers, his]) await one.shows(lines); };
    const picture = async (name: string, on = browser) => {
      for (const colors of ["dark", "light"] as const) {
        await on.colorScheme(colors);
        await on.screenshot(join(pictures, `range-${name}-${on === browser ? "1100" : "390"}-${colors}.png`));
      }
    };
    const moved = ["Pack bags", "Go", "Book the train", "Lock the door", "Leave the keys", ...BELOW];
    const { revision } = await surface.exo.read();
    await hers.hold("train", "shift");
    await hers.hold("keys", "shift");
    await hand.lift("door", { below: "go" });
    assert.deepEqual(await hand.lifted(), CHOSEN);
    await picture("lifted");
    await hand.letGo();
    await both(moved);
    assert.equal((await surface.exo.read()).revision, revision + 1);
    await picture("moved");
    check("acceptance-range-move", "Ann drags three selected lines below the fifth by the handle of one: both see them there in their order, and the document has one act more");
    await undoingOn(browser).undo();
    await both([...ALL, ...BELOW]);
    await undoingOn(browser).redo();
    await both(moved);

    await surface.press("Escape");
    await hers.chosen([]);
    await browser.evaluate(`${hand.handle("train")}.focus()`);
    for (let more = 0; more < 2; more++) await hers.shiftArrow("ArrowDown");
    await hers.chosen(CHOSEN);
    await hand.arrow("ArrowUp");
    await both([...ALL, ...BELOW]);
    for (const [name, lines] of [["Move down", moved], ["Move up", [...ALL, ...BELOW]]] as const) {
      await hers.chosen(CHOSEN);
      await surface.press("Enter");
      await hand.byKeys(surface.press, name);
      await both(lines);
    }
    check("acceptance-range-keys", "with the keyboard alone she selects them and moves them back by the arrow, then down and up again by their menu; they stay selected");

    await finger.tap("train", "Select more");
    await his.hold("keys", "tap");
    await finger.dragByFinger("train", { below: "go" });
    await both(moved);
    await picture("moved", bob.browser);
    await undoingOn(bob.browser).undo();
    await both([...ALL, ...BELOW]);
    check("acceptance-range-move", "Bob drags them with a finger, and takes it back");

    await surface.press("Escape");
    await surface.putCaret("bags");
    await hers.hold("go", "shift");
    await hers.hold("food", "shift");
    await hand.drag("go", { below: "ticket" });
    await both(["Pack bags", "Book the train", "Lock the door", "Leave the keys", "The way", "Buy a ticket", "Go", "Food", "Bread", "Milk"]);
    await picture("heading");
    check("acceptance-range-heading", "a selected line and heading dragged below another section stand there with both lines under the heading");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
