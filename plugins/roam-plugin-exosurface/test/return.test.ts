// What a press leaves behind, on the open page and on a page opened later: roam-page-turns#acceptance-retry, one turn for a
// press whose receipt was lost; #acceptance-return, the work done while nobody looked; #acceptance-restart, the work after
// Pi Roam stopped and started again.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Estimate, openEstimate, PRESS, pressLater, receipts } from "../demo/estimate.ts";
import { storedActs } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

const presses = (estimate: Estimate) => estimate.turns().filter((words) => PRESS.test(words));

/** How many errors the server had reported when the test cut the receipts, and when the page had its receipt. */
type Cut = readonly [from: number, to: number];
/**
 * What Pi Roam's server reported, but for a save it cancelled during a cut because its caller took the call back: a page that
 * connects again may take back the delivery it just made, and makes it anew.
 */
const faults = ({ page: { server } }: Estimate, cuts: readonly Cut[]) =>
  server.errors.filter((one, at) => !(cuts.some(([from, to]) => at >= from && at < to)
    && one.kind === "host" && one.error.kind === "transaction_cancelled" && one.error.object === "exosurface.surfaces.surface-store"));

/** Every act the page delivered is saved, and saved once: an act saved anew gets a new place. */
async function savedOnce(estimate: Estimate, acts: number): Promise<void> {
  const causes = [...new Set(await estimate.delivered())];
  assert.equal(causes.length, acts);
  assert.deepEqual(storedActs(estimate.page.server.dataDir, estimate.session), causes.map((cause, at) => ({ cause, place: at + 1 })), "each act saved once");
}

/** A page's work is there: the quantity sent, Exo's estimate for it, and the button that asked for it. */
async function shows(estimate: Estimate, quantity: string, total: string): Promise<void> {
  await estimate.total(total);
  assert.equal(await estimate.field("Quantity"), quantity);
  assert.ok((await estimate.controls()).includes('button "Work it out"'));
}

void it("takes a press once when its receipt is lost and the page delivers it again", { skip }, async (t) => {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    const { errors } = estimate.page.server;
    const from = errors.length;
    await estimate.loseReceipts();
    await estimate.press();
    await estimate.ended(2);
    assert.equal(await estimate.shown(), "none yet", "nothing came back to the page");
    await estimate.reconnect();
    await estimate.total("42");
    await estimate.deliveredAll(2);
    await receipts(estimate);
    const to = errors.length;

    await pressLater(estimate, "8", "476"); // Had another delivery started a turn, Exo would have received it by now.
    const sent = await estimate.delivered();
    const delivered = sent.filter((cause) => cause !== sent.at(-1));
    t.diagnostic(`deliveries of the press: ${String(delivered.length)}`);
    assert.ok(delivered.length >= 2, "the page delivered the press again");
    assert.equal(new Set(delivered).size, 1, "as the same act");
    assert.equal(presses(estimate).length, 2, "one turn for the press delivered again, one for the press after it");
    await savedOnce(estimate, 2);
    assert.deepEqual(faults(estimate, [[from, to]]), []);
  } finally {
    await estimate.close();
  }
});

void it("takes a press once when the server answers three and five deliveries of it", { skip }, async (t) => {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    let turns = 0;
    const { errors } = estimate.page.server;
    const cuts: Cut[] = [];
    for (const { times, more, total } of [{ times: 3, more: "8", total: "476" }, { times: 5, more: "1", total: "4767" }]) {
      const before = (await estimate.delivered()).length;
      const from = errors.length;
      await estimate.loseReceipts();
      await estimate.press();
      await estimate.deliveredAll(before + 1);
      const cause = (await estimate.delivered())[before] ?? "";
      let answers = await estimate.answeredPast(cause, 0);
      while (answers < times - 1) {
        await estimate.loseAgain();
        answers = await estimate.answeredPast(cause, answers);
      }
      await estimate.reconnect();
      answers = await estimate.answeredPast(cause, answers);
      await receipts(estimate);
      cuts.push([from, errors.length]);
      await pressLater(estimate, more, total);
      turns += 2;
      const sent = (await estimate.delivered()).slice(before);
      const delivered = sent.filter((one) => one !== sent.at(-1));
      t.diagnostic(`deliveries of the press: ${String(delivered.length)}, answered: ${String(answers)}`);
      assert.ok(answers >= times && delivered.length >= times, `the server answered ${String(times)} deliveries`);
      assert.deepEqual([...new Set(delivered)], [cause], "all the same act");
      assert.equal(presses(estimate).length, turns, "one turn for that press, one for the press after it");
    }
    await savedOnce(estimate, turns);
    assert.deepEqual(faults(estimate, cuts), []);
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
    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    assert.equal(presses(estimate).length, 2, "coming back starts nothing: one turn for the press, one for the press after it");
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

    await pressLater(estimate, "8", "476"); // Typed behind the 6.
    await shows(estimate, "68", "476");
    assert.equal(presses(estimate).length, 2, "a restart starts nothing again: one turn for the press, one for the press after it");
    assert.deepEqual(estimate.page.browser.errors, []);
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});
