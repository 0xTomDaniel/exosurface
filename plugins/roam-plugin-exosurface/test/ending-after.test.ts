// What the plugin's server does in the time of an object of its own that may end at any moment (`endingAfter`).
import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { it } from "node:test";
import { BACKGROUND_CONTEXT, withCancel } from "@earendil-works/pi-roam/v1";
import { endingAfter } from "../server-host.ts";

void it("work begun after its object ended is told so at once", async () => {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  cancel();
  assert.equal(await endingAfter(context, (own) => Promise.resolve(own.abortSignal?.aborted)), true);
});

void it("work under way is told just after its object ended, not in the same step", async () => {
  const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
  await endingAfter(context, async ({ abortSignal }) => {
    const told = new Promise((done) => abortSignal?.addEventListener("abort", done, { once: true }));
    cancel();
    assert.equal(abortSignal?.aborted, false);
    await told;
  });
});

void it("work that is through, or failed, listens no more to an object that lives on", async () => {
  const { context } = withCancel(BACKGROUND_CONTEXT);
  await endingAfter(context, () => Promise.resolve());
  await assert.rejects(endingAfter(context, () => Promise.reject(new Error("failed"))), /failed/);
  assert.ok(context.abortSignal);
  assert.equal(getEventListeners(context.abortSignal, "abort").length, 0);
});
