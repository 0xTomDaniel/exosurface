// The step `writing` of demo/surface: Enter, Backspace, a slash, a marker and a paste, each with the letters typed right after
// it, and the slash list pictured at both widths, in light and dark.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

/** Ann writes on a blank surface that Bob has open too. Each step is checked on her page at once, as saved, and on his. */
export async function writing(pictures: string): Promise<void> {
  const surface = await openSurface([], WIDE);
  try {
    const bob = await surface.another("Bob");
    const kindOf = ({ value }: { readonly value: object }) => ("as" in value ? value.as : "holds" in value ? value.holds : "");
    const blocks = async () => (await surface.exo.read()).blocks.map((block) => `${String(kindOf(block))} "${block.words[""] ?? ""}"`);
    /** What she sees at once, then what is saved, and what Bob sees of it. */
    const check = async (what: string, words: readonly string[], kinds?: readonly string[]) => {
      assert.deepEqual((await surface.lines()).map((line) => line.words), words, `${what}: shown at once`);
      await surface.saved((now) => { assert.deepEqual([...now.values()].map((block) => block.words[""] ?? ""), words, `${what}: saved`); });
      await bob.browser.wait(`JSON.stringify([...document.querySelectorAll(".sheet .b")].filter((one) => one.checkVisibility({ checkOpacity: true })).map((one) => one.querySelector(".txt").textContent)) === ${JSON.stringify(JSON.stringify(words))}`);
      const now = await blocks();
      if (kinds) assert.deepEqual(now.map((one) => one.slice(0, one.indexOf(" "))), kinds, what);
      console.log(`${what}: ${now.join(", ")}`);
    };
    // Nobody typed for a moment on a new surface: Exo's input opens by itself. Closed, it gives the cursor back to the line.
    await surface.browser.wait(`document.activeElement?.matches('textarea[aria-label="Ask Exo"]')`);
    await surface.press("Escape");
    await surface.browser.wait(`document.activeElement?.matches(".sheet .txt")`);
    await surface.typeEach("Pack bags and shoes");
    await check("letters on a blank surface", ["Pack bags and shoes"]);
    const [first] = await surface.lines();
    await surface.putCaret(first?.ref ?? "", 9);
    await surface.press("Enter");
    await surface.typeEach("Clean");
    await check("Enter inside the line, typed on at once", ["Pack bags", "Clean and shoes"]);
    for (let times = 0; times < 6; times++) await surface.press("Backspace");
    await check("Backspace joins it again", ["Pack bags and shoes"]);
    await surface.putCaret(first?.ref ?? "");
    await surface.press("Enter");
    await surface.typeEach("/head");
    await surface.press("ArrowDown");
    await surface.press("Enter");
    await surface.typeEach("Plan");
    await check("a slash and a heading picked", ["Pack bags and shoes", "Plan"], ["plain", "heading"]);
    await surface.press("Enter");
    await surface.typeEach("[] Book it");
    await check("a marker for a to-do", ["Pack bags and shoes", "Plan", "Book it"], ["plain", "heading", "check"]);
    await surface.press("Enter");
    await surface.press("Enter");
    await surface.paste("milk\njam\n\nbread");
    await surface.typeEach(" and butter");
    await check("three lines pasted, typed on at once", ["Pack bags and shoes", "Plan", "Book it", "milk", "jam", "bread and butter"]);
    await bob.browser.reload();
    await check("and all of it after a reload of Bob's page", ["Pack bags and shoes", "Plan", "Book it", "milk", "jam", "bread and butter"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
  for (const viewport of [WIDE, NARROW]) {
    const listed = await openSurface([insert("a", plain, { "": "Pack bags" }), insert("b", plain, { "": "" }), insert("c", plain, { "": "Call Anna" })], viewport);
    try {
      await listed.putCaret("b");
      await listed.typeEach("/");
      for (const colors of ["light", "dark"] as const) {
        await listed.browser.colorScheme(colors);
        await listed.browser.screenshot(join(pictures, `slash-${String(viewport.width)}-${colors}.png`));
      }
      assert.deepEqual(listed.errors(), []);
    } finally {
      await listed.close();
    }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: each act on a line is shown at once, saved once, and there for the other person");
}
