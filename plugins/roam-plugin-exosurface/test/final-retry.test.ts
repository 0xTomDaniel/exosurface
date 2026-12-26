// roam-page-turns#acceptance-final-retry: an answer Exo writes outside the surface gets one private correction in the same
// turn, and only its answer on the surface counts. Read from the requests the model received and from the open page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type Estimate, openEstimate } from "../demo/estimate.ts";
import { onSurface, outside, told, watchWords } from "../demo/outside.ts";
import { SurfaceStore } from "../store.ts";
import { killWorker } from "./kill-worker.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** The answers kept for the visible fallback. */
const undelivered = ({ page: { server }, session }: Estimate) =>
  server.host.root(async (ctx) => (await (await ctx.get(SurfaceStore, {})).undelivered.ofSession.page({ session }, 10, ctx)).items, context);

void it("corrects an answer outside the surface once, and the open page shows only the answer on it", { skip }, async () => {
  const wrong = outside("Six of them come to 42 in all.", onSurface);
  let silent = false;
  const estimate = await openEstimate("light", (request) => {
    if (silent) return { say: "" };
    // Its answer is on the surface by then: a closing remark is no second answer.
    return request.messages.at(-1)?.role === "tool" && told(request).length > 0 ? { say: "Done." } : wrong(request);
  });
  try {
    const { browser, server } = estimate.page;
    const words = await watchWords(estimate);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await estimate.total("42");
    await estimate.ended(3); // The drawing, the answer outside and the remark after the one on the surface.
    await estimate.rested();

    const corrections = told(estimate.model.requests.at(-1));
    assert.equal(corrections.length, 1, "one correction");
    assert.match(corrections[0] ?? "", /only on this surface/);
    assert.equal(estimate.turns().length, 3, "the drawing, the press and its correction: nothing sent again");

    assert.equal(await browser.evaluate("document.querySelectorAll('.exo-metric-value').length"), 1);
    const shown = await words();
    assert.match(shown, /42/);
    assert.doesNotMatch(shown, /Six of them|only on this surface|error/i);

    silent = true;
    await estimate.press();
    await estimate.ended(4);
    await estimate.rested();
    assert.equal(estimate.turns().length, 4, "one more press, and no correction for a silent end");
    assert.deepEqual(await undelivered(estimate), [], "nothing is left for a fallback");
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(server.errors, []);
  } finally {
    await estimate.close();
  }
});

void it("gives no second correction, also when the session's worker dies in between", { skip }, async () => {
  const asked = Promise.withResolvers<undefined>();
  const killed = Promise.withResolvers<undefined>();
  const again = `It is 42. ${"Every line of the reckoning, in full. ".repeat(2_000)}The end.`;
  const estimate: Estimate = await openEstimate("light", outside("Six of them come to 42 in all.", async () => {
    asked.resolve(undefined);
    await killed.promise;
    return { say: again };
  }));
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await asked.promise; // Exo has its correction and is answering it.
    await killWorker();
    killed.resolve(undefined);
    await estimate.ended(3);
    await estimate.rested();

    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    assert.equal(await estimate.shown(), "none yet", "nothing was drawn");
    const [kept, ...more] = await undelivered(estimate);
    assert.deepEqual(more, []);
    assert.equal(kept?.text, again, "the last words, whole");
    assert.deepEqual(kept.causes.length, 1);
    // The cause is the press's own: its dispatch row answers to it, and the press is not taken again.
    const { page: { server, as }, session } = estimate;
    const act = await server.host.root(async (ctx) => {
      const press = { cause: kept.causes[0] ?? "", revision: 1, action: null };
      return (await ctx.get(SurfaceStore, {})).press({ session, person: as.person, name: as.name, press }, ctx);
    }, context);
    assert.deepEqual([act.kind, act.ref], ["press", "go"]);
  } finally {
    await estimate.close();
  }
});
