// The demo behind demo/surface-turns told-once, and its surface for the test: a Budget, an Itinerary and a part in it. The person
// finishes a change to one line, and Exo has nothing to add, so all that Exo was told is in the request the model received.
import assert from "node:assert/strict";
import { BLOCKS, dataIn, exo, PRESS, receipts, TOOLS } from "./estimate.ts";
import { changesIn, openItinerary, time } from "./itinerary.ts";
import { limited } from "./limits.ts";
import { watchWords } from "./outside.ts";
import { type Script, wordsOf } from "./scripted-model.ts";

const heading = (ref: string, level: number, words: string) => ({ ref, type: "text", value: { as: "heading", level }, words: { "": words } });
const TRIP = [
  heading("budget", 1, "Budget"),
  ...BLOCKS.slice(1),
  heading("days", 1, "Itinerary"),
  time("museum", "Museum", "10:00"),
  time("tram", "Tram to Belem", "12:00"),
  heading("later", 2, "Maybe later"),
];
/** The trip's outline, as Exo gets it: every section with its heading path. */
export const OUTLINE = [
  { ref: "budget", path: ["Budget"], level: 1 },
  { ref: "days", path: ["Itinerary"], level: 1 },
  { ref: "later", path: ["Itinerary", "Maybe later"], level: 2 },
];

/** Exo draws the trip, answers a press, and has nothing to add to a finished change. */
const nothingToAdd: Script = (request) => {
  const last = request.messages.at(-1);
  if (last?.role !== "user" || PRESS.test(wordsOf(last))) return exo(request);
  if (changesIn(wordsOf(last)).length > 0) return { say: "" };
  return { run: `return await tools.${TOOLS}__insert({ revision: 0, blocks: ${JSON.stringify(TRIP)} });` };
};

/** Opens the trip, changes the Museum's time on the open page and finishes it, once. Gives what Exo got for it, and what the page showed. */
export async function finishOnce() {
  const page = await openItinerary(nothingToAdd);
  try {
    const { browser } = page.page;
    await page.retype("Museum", "11:30");
    await page.savedAs({ museum: "11:30" });
    await watchWords(page);
    await page.finish();
    await receipts(page);
    await page.received(2);
    // Acts reach Exo in order: once a later press is answered, whatever the finish started is a turn before it.
    await page.press();
    await page.total("0");
    const after = page.turns().slice(1);
    const looks = after.filter((words) => !PRESS.test(words));
    assert.equal(after.length - looks.length, 1, "the later press is one turn");
    /** Every state of the page's words from the finish on. */
    const frames = await limited("the words the page showed", async () => {
      // The watch looks once a frame: the answer may be on the page before it has seen it.
      await browser.wait('window.shownWords.at(-1).includes("Total: 0")');
      return browser.evaluate<readonly string[]>("window.shownWords");
    }, page.page);
    return { looks, frames, errors: [...browser.errors, ...page.page.server.errors] };
  } finally {
    await page.close();
  }
}

const count = (words: string, line: string) => words.split("\n").filter((one) => one.trim() === line).length;
/** What of a turn's own words, the time before and the outline the page showed at any moment; none: no screen shows it. */
export const shownOf = (frames: readonly string[]): readonly string[] =>
  frames.flatMap((words) => [
    ...["finished a change", "surface-changes", "surface-start", "10:00"].filter((told) => words.includes(told)),
    ...OUTLINE.flatMap(({ path }) => path.slice(-1)).filter((title) => count(words, title) !== 1).map((title) => `${title}, ${String(count(words, title))} times`),
  ]);
/** The outline in a turn's words. */
export const outlineIn = (words: string): unknown => (dataIn(words, "surface-start") as { readonly index?: unknown } | null)?.index;

export async function toldOnce(): Promise<void> {
  console.log("on the open surface the person types 11:30 over the Museum's 10:00 and finishes the line with Enter, once");
  const { looks, frames } = await finishOnce();
  console.log(`turns Exo received for it: ${String(looks.length)} (counted once a later press was answered)`);
  for (const words of looks) console.log(words);
  assert.equal(looks.length, 1, "one finished change is one turn");
  const [look = ""] = looks;
  const changes = changesIn(look);
  for (const { ref, before, now } of changes) console.log(`the line ${ref}: before ${JSON.stringify(before?.words)}, now ${JSON.stringify(now.words)}`);
  assert.deepEqual(changes.map(({ ref, before, now }) => [ref, before?.words, now.words]), [["museum", { value: "10:00" }, { "": "Museum", value: "11:30" }]]);
  console.log(`the surface's outline: ${JSON.stringify(outlineIn(look))}`);
  assert.deepEqual(outlineIn(look), OUTLINE);
  console.log(`the open page showed of that, in ${String(frames.length)} states from the finish to the answered press: ${shownOf(frames).join(", ") || "nothing"}`);
  assert.deepEqual(shownOf(frames), []);
  console.log("ok: one finished change, told to Exo once, with the line before and after and the outline, and none of it on the page");
}
