// The step `writing` of demo/surface: Enter, Backspace, a slash, a marker and a paste, each with the letters typed right after
// it, and the slash list pictured at both widths, in light and dark.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { handleOn } from "../test/moving-hands.ts";
import { limited } from "./limits.ts";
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
      await bob.wait(`JSON.stringify([...document.querySelectorAll(".sheet .b")].filter((one) => one.checkVisibility({ checkOpacity: true })).map((one) => one.querySelector(".txt").textContent)) === ${JSON.stringify(JSON.stringify(words))}`);
      const now = await blocks();
      if (kinds) assert.deepEqual(now.map((one) => one.slice(0, one.indexOf(" "))), kinds, what);
      console.log(`${what}: ${now.join(", ")}`);
    };
    // Nobody typed for a moment on a new surface: Exo's input opens by itself. Closed, it gives the cursor back to the line.
    await surface.wait(`document.activeElement?.matches('textarea[aria-label="Ask Exo"]')`);
    await surface.press("Escape");
    await surface.wait(`document.activeElement?.matches(".sheet .txt")`);
    await surface.typeEach("Pack bags and shoes");
    await check("letters on a blank surface", ["Pack bags and shoes"]);
    const [first] = await surface.lines();
    await surface.putCaret(first?.ref ?? "", 9);
    await surface.press("Enter");
    await surface.typeEach("Clean");
    await check("Enter inside the line, typed on at once", ["Pack bags", "Clean and shoes"]);
    for (let times = 0; times < 6; times++) await surface.press("Backspace");
    await check("Backspace joins it again", ["Pack bags and shoes"]);
    for (const one of [surface, bob]) assert.doesNotMatch(await one.browser.evaluate<string>(`document.querySelector(".exo-bar").textContent`), /Removed/);
    await surface.putCaret(first?.ref ?? "");
    await surface.press("Enter");
    await surface.typeEach("/head");
    await surface.press("ArrowDown");
    const offered = `[...document.querySelectorAll('[role="option"]')].filter((one) => one.checkVisibility()).map((one) => [one.textContent, one.ariaSelected])`;
    assert.deepEqual(await surface.browser.evaluate(offered), [["Big heading", "false"], ["Heading", "true"]], "the list as she picks");
    await surface.press("Enter");
    await surface.typeEach("Plan");
    await check("a slash and a heading picked", ["Pack bags and shoes", "Plan"], ["plain", "heading"]);
    const [line, heading] = await surface.lines();
    assert.deepEqual([line?.type, heading?.type, heading?.words], ["text", "h2", "Plan"], "drawn as a heading");
    assert.ok(Number.parseFloat(heading?.size ?? "") > Number.parseFloat(line?.size ?? ""), "in larger letters than a line");
    assert.equal(await surface.caret(), `${heading?.ref ?? ""}: Plan|`);
    console.log("ok shared-page#acceptance-insert: a slash in the empty line, a heading picked: the line is that heading, with the cursor in it");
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
    // A line she does remove comes to the list, so the list had time for the joined one too.
    const milk = (await surface.lines()).find(({ words }) => words === "milk");
    await limited("Delete in the line's menu", async () => {
      await handleOn(surface.browser).press(milk?.ref ?? "");
      await handleOn(surface.browser).choose("Delete");
    }, surface, 60_000);
    await check("one line deleted by its menu", ["Pack bags and shoes", "Plan", "Book it", "jam", "bread and butter"]);
    for (const one of [surface, bob]) {
      const button = `[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent.startsWith("Removed"))`;
      await one.wait(button);
      assert.equal(await one.browser.evaluate(`${button}.textContent`), "Removed 1");
      await one.click(button);
      const listed = `[...document.querySelectorAll('[aria-label="Removed blocks"] .open > span')].map((one) => one.textContent)`;
      await one.wait(`${listed}.length > 0`);
      assert.deepEqual(await one.browser.evaluate(listed), ["milk"]);
    }
    console.log("ok shared-page#acceptance-line-edit: the line split and joined is whole again, and Removed lists the removed line alone, nothing of the join");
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
