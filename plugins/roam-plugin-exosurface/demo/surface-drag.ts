// The step `drag` of demo/surface: Ann, 1100 pixels wide, and Bob in a window 390 wide, each with a mouse, drag from the empty space
// beside the lines of one surface of a real Pi Roam server: over three of five lines, either way, and back to two; they delete the
// three with one key, undo it, are refused with a kept line among them, and move them by a handle. Then they drag over the words of the
// same lines, either way, copy them, delete them, cut them and type over them, each undone once, are refused with a kept line between,
// move their blocks, and type again after letting go outside the window. Every check is what both pages show.
import assert from "node:assert/strict";
import { join } from "node:path";
import { EXO, FIELD } from "../test/asking-hands.ts";
import { dragOverOn, REACH } from "../test/drag-over-hands.ts";
import { dragWordsOn } from "../test/drag-words-hands.ts";
import { insert, plain } from "../test/every-kind.ts";
import { KEEP, keepingOn, STOP } from "../test/keeping-hands.ts";
import { handleOn } from "../test/moving-hands.ts";
import { undoingOn } from "../test/undoing-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const LINES = [["bags", "Pack bags"], ["train", "Book the train"], ["door", "Lock the door"], ["keys", "Leave the keys"], ["go", "Go"]] as const;
const ALL = LINES.map(([, words]) => words);
const LEFT = ["Pack bags", "Go"];
const OUT = ["Pack bags", "Book  the keys", "Go"];
const MOVED = ["Pack bags", "Go", "Book the train", "Lock the door", "Leave the keys"];
const CHOSEN = ["train", "door", "keys"];
/** Whether the page says that kept blocks stay. */
const REFUSES = `document.querySelector(".exo-editor").innerText.includes("Kept blocks can't be removed. Choose “Stop keeping” first.")`;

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
      /** The page says of this very act why nothing goes: it did not say so before, and is loaded anew after it, for what comes next. */
      const refused = async (act: () => Promise<void>, what?: string) => {
        assert.equal(await browser.evaluate(REFUSES), false);
        await act();
        await person.wait(REFUSES);
        await both(ALL);
        if (what !== undefined) await picture(what);
        await browser.reload();
        await person.wait(`${person.part("go", ".txt")}?.contentEditable === "plaintext-only"`);
        await page.says("door", "kept");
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
      await refused(() => person.press("Delete"), "refused");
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

      const words = dragWordsOn(browser);
      const selected = async (said: string) => { await person.wait(`String(getSelection()).replace(/\\n+/g, "\\n") === ${JSON.stringify(said)}`); };
      // Undo puts the cursor in the first line it brought back.
      await person.wait(`document.activeElement === ${person.part("train", ".txt")}`);
      for (const [from, to] of [[["train", 5], ["keys", 5]], [["keys", 5], ["train", 5]]] as const) {
        await words.over([from, to]);
        await selected("the train\nLock the door\nLeave");
        await page.chosen(CHOSEN);
        await words.letGo();
        await selected("the train\nLock the door\nLeave");
        if (from[0] === "train") await picture("words");
        await words.copy();
        await person.click(EXO);
        await person.wait(`document.activeElement === ${FIELD}`);
        await words.paste();
        await person.wait(`${FIELD}.value === ${JSON.stringify("the train\nLock the door\nLeave")}`);
        await browser.evaluate(`${FIELD}.select()`);
        await person.press("Backspace");
        await person.press("Escape");
        await person.click(person.part("go", ".txt"));
        await page.chosen([]);
      }
      check("acceptance-drag-scope", `${name} drags from the middle of the second line's words to the middle of the fourth's, and the other way: exactly the words between are selected, and the margin shows the three lines`);
      check("acceptance-drag-copy", "copied and pasted in Exo's field they are the end of the second line, the third, and the start of the fourth");
      await words.over([["train", 5], ["keys", 5], ["door", 4]]);
      await page.chosen(["train", "door"]);
      await words.goes("train", 8);
      await selected("the");
      await page.chosen([]);
      await words.letGo();
      assert.equal(await words.switched(), false);
      check("acceptance-drag-scope", "turned back to the third line two are shown, and back in the second its words alone and no line");

      // A press on selected words would drag those.
      await person.click(person.part("go", ".txt"));
      for (const [how, takesOut] of [["Delete", () => person.press("Delete")], ["Backspace", () => person.press("Backspace")], ["Cut", words.cut]] as const) {
        await words.selects(how === "Backspace" ? [["keys", 5], ["train", 5]] : [["train", 5], ["keys", 5]]);
        const { revision: whole } = await surface.exo.read();
        await takesOut();
        await both(OUT);
        await order(["bags", "train", "go"]);
        assert.equal((await surface.exo.read()).revision, whole + 1);
        if (how === "Delete") await picture("words-out");
        if (how === "Cut") {
          await person.click(EXO);
          await person.wait(`document.activeElement === ${FIELD}`);
          await words.paste();
          await person.wait(`${FIELD}.value === ${JSON.stringify("the train\nLock the door\nLeave")}`);
          await browser.evaluate(`${FIELD}.select()`);
          await person.press("Backspace");
          await person.press("Escape");
          await person.click(person.part("go", ".txt"));
        }
        await keys.undo();
        await both(ALL);
        await order(before);
        check("acceptance-drag-words-delete", `${how} takes out exactly the selected words, for both people as one act: the start of the second line and the end of the fourth are one line, the third is gone${how === "Cut" ? ", the clipboard has the words" : ""}, and one Undo brings all back`);
      }

      await words.selects([["train", 5], ["keys", 5]]);
      for (const letter of "a car,") await words.letter(letter);
      await both(["Pack bags", "Book a car, the keys", "Go"]);
      await picture("words-typed");
      await keys.undo();
      await both(ALL);
      await order(before);
      check("acceptance-drag-words-undo", "words typed over the selection stand where it was, and one Undo brings the five lines back for both");

      await hand.press("door");
      await hand.choose(KEEP);
      await page.says("door", "kept");
      const { revision: held } = await surface.exo.read();
      for (const [takesOut, what] of [[() => person.press("Delete")], [words.cut], [() => words.letter("x"), "words-refused"]] as const) {
        await words.selects([["train", 5], ["keys", 5]]);
        await refused(takesOut, what);
      }
      assert.equal((await surface.exo.read()).revision, held);
      await hand.press("door");
      await hand.choose(STOP);
      await page.says("door", "");
      check("acceptance-drag-words-kept", "with the third line kept, Delete, Cut and a letter change nothing for anybody, and the surface says why");

      await person.click(person.part("go", ".txt"));
      await words.selects([["train", 5], ["keys", 5]]);
      await hand.lift("door", { below: "go" });
      await hand.letGo();
      await both(MOVED);
      await order(["bags", "go", ...CHOSEN]);
      await page.chosen(CHOSEN);
      await picture("words-moved");
      await keys.undo();
      await both(ALL);
      await order(before);
      await person.wait(`document.activeElement === ${person.part("train", ".txt")}`);
      check("acceptance-drag-words-move", "the handle of one of them moves the whole three below the fifth, for both; one Undo brings them back");

      await words.over([["train", 5], ["keys", 5]]);
      // The button came up outside the window: the page hears of it by the next move.
      await hand.mouse("mouseMoved", await words.point("go", 1), 0);
      await person.click(person.part("bags", ".txt"));
      await person.putCaret("bags");
      await person.typeEach("!");
      await both(["Pack bags!", ...ALL.slice(1)]);
      await person.press("Backspace");
      await both(ALL);
      check("acceptance-drag-types-again", "after a drag let go outside the window the first line takes what is typed, and the others have their words");
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  console.log(`pictures: ${pictures}`);
}
