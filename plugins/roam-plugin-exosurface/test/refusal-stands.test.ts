// Why an act of the person's was refused, while the page goes on asking for looks by itself. In a real browser on a real Pi Roam server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { changesIn } from "../demo/itinerary.ts";
import { holdBack, letGo, openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { storedTurns } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const button = (ref: string, words: string) => insert(ref, { type: "button", text: true, value: { action: ref, sends: [], look: "primary" } }, { "": words });
const REFUSED = "This button is no longer on the surface. Nothing was sent.";
const STOPPED = "Exo stopped before it finished. What it already changed is still here. Try again.";
/** The least time a reason stands (status-line.tsx), and a little more. */
const READ = 6000;

void it("rule: why a press was refused stands while the page asks for looks by itself, and goes with the next good press", { skip }, async () => {
  const surface = await openSurface([insert("b1", plain, { "": "pack" }), insert("b2", plain, { "": "book" }), button("go", "Work it out"), button("other", "Check it")]);
  try {
    const { browser, page, session } = surface;
    const press = (words: string) => browser.evaluate(`[...document.querySelectorAll(".sheet button")].find((one) => one.textContent.trim() === ${JSON.stringify(words)}).click()`);
    const reason = () => browser.evaluate<string | null>(`document.querySelector(".foot [role=alert]")?.textContent ?? null`);
    const looks = () => storedTurns(page.server.dataDir, session).map((words) => changesIn(words).map(({ ref }) => ref)).filter((refs) => refs.length > 0);
    const looked = async (count: number) => {
      for (const end = Date.now() + 20_000; looks().length < count;) {
        if (Date.now() > end) assert.fail(`${String(looks().length)} looks, not ${String(count)}`);
        await sleep(50);
      }
    };
    await browser.wait(`[...document.querySelectorAll(".sheet button")].some((one) => one.textContent.trim() === "Work it out")`);
    await surface.putCaret("b1");
    await holdBack(browser);
    await press("Work it out");
    assert.ok((await surface.exo.act({ do: "remove", ref: "go" })).ok);
    await letGo(browser);
    await browser.wait(`document.querySelector(".foot [role=alert]")?.textContent === ${JSON.stringify(REFUSED)}`);
    await sleep(READ);
    await surface.typeEach(" bags");
    await surface.putCaret("b2");
    await looked(1);
    await sleep(1000); // The page has the look's answer by now.
    assert.deepEqual(looks(), [["b1"]]);
    assert.equal(await reason(), REFUSED);
    await press("Check it");
    // Without a model that answers Exo's turn for this press soon fails, and says so in the same place.
    await browser.wait(`document.querySelector(".foot [role=alert]")?.textContent !== ${JSON.stringify(REFUSED)}`);
    assert.ok([null, STOPPED].includes(await reason()));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
