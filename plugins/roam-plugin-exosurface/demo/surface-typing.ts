// The step `typing` of demo/surface: two people type in one line, Pi Roam restarts, one person types on
// while five new builds are drawn, and the time a letter takes on a surface of 200 and of 800 blocks is printed.
import assert from "node:assert/strict";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { insert, plain } from "../test/every-kind.ts";
import { editable } from "../test/applied-again.ts";
import { typedThroughBuilds } from "../test/typed-through-builds.ts";
import { openSurface } from "./surface-page.ts";

/** Two people type in one line, Pi Roam restarts, new builds are drawn, and the time a letter takes at two sizes is printed. */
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
    const anew = await surface.openedAnew();
    await anew.says("b1", both);
    console.log(`after a restart of Pi Roam the page shows: "${(await anew.lines())[0]?.words ?? ""}"`);
    console.log("ok shared-page#acceptance-two-type: one typed at the start of the line while the other typed at its end, and both see both words");
  } finally {
    await surface.close();
  }
  await throughBuilds();
  for (const count of [200, 800]) {
    console.log(`${String(count)} blocks, a sentence in the middle, ms a letter keeps the page busy, middle and longest: ${await onSurface(count)}`);
    if (count === 200) console.log("ok shared-page#acceptance-large-page: 200 blocks, a sentence in the middle: each letter shows as it is typed, and the cursor stays in the line");
  }
  await captioned();
  console.log("ok: both people's words, after a restart too");
}

/** One types a letter every 50 ms while five new builds of the page are drawn. */
async function throughBuilds(): Promise<void> {
  const plugins = await editable();
  try {
    const surface = await openSurface([insert("b1", plain, { "": "pack bags, then go" })], undefined, plugins.folder);
    try {
      await surface.putCaret("b1", 9);
      const typed = await typedThroughBuilds(surface, plugins, 5);
      let words = "";
      await surface.saved((blocks) => {
        words = blocks.get("b1")?.words[""] ?? "";
        assert.equal(words, `pack bags${typed}, then go`);
      }).finally(() => { console.log(`five new builds drawn while a person types: ${String(typed.length)} letters typed, ${String(words.length - "pack bags, then go".length)} saved`); });
      console.log("ok #534: every letter typed through five builds is in its line once and in order");
    } finally {
      await surface.close();
    }
  } finally {
    await plugins.remove();
  }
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
      const typed = ${JSON.stringify(SENTENCE)}.slice(0, took.length);
      if (!one.textContent.endsWith(typed) || document.activeElement !== one || getSelection().focusOffset !== getSelection().focusNode.length) throw new Error("not shown, or the cursor is elsewhere, after: " + typed);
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

/** The caption of a chart is edited, and then a comment opened on it. */
async function captioned(): Promise<void> {
  const way = (ref: string, name: string, number: number) => insert(ref, { type: "item", text: true, value: { fields: { n: { number, unit: "min" } } } }, { "": name }, "ways");
  const surface = await openSurface([
    insert("ways", { type: "items", text: true, value: { show: "bars", fields: [{ id: "n", holds: "number" }] } }, { "": "Ways there", names: "Way", "field:n": "Time" }),
    way("walk", "Walk", 10), way("tram", "Tram", 5), insert("last", plain, { "": "Go" }),
  ]);
  try {
    await surface.putCaret("ways", 5);
    await surface.typeEach("to get ");
    await surface.browser.evaluate(`document.querySelector('.b[data-id="ways"] .marks .cm').click()`);
    await surface.wait(`document.querySelector(".asking .box:not([hidden]) textarea") !== null`);
    await surface.typeEach("Is that so?");
    await surface.press("Enter");
    await surface.wait(`document.querySelector(".thread .msg") !== null`);
    await surface.says("ways", "Ways to get there");
    const [chart, isBelow] = await surface.browser.evaluate<readonly [string, boolean]>(`[${surface.part("ways", ".viz")}.textContent, document.querySelector(".thread").getBoundingClientRect().top >= ${surface.part("ways", ".viz")}.getBoundingClientRect().bottom]`);
    assert.deepEqual([chart, isBelow], ["Walk10 minTram5 min", true]);
    console.log("ok shared-page#acceptance-drawing-caption: the chart shows its values with the new caption, the discussion below it");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
