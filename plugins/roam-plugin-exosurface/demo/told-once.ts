// The demo behind demo/surface-turns told-once, and what the test shares with it: on an open trip the person finishes a change to
// the tram's line, to which Exo has nothing to add, so all that Exo was told is in the request the model received.
import assert from "node:assert/strict";
import { dataIn, PRESS, receipts } from "./estimate.ts";
import { changesIn, openItinerary, OUTLINE } from "./itinerary.ts";
import { limited } from "./limits.ts";
import { watchWords } from "./outside.ts";

/** Changes the tram's time on the open page and finishes it, once. Gives what Exo got since, but for a later press, and every state of the page's words from the finish on. */
export async function finishOnce(page: Awaited<ReturnType<typeof openItinerary>>) {
  const { browser } = page.page;
  const before = page.turns().length;
  await page.retype("Tram to Belem", "12:30");
  await page.savedAs({ tram: "12:30" });
  await watchWords(page);
  await page.finish();
  await receipts(page);
  await page.received(before + 1);
  // Acts reach Exo in order: once a later press is answered, whatever the finish started is a turn before it.
  await page.press();
  await page.total("0");
  const after = page.turns().slice(before);
  const looks = after.filter((words) => !PRESS.test(words));
  assert.equal(after.length - looks.length, 1, "the later press is one turn");
  const frames = await limited("the words the page showed", async () => {
    // The watch looks once a frame: the answer may be on the page before it has seen it.
    await browser.wait('window.shownWords.at(-1).includes("Total: 0")');
    return browser.evaluate<readonly string[]>("window.shownWords");
  }, page.page);
  return { looks, frames };
}
type Told = Awaited<ReturnType<typeof finishOnce>>;

const count = (words: string, line: string) => words.split("\n").filter((one) => one.trim() === line).length;
/** What of a turn's own words, the time before and the outline the page showed at any moment; none: no screen shows it. */
const shownOf = (frames: readonly string[]): readonly string[] =>
  frames.flatMap((words) => [
    ...["finished a change", "surface-changes", "surface-start", "12:00"].filter((told) => words.includes(told)),
    ...OUTLINE.flatMap(({ path }) => path.slice(-1)).filter((title) => count(words, title) !== 1).map((title) => `${title}, ${String(count(words, title))} times`),
  ]);
/** The outline in a turn's words. */
const outlineIn = (words: string): unknown => (dataIn(words, "surface-start") as { readonly index?: unknown } | null)?.index;

/** The whole criterion: one turn for the change, nothing else told in it, the line before and after, the outline, and none of it on the page. */
export function checkToldOnce({ looks, frames }: Told): void {
  assert.equal(looks.length, 1, "one finished change is one turn");
  const [look = ""] = looks;
  const told = changesIn(look).map(({ ref, how, before, now }) => ({ ref, how, before: before?.words, now: now.words }));
  assert.deepEqual(told.map(({ ref, how }) => [ref, how]), [["tram", "changed"]], "this change is told, and none from before it");
  assert.deepEqual(told.map(({ before }) => before), [{ value: "12:00" }], "the line before");
  assert.deepEqual(told.map(({ now }) => now), [{ "": "Tram to Belem", value: "12:30" }], "the line after");
  assert.deepEqual(outlineIn(look), OUTLINE, "the outline of all sections");
  assert.deepEqual(shownOf(frames), [], "the page shows nothing of what Exo was told");
}

export async function toldOnce(): Promise<void> {
  const page = await openItinerary();
  try {
    console.log("on the open surface the person types 12:30 over the tram's 12:00 and finishes the line with Enter, once");
    const told = await finishOnce(page);
    const { looks, frames } = told;
    console.log(`turns Exo received for it: ${String(looks.length)} (counted once a later press was answered)`);
    for (const words of looks) {
      console.log(words);
      for (const { ref, before, now } of changesIn(words)) console.log(`the line ${ref}: before ${JSON.stringify(before?.words)}, now ${JSON.stringify(now.words)}`);
      console.log(`the surface's outline: ${JSON.stringify(outlineIn(words))}`);
    }
    console.log(`the open page showed of that, in ${String(frames.length)} states from the finish to the answered press: ${shownOf(frames).join(", ") || "nothing"}`);
    checkToldOnce(told);
  } finally {
    await page.close();
  }
  console.log("ok: one finished change, told to Exo once, with the line before and after and the outline, and none of it on the page");
}
