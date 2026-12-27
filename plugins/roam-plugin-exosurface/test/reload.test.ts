// roam-page-turns#acceptance-retry across a reload: a press the server has not answered is kept on the device and sent again,
// the same act, by the page that comes after.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Estimate, openEstimate, PRESS, pressLater } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const presses = (estimate: Estimate) => estimate.turns().filter((words) => PRESS.test(words)).length;
const wait = <T>(what: string, estimate: Estimate, work: () => Promise<T>) => limited(what, work, estimate.page);

async function filled(): Promise<Estimate> {
  const estimate = await openEstimate();
  // Every page left behind reports that the simple view holds a text's words for Pi Roam's editor without drawing them.
  estimate.page.browser.allowWarnings("the simple view");
  await estimate.fill("Quantity", "6");
  await estimate.fill("Unit price", "7");
  return estimate;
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
    const estimate = await filled();
    try {
      await estimate.losePresses();
      await estimate.press();
      await estimate.deliveredAll(1);
      const [cause] = await estimate.delivered();
      assert.equal(presses(estimate), 0, "the server has not got it");
      await wait(way, estimate, () => back(estimate));
      await estimate.total("42");
      assert.deepEqual(await estimate.delivered(), [cause], "the same act");
      await pressLater(estimate, "8", "476"); // 68 at 7 each.
      assert.equal(presses(estimate), 2, "one turn for it, one for the press after it");
      assert.deepEqual(estimate.page.browser.errors, []);
      assert.deepEqual(estimate.page.server.errors, []);
    } finally {
      await estimate.close();
    }
  });

void it("sends a press again after a reload whose receipt was lost, and Exo gets one turn", { skip }, async () => {
  const estimate = await filled();
  try {
    await estimate.loseReceipts();
    await estimate.press();
    await estimate.ended(2);
    const [cause] = await estimate.delivered();
    await wait("a reload", estimate, () => estimate.page.browser.reload());
    await estimate.total("42");
    await estimate.deliveredAll(1);
    assert.deepEqual(await estimate.delivered(), [cause]);
    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    assert.equal(presses(estimate), 2);
  } finally {
    await estimate.close();
  }
});
