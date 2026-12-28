// The step `undo` of demo/surface: Ann types, splits, drags into columns and removes in one browser while Bob types in another, on one
// surface of a real Pi Roam server; she takes all of it back with Ctrl+Z and does it again.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
import { undoingOn } from "../test/undoing-hands.ts";
import { drawn, same, saved, until } from "../test/writing-live.ts";
import { openSurface, WIDE } from "./surface-page.ts";

const LINES = [["bags", "Pack"], ["train", "Book the train and the hotel"], ["door", "Lock the door"], ["notes", "Bob: "]] as const;

export async function undoing(pictures: string): Promise<void> {
  const surface = await openSurface(LINES.map(([ref, words]) => insert(ref, plain, { "": words })), WIDE);
  try {
    const bob = await surface.another("Bob");
    const [hers, his, keys] = [handleOn(surface.browser), handleOn(bob.browser), undoingOn(surface.browser)];
    let notes = "Bob: ";
    /** Bob types on in his line, whatever Ann does. */
    const bobTypes = async (words: string) => {
      await bob.typeEach(words);
      notes += words;
    };
    const both = async (what: string, words: readonly string[]) => {
      const all = [...words, notes];
      const story = async () => JSON.stringify([await drawn(surface), await drawn(bob), await saved(surface)]);
      for (const one of [surface, bob]) await until(what, async () => same(await drawn(one), all), story);
      await until(`${what}, saved`, async () => same((await saved(surface)).filter((one) => one), all), story);
      console.log(`ok   ${what}; both see: ${all.join(" | ")}`);
    };
    const columns = async (are: boolean) => {
      for (const one of [hers, his]) await (are ? one.beside("train", "door") : one.full("train"));
    };
    await bob.putCaret("notes");
    await surface.putCaret("bags");
    await surface.typeEach(" bags");
    await bobTypes("one ");
    await both("Ann types a word", ["Pack bags", "Book the train and the hotel", "Lock the door"]);
    await surface.putCaret("train", 14);
    await surface.press("Enter");
    await bobTypes("two ");
    const split = ["Pack bags", "Book the train", " and the hotel", "Lock the door"];
    await both("she splits a line", split);
    await hers.drag("door", { rightOf: "train" });
    await columns(true);
    await bobTypes("three ");
    const beside = ["Pack bags", "Book the train", "Lock the door", " and the hotel"];
    await both("she drags a line into columns", beside);
    await surface.browser.screenshot(join(pictures, "undo-done.png"));
    // By the key: the columns' own handle, shown under the mouse, may lie over this one.
    await hers.key("bags", "Enter");
    await hers.choose("Delete");
    await bobTypes("four ");
    await both("she removes a line", beside.slice(1));

    await keys.undo();
    await bobTypes("five ");
    await both("Ctrl+Z: the removed line is back", beside);
    await keys.undo();
    await columns(false);
    await both("Ctrl+Z: the columns are closed, each line where it was", split);
    await keys.undo();
    await both("Ctrl+Z: the line is whole", ["Pack bags", "Book the train and the hotel", "Lock the door"]);
    await keys.undo();
    await both("Ctrl+Z: her word is gone, and nothing of Bob's", ["Pack", "Book the train and the hotel", "Lock the door"]);
    await surface.browser.screenshot(join(pictures, "undo-back.png"));

    await keys.redo();
    await bobTypes("six");
    await both("Shift+Ctrl+Z: her word is there", ["Pack bags", "Book the train and the hotel", "Lock the door"]);
    await keys.redo();
    await both("Shift+Ctrl+Z: the line is split", split);
    await keys.redo();
    await columns(true);
    await both("Shift+Ctrl+Z: the columns", beside);
    await keys.redo();
    await both("Shift+Ctrl+Z: the line is removed", beside.slice(1));
    assert.equal(await bob.caret(), `notes: ${notes}|`);
    console.log("ok   Bob's cursor stayed where he types");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: shared-page#acceptance-undo: all of it taken back and done again, one act at a time");
}
