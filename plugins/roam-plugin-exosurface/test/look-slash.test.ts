// A line that the slash list is open on is not finished: Exo hears of it once a block is picked and the line is left. In a real
// browser on a real Pi Roam server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { changesIn } from "../demo/itinerary.ts";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { storedTurns } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("shared-page#acceptance-look-waits: while the slash list is open the page asks for no look, and once for the line that a pick made", { skip }, async () => {
  const surface = await openSurface([insert("b1", plain, { "": "pack" }), insert("b2", plain, { "": "book" })]);
  try {
    const { browser, page, session } = surface;
    const looks = () => storedTurns(page.server.dataDir, session).map((words) => changesIn(words).map(({ ref, now }) => [ref, now.words[""]]));
    await surface.putCaret("b1");
    await surface.press("Enter");
    await surface.typeEach("/head");
    await browser.wait(`document.querySelector(".slash [role=option]")`);
    await sleep(9000); // Longer than the page waits for a person who stopped typing.
    assert.equal(await browser.evaluate(`document.querySelector(".slash") !== null`), true, "the list is still open");
    assert.deepEqual(looks(), []);
    await surface.press("Enter");
    await browser.wait(`document.querySelector(".slash") === null`);
    await surface.typeEach("Trip");
    await surface.putCaret("b2");
    for (const end = Date.now() + 20_000; looks().length < 1;) {
      if (Date.now() > end) assert.fail("no look within 20 s");
      await sleep(50);
    }
    await sleep(3500);
    assert.deepEqual(looks().map((told) => told.map(([, words]) => words)), [["Trip"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
