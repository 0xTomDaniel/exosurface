// The step `drag` of demo/surface: Ann, 1100 pixels wide, and Bob in a window 390 wide, each with a mouse, drag from the empty space
// beside the lines of one surface of a real Pi Roam server: over three of five lines, either way, and back to two; they delete the
// three with one key, undo it, are refused with a kept line among them, and move them by a handle. Every check is what both pages show.
import assert from "node:assert/strict";
import { join } from "node:path";
import { dragOverOn, REACH } from "../test/drag-over-hands.ts";
import { insert, plain } from "../test/every-kind.ts";
import { KEEP, keepingOn, STOP } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { undoingOn } from "../test/undoing-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const LINES = [["bags", "Pack bags"], ["train", "Book the train"], ["door", "Lock the door"], ["keys", "Leave the keys"], ["go", "Go"]] as const;
const ALL = LINES.map(([, words]) => words);
const LEFT = ["Pack bags", "Go"];
const MOVED = ["Pack bags", "Go", "Book the train", "Lock the door", "Leave the keys"];
const CHOSEN = ["train", "door", "keys"];

export async function drag(pictures: string): Promise<void> {
  const surface = await openSurface(LINES.map(([ref, words]) => insert(ref, plain, { "": words })), WIDE);
  let checks = 0;
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size({ ...NARROW, phone: false });
    const both = async (lines: readonly string[]) => { for (const { browser } of [surface, bob]) await keepingOn(browser).shows(lines); };
    const order = async (refs: readonly string[]) => { await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], refs); }); };
    const before = LINES.map(([ref]) => ref);
    for (const [name, width, person] of [["Ann", "1100", surface], ["Bob", "390", bob]] as const) {
      const { browser } = person;
      const [page, hand, mouse, keys] = [keepingOn(browser), handleOn(browser), dragOverOn(browser), undoingOn(browser)];
      const check = (id: string, what: string) => { console.log(`ok ${String(++checks)} shared-page#${id}: at ${width}, ${what}`); };
      const picture = async (what: string) => {
        for (const colors of ["dark", "light"] as const) {
          await browser.colorScheme(colors);
          await browser.screenshot(join(pictures, `drag-${what}-${width}-${colors}.png`));
        }
      };
      const { revision } = await surface.exo.read();
      for (const refs of [["train", "keys"], ["keys", "train"]]) {
        await mouse.over(refs);
        await page.chosen(CHOSEN);
        if (refs[0] === "train") await picture("over");
        await mouse.letGo();
        await page.chosen(CHOSEN);
        assert.equal(await browser.evaluate(`${REACH} === null`), true);
        await person.press("Escape");
        await page.chosen([]);
      }
      assert.equal((await surface.exo.read()).revision, revision);
      check("acceptance-drag-blocks", `${name} drags from beside the second line to beside the fourth, and the other way: exactly the three are selected and stay so, nothing moved, and Escape ends it`);

      for (const [refs, left] of [[["train", "keys", "door"], ["train", "door"]], [["keys", "train", "door"], ["door", "keys"]]] as const) {
        await mouse.over(refs);
        await page.chosen(left);
        if (refs[0] === "train") await picture("back");
        await mouse.letGo();
        await page.chosen(left);
      }
      check("acceptance-drag-back", "turned back to the third line before letting go, two stay selected, and in reverse");

      await person.putCaret("door", 4);
      await mouse.selects(["keys", "train"]);
      await picture("selected");
      await person.press("Delete");
      await both(LEFT);
      await order(["bags", "go"]);
      assert.equal((await surface.exo.read()).revision, revision + 1);
      await picture("deleted");
      await keys.undo();
      await both(ALL);
      await order(before);
      check("acceptance-drag-delete", "the Delete key takes the three away for both people as one act, though the cursor was in one of them, and one Undo brings them back");

      await hand.press("door");
      await hand.choose(KEEP);
      await page.says("door", "kept");
      await mouse.selects(["train", "keys"]);
      await person.press("Delete");
      await person.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
      await both(ALL);
      await picture("refused");
      await hand.press("door");
      await hand.choose(STOP);
      await page.says("door", "");
      check("acceptance-drag-delete", "with a kept line among the three nothing goes, and the surface says why");

      await mouse.selects(["train", "keys"]);
      await hand.lift("door", { below: "go" });
      assert.deepEqual(await hand.lifted(), CHOSEN);
      await hand.letGo();
      await both(MOVED);
      await order(["bags", "go", ...CHOSEN]);
      await page.chosen(CHOSEN);
      await picture("moved");
      await keys.undo();
      await both(ALL);
      await order(before);
      check("acceptance-drag-move", "the handle of one of the three moves them all below the fifth, in their order, for both; one Undo brings them back");
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  console.log(`pictures: ${pictures}`);
}
