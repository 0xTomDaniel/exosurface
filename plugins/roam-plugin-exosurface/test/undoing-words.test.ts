// Ctrl+Z on a surface while Exo's words come in as if typed: the person's own go, and none of Exo's.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { holdBackAfter, letGo } from "../demo/surface-page.ts";
import type { Insert } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { oneServer } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { seenOf, seenUntil, watch } from "./words-seen.ts";
import { line, skip } from "./writing-live.ts";

const openSurface = await oneServer();
const PARAGRAPH = "The tram goes up the hill to the castle every ten minutes, and the view is best in the evening. ".repeat(9).trim();
const OLD = "The castle opens at nine", NEW = `The castle opens at ten. ${PARAGRAPH}`;
const COMING = "window.seen.length > 3";

async function castle(t: TestContext, ...others: readonly Insert[]) {
  const page = await openSurface([line("castle", OLD), line("bags", "Pack"), ...others]);
  t.after(() => page.close());
  await page.browser.wait(`${page.part("castle", ".txt")}.contentEditable === "plaintext-only"`);
  return {
    ...page, ...undoingOn(page.browser),
    /** Exo puts `words` in place of the line's last word. */
    exoWrites: async (words = NEW.slice(20)) => {
      await watch(page.browser, "castle");
      assert.ok((await page.exo.act({ do: "text", ref: "castle", old: "nine", new: words })).ok);
    },
    /** How much of the line is seen; all of it is there for a screen reader. */
    isComing: async (now: string) => { assert.notEqual(await page.browser.evaluate(seenOf("castle")), now, "Exo's words were still coming"); },
    /** These are the words of both lines, seen and saved. */
    both: async (words: string, bags: string) => {
      await page.browser.wait(`(${seenOf("castle")}) === ${JSON.stringify(words)} && (${seenOf("bags")}) === ${JSON.stringify(bags)}`);
      await page.saved((blocks) => { assert.deepEqual(["castle", "bags"].map((ref) => blocks.get(ref)?.words[""]), [words, bags]); });
      await page.browser.wait(`(${seenOf("castle")}) === ${JSON.stringify(words)}`);
      assert.deepEqual(page.errors(), []);
    },
  };
}

void it("Ctrl+Z in another line while Exo's words still come takes back what she typed there; Exo's go on coming, letter after letter, and stay", { skip }, async (t) => {
  const page = await castle(t);
  await page.putCaret("bags");
  await page.typeEach(" light");
  await page.exoWrites();
  await page.browser.wait(COMING);
  await page.undo();
  await page.says("bags", "Pack");
  await page.isComing(NEW);
  const seen = await seenUntil(page.browser, NEW);
  const lengths = seen.slice(1).map(({ eye }) => eye.length);
  assert.ok(seen.slice(1).every(({ eye }) => NEW.startsWith(eye)) && lengths.every((length, n) => length > (lengths[n - 1] ?? 0)), `letter after letter: ${lengths.join()}`);
  // Nothing of hers is left.
  await page.undo();
  await page.both(NEW, "Pack");
  await page.redo();
  await page.both(NEW, "Pack light");
});

void it("Ctrl+Z takes back what she typed in a line before Exo wrote on in it, while Exo's words there still come, and all of Exo's are there at once", { skip }, async (t) => {
  const page = await castle(t);
  await page.putCaret("castle", 3);
  await page.typeEach(" old");
  await page.putCaret("bags");
  await page.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], "The old castle opens at nine"); });
  await page.exoWrites();
  await page.browser.wait(COMING);
  await page.isComing(`The old${NEW.slice(3)}`);
  await page.undo();
  await page.browser.wait(`(${seenOf("castle")}) === ${JSON.stringify(NEW)}`);
  assert.equal(await page.caret(), `castle: The|${NEW.slice(3)}`);
  await page.both(NEW, "Pack");
  await page.redo();
  await page.both(`The old${NEW.slice(3)}`, "Pack");
});

for (const isHeld of [false, true])
  void it(`Ctrl+Z after letters typed beside Exo's words that ${isHeld ? "are held back, as the page does not know yet whose they are," : "still come"} takes those letters alone`, { skip }, async (t) => {
    const page = await castle(t);
    // A few words: see `holdBackAfter`.
    const words = isHeld ? "ten. The tram is free." : NEW.slice(20);
    const now = `The castle opens at ${words}`;
    if (isHeld) await holdBackAfter(page.browser, "The tram");
    await page.exoWrites(words);
    await page.browser.wait(isHeld ? "window.letGo" : COMING);
    await page.isComing(now);
    await page.putCaret("castle", 3);
    await page.typeEach(" old");
    assert.equal(await page.browser.evaluate(seenOf("castle")), `The old${now.slice(3)}`);
    await page.undo();
    await page.browser.wait(`(${seenOf("castle")}) === ${JSON.stringify(now)}`);
    assert.equal(await page.caret(), `castle: The|${now.slice(3)}`);
    if (isHeld) await letGo(page.browser);
    await page.both(now, "Pack");
    await page.redo();
    await page.both(`The old${now.slice(3)}`, "Pack");
  });

void it("lines of Exo's that she cleared come back whole with Ctrl+Z, not as if Exo wrote them now", { skip }, async (t) => {
  const page = await castle(t, line("tram", PARAGRAPH));
  await page.browser.wait(`${page.part("tram", ".txt")}.contentEditable === "plaintext-only"`);
  await keepingOn(page.browser).bar("Clear all but kept");
  await page.browser.wait(`${page.part("tram", ".txt")} === null`);
  await watch(page.browser, "tram");
  await page.undo();
  const seen = await seenUntil(page.browser, PARAGRAPH);
  assert.deepEqual(seen.map(({ eye }) => eye.length), [PARAGRAPH.length]);
  await page.both(OLD, "Pack");
});
