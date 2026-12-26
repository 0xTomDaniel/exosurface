// What a press leaves behind, on the open page and on a page opened later: roam-page-turns#acceptance-retry, one turn for a
// press whose receipt was lost; #acceptance-return, the work done while nobody looked; #acceptance-restart, the work after
// Pi Roam stopped and started again.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Estimate, openEstimate, PRESS } from "../demo/estimate.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

const presses = (estimate: Estimate) => estimate.turns().filter((words) => PRESS.test(words));

/** A page's work is there: the quantity sent, Exo's estimate for it, and the button that asked for it. */
async function shows(estimate: Estimate, quantity: string, total: string): Promise<void> {
  await estimate.total(total);
  assert.equal(await estimate.field("Quantity"), quantity);
  assert.ok((await estimate.controls()).includes('button "Work it out"'));
}

void it("takes a press once when its receipt is lost and the page delivers it again", { skip }, async () => {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.loseReceipts();
    await estimate.press();
    await estimate.ended(2);
    assert.equal(await estimate.shown(), "none yet", "nothing came back to the page");
    await estimate.reconnect();
    await estimate.total("42");
    await estimate.page.browser.wait(`!document.querySelector(".exo-canvas").inert`);

    const delivered = await estimate.delivered();
    assert.equal(delivered.length, 2, "the page delivered the press twice");
    assert.equal(new Set(delivered).size, 1, "as the same act");
    // An act of its own behind it: had the second delivery started a turn, Exo would have received it by now.
    await estimate.press();
    await estimate.ended(3);
    assert.equal(presses(estimate).length, 2, "one turn for the press delivered twice, one for the press after it");
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});

void it("shows the quantity sent and Exo's estimate after the only view was closed while Exo worked", { skip }, async () => {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    const answer = estimate.model.hold();
    await estimate.press();
    await estimate.received(2);
    await estimate.leave();
    answer();
    await estimate.ended(2);
    await estimate.comeBack();
    await shows(estimate, "6", "42");
    assert.equal(presses(estimate).length, 1, "coming back starts nothing");
    assert.deepEqual(estimate.page.browser.errors, []);
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});

void it("shows the quantity, the estimate and its button in a new browser after a restart of the server", { skip }, async () => {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await estimate.total("42");
    await estimate.ended(2);
    const { port } = estimate.page.server;
    await estimate.restart();
    await assert.rejects(fetch(`http://127.0.0.1:${String(port)}`), "the first server is gone");
    await estimate.comeBack();
    await shows(estimate, "6", "42");
    assert.equal(presses(estimate).length, 1, "a restart starts nothing again");

    await estimate.fill("Quantity", "8"); // Typed behind the 6.
    await estimate.press();
    await shows(estimate, "68", "476");
    assert.deepEqual(estimate.page.browser.errors, []);
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});
