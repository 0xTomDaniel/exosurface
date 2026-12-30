// The step `steer` of demo/surface-turns: a person corrects a draft while Exo is still at it. The page, the turn and Exo's tools are
// real, the model is scripted: it answers one request at a time, so she comments between two of Exo's steps.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { screenOf } from "../test/comments/screen.ts";
import { changes, ends, exoInSteps } from "../test/exo-steps.ts";
import { storedAct, storedActs } from "../test/stored.ts";
import { ROWS, STILL } from "./surface-responses.ts";
import { WIDE } from "./surface-page.ts";

const CORRECTION = "Lunch is at two now";

export async function steer(): Promise<void> {
  const exo = await exoInSteps();
  try {
    const surface = await exo.surface();
    const hers = await screenOf(exo.server, exo.ann, surface.session, WIDE);
    const says = (ref: string, words: string) => hers.wait(`document.querySelector('.b[data-id="${ref}"] .txt')?.textContent === ${JSON.stringify(words)}`);
    try {
      await surface.act("request", "draft");
      console.log("Ann asks for a draft of the lines museum, tram and dinner");
      (await surface.step()).answer(changes("museum", "one", "drafted", "draft"));
      const drafting = await surface.step();
      assert.deepEqual(drafting.acts, ["draft"]);
      await says("museum", "museum drafted");
      await says("tram", "tram one");
      console.log("the open page shows the first line drafted; Exo is at the next");

      await hers.click("Comment on lunch one");
      await hers.type(CORRECTION);
      await hers.enter();
      await hers.shows(`You: ${CORRECTION}`);
      const sent = () => storedActs(exo.server.dataDir, surface.session).find(({ cause }) => cause !== "draft")?.cause;
      const over = Date.now() + 20_000;
      let correction = sent();
      while (correction === undefined || typeof storedAct(exo.server.dataDir, surface.session, correction)?.["acceptedAt"] !== "number") {
        assert.ok(Date.now() < over, "the comment reaches Pi Roam while Exo works");
        await sleep(20);
        correction = sent();
      }
      console.log(`she comments on lunch: ${CORRECTION}`);

      drafting.answer(changes("tram", "one", "drafted", "draft"));
      const next = await surface.step();
      assert.deepEqual(next.acts, ["draft", correction], "the comment is in Exo's very next request, in the turn under way");
      assert.ok(next.words.some((words) => words.includes(CORRECTION)));
      console.log("Exo's next request has the comment, beside the draft it is still at");
      await hers.wait(`[...document.querySelectorAll(".thread .rec")].some((one) => one.textContent === "Seen")`);
      next.answer(changes("lunch", "one", "at two", correction));
      (await surface.step()).answer(changes("dinner", "one", "drafted", "draft"));
      (await surface.step()).answer(ends);
      assert.deepEqual(await surface.ended("draft", correction), { draft: "done", [correction]: "done" });

      for (const [ref, words] of [["museum", "museum drafted"], ["lunch", "lunch at two"], ["tram", "tram drafted"], ["dinner", "dinner drafted"]] as const) await says(ref, words);
      console.log("the finished draft: museum drafted, lunch at two, tram drafted, dinner drafted");
      await hers.wait(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(["Exo changed 1 block | Show | Take back"]))}`);
      console.log("under her comment: Exo changed 1 block | Show | Take back");
      const pictures = process.env["QC_SCREENSHOTS"];
      if (pictures !== undefined) {
        await hers.browser.evaluate(STILL);
        await hers.browser.screenshot(join(pictures, "steer-1100.png"));
      }
      await hers.click("Take back: Ann's comment on lunch at two");
      await says("lunch", "lunch one");
      for (const [ref, words] of [["museum", "museum drafted"], ["tram", "tram drafted"], ["dinner", "dinner drafted"]] as const) await says(ref, words);
      console.log("she takes it back: lunch is as it was, the draft stays");
      assert.deepEqual([hers.errors(), exo.server.errors], [[], []]);
    } finally {
      await hers.close();
    }
  } finally {
    await exo.close();
  }
  console.log("ok shared-page#acceptance-steer: the finished draft holds the correction and all that was asked for first, and the comment shows its own response");
}
