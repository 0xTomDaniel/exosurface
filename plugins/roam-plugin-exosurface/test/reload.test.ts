// roam-page-turns#acceptance-retry across a reload: a press the server has not answered is kept on the device and sent again,
// the same act, by the page that comes after.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Estimate, openEstimate, PRESS, pressLater } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const wait = <T>(what: string, estimate: Estimate, work: () => Promise<T>) => limited(what, work, estimate.page);

/** One surface for every test here: each goes on from what is on it, and counts from there. */
let estimate: Estimate;
/** The quantity as the tests here have typed it so far. */
let quantity = "";
before(async () => {
  if (skip) return;
  estimate = await openEstimate();
  // Every page left behind reports that the simple view holds a text's words for Pi Roam's editor without drawing them.
  estimate.page.browser.allowWarnings("the simple view");
  await estimate.fill("Unit price", "7");
});
after(() => skip || estimate.close());

/** The total for the quantity typed so far, at 7 each. */
const total = () => String(Number(quantity) * 7);
/** Types one more figure behind the quantity. Gives the counts so far. */
async function typed() {
  await estimate.rested(); // The test before may have seen its total before Exo ended the turn.
  await estimate.fill("Quantity", "6");
  quantity += "6";
  assert.equal(await estimate.field("Quantity"), quantity);
  const turns = estimate.turns();
  return {
    turns: turns.length,
    presses: () => estimate.turns().slice(turns.length).filter((words) => PRESS.test(words)).length,
    sent: (await estimate.delivered()).length,
  };
}
/** One more press, with an 8 behind the quantity. */
async function pressedLater(): Promise<void> {
  quantity += "8";
  await pressLater(estimate, "8", total());
}
/** Nothing went wrong since the surface was opened. */
function noErrors(): void {
  assert.deepEqual(estimate.page.browser.errors, []);
  assert.deepEqual(estimate.page.server.errors, []);
}
const WAYS = {
  "a reload": ({ page: { browser } }: Estimate) => browser.reload(),
  "a close and a new opening": async ({ page: { browser } }: Estimate) => {
    const { index, urls } = await browser.history();
    await browser.open("about:blank");
    await browser.open(urls[index] ?? "");
  },
};
for (const [way, back] of Object.entries(WAYS))
  void it(`sends a press that never reached the server once after ${way}`, { skip }, async () => {
    const { presses, sent } = await typed();
    await estimate.losePresses();
    await estimate.press();
    await estimate.deliveredAll(sent + 1);
    const cause = (await estimate.delivered())[sent];
    assert.equal(presses(), 0, "the server has not got it");
    await wait(way, estimate, () => back(estimate));
    await estimate.total(total());
    assert.deepEqual(await estimate.delivered(), [cause], "the same act");
    await pressedLater();
    assert.equal(presses(), 2, "one turn for it, one for the press after it");
    noErrors();
  });

void it("sends a press again after a reload whose receipt was lost, and Exo gets one turn", { skip }, async () => {
  const { turns, presses, sent } = await typed();
  await estimate.loseReceipts();
  await estimate.press();
  await estimate.ended(turns + 1);
  const cause = (await estimate.delivered())[sent];
  await wait("a reload", estimate, () => estimate.page.browser.reload());
  await estimate.total(total());
  await estimate.deliveredAll(1);
  assert.deepEqual(await estimate.delivered(), [cause]);
  await pressedLater();
  assert.equal(presses(), 2);
  noErrors();
});
