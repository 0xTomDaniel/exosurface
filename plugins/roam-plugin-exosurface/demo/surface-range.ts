// The step `range` of demo/surface: Ann, 1100 pixels wide with a mouse, and Bob, 390 wide with a finger, select several blocks of one
// surface of a real Pi Roam server and delete them by one press in their menu. Every check is what both pages show.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { KEEP, keepingOn } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { undoingOn } from "../test/undoing-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const LINES = [["bags", "Pack bags"], ["train", "Book the train"], ["door", "Lock the door"], ["keys", "Leave the keys"], ["go", "Go"]] as const;
const ALL = LINES.map(([, words]) => words);
const LEFT = ["Pack bags", "Go"];
const CHOSEN = ["train", "door", "keys"];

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
  console.log(`pictures: ${pictures}`);
}
