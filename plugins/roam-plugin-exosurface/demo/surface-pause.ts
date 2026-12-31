// The step `pause` of demo/surface: Ann pauses Exo in the middle of its turn, on a surface that Bob has open too. It ends what it is
// in and says so in one voice; a look that waited behind it does not come, nor after Resume. Only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { asks, NOTE, presence, PURPOSE } from "../test/exo-presence.ts";
import { wordsOf } from "./scripted-model.ts";

/** What the bar, the live line and the circle say, and whether Resume Exo is there. */
const SAYS = `[document.querySelector(".exo-bar [role=status]").textContent, document.querySelector(".asking .doing p")?.innerText ?? null,
  document.querySelector(".exo-circle [role=img]").ariaLabel, [...document.querySelectorAll(".exo-bar button")].some((one) => one.ariaLabel === "Resume Exo" && one.checkVisibility())]`;

export async function pause(pictures: string): Promise<void> {
  const trip = await presence();
  try {
    const { ann, bob, goOn, server, session, page, who } = trip;
    const say = async (name: string, ...voices: readonly unknown[]) => {
      for (const one of [ann, bob]) {
        await one.wait(`JSON.stringify(${SAYS}) === ${JSON.stringify(JSON.stringify(voices))}`);
        const width = await one.browser.evaluate<number>("innerWidth");
        assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
        await one.browser.screenshot(join(pictures, `pause-${name}-${String(width)}.png`));
      }
      console.log(`${name}, on both pages: ${JSON.stringify(voices)}`);
    };
    await asks(ann);
    goOn("says");
    for (const one of [ann, bob]) await one.wait(`document.querySelector(".asking .doing p")?.innerText === ${JSON.stringify(PURPOSE)}`);
    const { look } = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    assert.ok((await page.act({ do: "text", ref: "l1", old: "Stop 1", new: "First stop" })).ok);
    assert.deepEqual(await look({ cause: "a look", page: "a page", at: (await page.read()).revision, finished: ["l1"] }, context), { ok: true });
    await ann.click("Pause Exo");
    await say("1-finishing", "Exo is finishing. Then it pauses.", `Finishing: ${PURPOSE}`, "Exo is finishing", true);
    goOn("writes");
    await ann.wait(`[...document.querySelectorAll(".sheet .txt")].some((one) => one.textContent === ${JSON.stringify(NOTE)})`);
    console.log("Exo ends what it is in: its line is on the surface");
    goOn("ends");
    await say("2-paused", "Exo is paused. It still answers when you write @Exo.", null, "Exo is paused", true);
    const asked = trip.asked().length;
    await ann.click("Resume Exo");
    await say("3-resumed", "Exo looked and changed the surface.", null, "Exo is at rest", false);
    await sleep(3_000);
    assert.equal(trip.asked().length, asked, "nothing of before comes");
    assert.ok(!trip.asked().some(({ messages }) => messages.some((one) => wordsOf(one).includes("finished a change"))));
    assert.deepEqual(trip.errors(), []);
    console.log("ok shared-page#acceptance-pause: the finished change that waited as Ann pressed Pause came to Exo neither then nor after Resume");
    console.log(`pictures: ${pictures}`);
  } finally {
    await trip.close();
  }
}
