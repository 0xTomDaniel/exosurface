// The step `typing` of demo/surface: two people type in one line, Pi Roam restarts, and the time a letter takes on a surface of
// 200 and of 800 blocks is printed.
import assert from "node:assert/strict";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { openSurface } from "./surface-page.ts";

/** Two people type in one line, Pi Roam restarts, and the time a letter takes at two sizes is printed. */
export async function typing(): Promise<void> {
  const surface = await openSurface([insert("b1", plain, { "": "pack bags" })]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("b1", 0);
    await bob.putCaret("b1");
    await Promise.all([surface.typeEach("First "), bob.typeEach(" tonight")]);
    const both = "First pack bags tonight";
    await Promise.all([surface.says("b1", both), bob.says("b1", both)]);
    console.log(`both pages show: "${both}"; the cursors: ${await surface.caret()} and ${await bob.caret()}`);
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], both); });
    await surface.restarted();
    await surface.page.browser.reload();
    await surface.says("b1", both);
    console.log(`after a restart of Pi Roam the page shows: "${(await surface.lines())[0]?.words ?? ""}"`);
  } finally {
    await surface.close();
  }
  for (const count of [200, 800]) {
    console.log(`${String(count)} blocks, a sentence in the middle, ms a letter keeps the page busy, middle and longest: ${await onSurface(count)}`);
  }
  console.log("ok: both people's words, after a restart too");
}

const SENTENCE = "We leave at nine and eat on the train.";
/** Types the sentence at the end of a line, with the layout each letter causes, and gives the middle and the longest time. */
const timed = async (browser: Browser, line: string): Promise<string> => {
  const took = await browser.evaluate<readonly number[]>(`(async () => {
    const one = ${line}, took = [];
    one.scrollIntoView({ block: "center" });
    one.focus();
    getSelection().selectAllChildren(one);
    getSelection().collapseToEnd();
    for (const letter of ${JSON.stringify(SENTENCE)}) {
      await new Promise((done) => setTimeout(done, 60));
      const start = performance.now();
      document.execCommand("insertText", false, letter);
      one.getBoundingClientRect();
      took.push(performance.now() - start);
    }
    if (!one.textContent.endsWith(${JSON.stringify(SENTENCE)}) || document.activeElement !== one) throw new Error("the sentence is not in the line: " + one.textContent);
    return took;
  })()`);
  const sorted = took.toSorted((one, other) => one - other);
  return `${(sorted[Math.floor(sorted.length / 2)] ?? 0).toFixed(1)} and ${(sorted.at(-1) ?? 0).toFixed(1)}`;
};
async function onSurface(count: number): Promise<string> {
  const surface = await openSurface(Array.from({ length: count }, (_, n) => insert(`l${String(n)}`, plain, { "": `Line ${String(n)}. ` })));
  try {
    const middle = `l${String(count / 2)}`;
    await surface.browser.evaluate(`${surface.part(middle, ".txt")}.scrollIntoView({ block: "center" })`);
    await surface.putCaret(middle);
    return await timed(surface.browser, surface.part(middle, ".txt"));
  } finally {
    await surface.close();
  }
}
