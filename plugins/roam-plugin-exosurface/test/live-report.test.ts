// What the open page says of Exo while it looks at a finished change, on a real Pi Roam server with only the model scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { type Estimate, estimateServer, exo, notTheOwner, openEstimate as open, PRESS } from "../demo/estimate.ts";
import { type Answer, type Script, wordsOf } from "../demo/scripted-model.ts";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { pageClock } from "./page-clock.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const running = skip === false ? await estimateServer() : undefined;
after(() => running?.close());
const openEstimate = (script: Script) => open("light", script, notTheOwner, undefined, running);
// The first page of a server is slow, as is the first of Exo's turns: the first test finds them there.
const first = running && (await openEstimate((request): Answer => (isLook(request) ? { say: "" } : exo(request))));
const LOOKS = "Looking at your change";
// Longer than the pause after a changed field is left (2.5 s).
const LEFT = 3500;
const NOTHING = "Exo looked and had nothing to add.";

const says = ({ page }: Estimate, words: string) => page.browser.wait(`document.querySelector(".exo-bar [role=status]")?.textContent === ${JSON.stringify(words)}`);
/** The live line above the circle; null: there is none. */
const line = ({ page }: Estimate, words: string | null) => page.browser.wait(`(document.querySelector(".asking .doing p")?.textContent ?? null) === ${JSON.stringify(words)}`);
const circle = ({ page }: Estimate, words: string) => page.browser.wait(`document.querySelector(".exo-circle [role=img]")?.ariaLabel === ${JSON.stringify(words)}`);
/** Changes the quantity and puts the caret in another field. */
async function changes(estimate: Estimate, words: string): Promise<void> {
  await estimate.fill("Quantity", words);
  await estimate.page.browser.evaluate(`person.field("Unit price").focus()`);
}

void it("shared-page#acceptance-look-starts, acceptance-look-nothing: says within five seconds that Exo looks, also after a reload, then that it had nothing to add", { skip }, async (t) => {
  assert.ok(first);
  const estimate = first;
  try {
    const free = estimate.model.hold();
    t.after(free);
    await changes(estimate, "6");
    const left = Date.now();
    await line(estimate, LOOKS);
    assert.ok(Date.now() - left < 5000, `${String(Date.now() - left)} ms`);
    await circle(estimate, "Exo is working");
    await estimate.page.browser.reload();
    await line(estimate, LOOKS);
    await circle(estimate, "Exo is working");
    const marked = () => estimate.page.browser.evaluate(`[...document.querySelectorAll(".sheet .b.add, .sheet .exo-did, .sheet .went, .sheet .batch")].map((one) => one.textContent)`);
    const before = [await estimate.saved(), await marked()];
    free();
    await says(estimate, NOTHING);
    await line(estimate, null);
    await circle(estimate, "Exo is at rest");
    assert.deepEqual([await estimate.saved(), await marked()], before, "nothing is changed, and no block has a new mark");
    assert.equal(estimate.turns().length, 2, "one look");
    assert.deepEqual([estimate.page.browser.errors, estimate.page.server.errors], [[], []]);
  } finally {
    await estimate.close();
  }
});

void it("rule: a look that failed says why, until a later one is over", { skip }, async () => {
  let breaks = true;
  const estimate = await openEstimate((request): Answer => {
    if (!isLook(request)) return exo(request);
    return breaks ? { refuse: "the model is out of order" } : { say: "" };
  });
  try {
    const { pass } = await pageClock(estimate.page.browser);
    await changes(estimate, "6");
    await pass(LEFT);
    await says(estimate, "Exo stopped before it finished. What it already changed is still here. Try again.");
    await circle(estimate, "Exo is at rest");
    breaks = false;
    await changes(estimate, "0");
    await pass(LEFT);
    await says(estimate, NOTHING);
  } finally {
    await estimate.close();
  }
});

void it("rule: a refused act and one that failed are both told, the failed one still after a reload and until that button is pressed again", { skip }, async () => {
  const [refused, failed] = ["You do not have the right to do this on this surface. Nothing was changed.", "Exo stopped before it finished. What it already changed is still here. Try again."];
  let breaks = true;
  const estimate = await openEstimate((request): Answer => (breaks && isPress(request) ? { refuse: "the model is out of order" } : exo(request)));
  try {
    const { browser } = estimate.page;
    const told = (...lines: readonly string[]) => browser.wait(`JSON.stringify([...document.querySelectorAll(".foot [role=alert]")].map((one) => one.textContent)) === ${JSON.stringify(JSON.stringify(lines))}`);
    await estimate.press();
    await told(failed);
    await holdBack(browser);
    await estimate.press();
    await estimate.role("person", "viewer");
    await letGo(browser);
    await told(refused, failed);
    await browser.reload();
    await told(failed);
    await estimate.role("person", "editor");
    breaks = false;
    await estimate.press();
    await told();
  } finally {
    await estimate.close();
  }
});

/** The turn of a press; the first turn only draws the estimate. */
function isPress({ messages }: Parameters<typeof exo>[0]): boolean {
  const last = messages.at(-1);
  return last !== undefined && PRESS.test(wordsOf(last));
}
function isLook({ messages }: Parameters<typeof exo>[0]): boolean {
  const last = messages.at(-1);
  return last !== undefined && wordsOf(last).includes("finished a change on the surface");
}
