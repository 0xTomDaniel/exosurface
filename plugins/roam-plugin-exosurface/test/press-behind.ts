// A press made while Exo works on something else.
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import type { Estimate } from "../demo/estimate.ts";
import { storedAct } from "./stored.ts";

/** Presses while Exo works, until Pi Roam has accepted the act to follow. Gives its cause. */
export async function pressBehind(estimate: Estimate): Promise<string> {
  const before = (await estimate.delivered()).length;
  await estimate.press();
  await estimate.page.browser.wait("!document.querySelector('.exo-canvas').inert");
  const cause = (await estimate.delivered())[before] ?? "";
  const { page: { server }, session } = estimate;
  const end = Date.now() + 20_000;
  for (;;) {
    const acceptedAt = storedAct(server.dataDir, session, cause)?.["acceptedAt"] ?? undefined;
    if (acceptedAt !== undefined) return cause;
    assert.ok(Date.now() < end, "the press was not accepted within 20 s");
    await sleep(20);
  }
}
