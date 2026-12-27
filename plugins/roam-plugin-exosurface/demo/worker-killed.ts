// The demo's `worker-killed`: a press on the estimate, the only view closed while Exo works, and the session's worker process
// killed as the system would when memory runs out. Nobody acts; the turn ends by itself, and the reopened surface shows it.
import assert from "node:assert/strict";
import { killWorker } from "../test/kill-worker.ts";
import { openEstimate, PRESS } from "./estimate.ts";

export async function workerKilled(): Promise<void> {
  const estimate = await openEstimate();
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    const answer = estimate.model.hold();
    await estimate.press();
    await estimate.received(2);
    console.log("presses once: Work it out (6 at 7)");
    await estimate.leave();
    console.log("closes the only view while Exo works");
    await killWorker();
    console.log("the session's worker process is killed (SIGKILL)");
    answer();
    // Asked of the saved surface, so nobody is there and nothing of the session is held.
    const total = async () => (await estimate.saved()).find(({ ref }) => ref === "total")?.words[""];
    for (const end = Date.now() + 60_000; (await total()) !== "Total: 42"; await new Promise((done) => setTimeout(done, 100)))
      assert.ok(Date.now() < end, `not answered within 60 s: ${String(await total())}`);
    console.log("with no view open and no further act, Exo's answer is saved");
    await estimate.comeBack();
    await estimate.rested();
    const [quantity, shown] = [await estimate.field("Quantity"), await estimate.shown()];
    const turns = estimate.turns().filter((words) => PRESS.test(words)).length;
    console.log(`the reopened surface shows: Quantity ${quantity}, Total ${shown}`);
    console.log(`turns Exo received for the press: ${String(turns)}`);
    assert.deepEqual([quantity, shown, turns], ["6", "42", 1]);
  } finally {
    await estimate.close();
  }
  console.log("ok: the worker was killed in the middle of the turn, and the turn went on by itself, once");
}
