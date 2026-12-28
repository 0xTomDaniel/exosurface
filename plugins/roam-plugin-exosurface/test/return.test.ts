// What a press leaves behind, on the open page and on a page opened later: roam-page-turns#acceptance-retry, one turn for a
// press whose receipt was lost; #acceptance-return, the work done while nobody looked; #acceptance-restart, the work after
// Pi Roam stopped and started again.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Estimate, openEstimate, PRESS, pressLater, receipts } from "../demo/estimate.ts";
import { storedActs } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** One surface for every test here: each goes on from what is on it, and counts from there. */
let estimate: Estimate;
before(async () => {
  if (skip) return;
  estimate = await openEstimate();
  await estimate.fill("Unit price", "7");
});
after(() => skip || estimate.close());

const presses = () => estimate.turns().filter((words) => PRESS.test(words)).length;

/** The quantity as the tests here have typed it so far. */
let quantity = "";
/** What the page then has to show: the quantity, and the total for it at 7 each. */
const now = () => ({ quantity, total: String(Number(quantity) * 7) });
/** Types `figure` behind the quantity. */
async function typed(figure: string): Promise<{ readonly quantity: string; readonly total: string }> {
  await estimate.rested(); // The test before may have seen its total before Exo ended the turn.
  await estimate.fill("Quantity", figure);
  quantity += figure;
  assert.equal(await estimate.field("Quantity"), quantity);
  return now();
}
/** One more press, with `figure` behind the quantity (`pressLater`). */
async function pressedLater(figure: string): Promise<{ readonly quantity: string; readonly total: string }> {
  quantity += figure;
  await pressLater(estimate, figure, now().total);
  return now();
}

/** How many errors the server had reported when the test cut the receipts, and when the page had its receipt. */
type Cut = readonly [from: number, to: number];
/**
 * What Pi Roam's server reported, but for a save it cancelled during a cut because its caller took the call back: a page that
 * connects again may take back the delivery it just made, and makes it anew.
 */
const faults = (cuts: readonly Cut[]) =>
  estimate.page.server.errors.filter((one, at) => !(cuts.some(([from, to]) => at >= from && at < to)
    && one.kind === "host" && one.error.kind === "transaction_cancelled" && one.error.object === "exosurface.surfaces.surface-store"));

/** Every act pressed on the open page is saved, and saved once: an act saved anew gets a new place. */
async function savedOnce(): Promise<void> {
  const causes = [...new Set(await estimate.delivered())];
  assert.equal(causes.length, presses());
  assert.deepEqual(storedActs(estimate.page.server.dataDir, estimate.session), causes.map((cause, at) => ({ cause, place: at + 1 })), "each act saved once");
}

/** A page's work is there: the quantity sent, Exo's estimate for it, and the button that asked for it. */
async function shows({ quantity, total }: { readonly quantity: string; readonly total: string }): Promise<void> {
  await estimate.total(total);
  assert.equal(await estimate.field("Quantity"), quantity);
  assert.ok((await estimate.controls()).includes('button "Work it out"'));
}

/** The cuts made so far, in the first two tests, on the one page they share. */
const cuts: Cut[] = [];

void it("takes a press once when its receipt is lost and the page delivers it again", { skip }, async (t) => {
  const { total } = await typed("6");
  const [turns, pressed, before] = [estimate.turns().length, presses(), (await estimate.delivered()).length];
  const was = await estimate.shown();
  const { errors } = estimate.page.server;
  const from = errors.length;
  await estimate.loseReceipts();
  await estimate.press();
  await estimate.ended(turns + 1);
  assert.equal(await estimate.shown(), was, "nothing came back to the page");
  await estimate.reconnect();
  await estimate.total(total);
  await estimate.deliveredAll(before + 2);
  await receipts(estimate);
  cuts.push([from, errors.length]);

  await pressedLater("8"); // Had another delivery started a turn, Exo would have received it by now.
  const sent = (await estimate.delivered()).slice(before);
  const delivered = sent.filter((cause) => cause !== sent.at(-1));
  t.diagnostic(`deliveries of the press: ${String(delivered.length)}`);
  assert.ok(delivered.length >= 2, "the page delivered the press again");
  assert.equal(new Set(delivered).size, 1, "as the same act");
  assert.equal(presses() - pressed, 2, "one turn for the press delivered again, one for the press after it");
  await savedOnce();
  assert.deepEqual(faults(cuts), []);
});

void it("takes a press once when the server answers five deliveries of it", { skip }, async (t) => {
  await typed("1");
  const [pressed, before] = [presses(), (await estimate.delivered()).length];
  const { errors } = estimate.page.server;
  const from = errors.length;
  await estimate.loseReceipts();
  await estimate.press();
  await estimate.deliveredAll(before + 1);
  const cause = (await estimate.delivered())[before] ?? "";
  let answers = await estimate.answeredPast(cause, 0);
  while (answers < 4) {
    await estimate.loseAgain();
    answers = await estimate.answeredPast(cause, answers);
  }
  await estimate.reconnect();
  answers = await estimate.answeredPast(cause, answers);
  await receipts(estimate);
  cuts.push([from, errors.length]);
  await pressedLater("2");
  const sent = (await estimate.delivered()).slice(before);
  const delivered = sent.filter((one) => one !== sent.at(-1));
  t.diagnostic(`deliveries of the press: ${String(delivered.length)}, answered: ${String(answers)}`);
  assert.ok(answers >= 5 && delivered.length >= 5, "the server answered five deliveries");
  assert.deepEqual([...new Set(delivered)], [cause], "all the same act");
  assert.equal(presses() - pressed, 2, "one turn for that press, one for the press after it");
  await savedOnce();
  assert.deepEqual(faults(cuts), []);
});

void it("roam-page-turns#acceptance-return-together: shows the quantity sent and Exo's estimate after the only view was closed while Exo worked", { skip }, async () => {
  const sent = await typed("3");
  const [turns, pressed] = [estimate.turns().length, presses()];
  const answer = estimate.model.hold();
  await estimate.press();
  await estimate.received(turns + 1);
  await estimate.leave();
  answer();
  await estimate.ended(turns + 1);
  await estimate.comeBack();
  await shows(sent);
  await pressedLater("8");
  assert.equal(presses() - pressed, 2, "coming back starts nothing: one turn for the press, one for the press after it");
  assert.deepEqual(estimate.page.browser.errors, []);
  assert.deepEqual(faults(cuts), []);
});

void it("shows the quantity, the estimate and its button in a new browser after a restart of the server", { skip }, async () => {
  const sent = await typed("4");
  const [turns, pressed] = [estimate.turns().length, presses()];
  await estimate.press();
  await estimate.total(sent.total);
  await estimate.ended(turns + 1);
  assert.deepEqual(faults(cuts), []);
  const { port } = estimate.page.server;
  await estimate.restart();
  await assert.rejects(fetch(`http://127.0.0.1:${String(port)}`), "the first server is gone");
  await estimate.comeBack();
  await shows(sent);

  await shows(await pressedLater("8")); // Typed behind what the restart brought back.
  assert.equal(presses() - pressed, 2, "a restart starts nothing again: one turn for the press, one for the press after it");
  assert.deepEqual(estimate.page.browser.errors, []);
  assert.deepEqual(estimate.page.server.errors, []);
});
