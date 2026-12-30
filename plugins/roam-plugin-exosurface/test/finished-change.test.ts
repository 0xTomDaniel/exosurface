// A person finishes changes on one open surface, asking nothing: roam-page-turns#acceptance-finished-change, then
// shared-page#acceptance-told-once on the same page. Read from the page, the requests the scripted model received and the
// session's transcript. The page takes most of the time to open, so both tests share it.
import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { changesIn, openItinerary } from "../demo/itinerary.ts";
import { checkToldOnce, finishOnce } from "../demo/told-once.ts";
import { storedActs } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void describe("a finished change on an open surface", { skip }, () => {
  let page: Awaited<ReturnType<typeof openItinerary>>;
  before(async () => { page = await openItinerary(); });
  after(async () => { await page.close(); });

  void it("gives Exo one turn with the changed time, shows its note beside it without a reload, and puts no message of the person's in the session", async () => {
    const { browser, server } = page.page;
    await browser.evaluate("void (window.sameDocument = true)");
    const said = await page.byPerson();
    assert.equal(said, 1, "what the person asked first");
    await page.retype("Museum", "11:30");
    await page.savedAs({ museum: "11:30" });
    await page.rested();
    assert.equal(page.turns().length, 1, "typing that is saved and not finished asks for nothing");

    await page.finish();
    const lines = await page.noted();
    await page.ended(2);
    await page.rested();
    const [, look = "", ...more] = page.turns();
    assert.deepEqual(more, [], "one turn, and none for Exo's own note");
    assert.deepEqual(changesIn(look).map(({ ref, how, before, now }) => [ref, how, before?.words, now.words]), [
      ["museum", "changed", { value: "10:00" }, { "": "Museum", value: "11:30" }],
    ]);
    const at = (word: string) => lines.findIndex((line) => line.startsWith(word));
    assert.ok(at("Museum") < at("Travel note") && at("Travel note") < at("Tram"), lines.join(" | "));
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");
    assert.equal(await page.byPerson(), said, "no message of the person's more");
    assert.deepEqual([browser.errors, server.errors], [[], []]);
  });

  void it("tells Exo the next finished change once, with the line before and after and the outline, and the page shows none of it", async () => {
    const { browser, server } = page.page;
    const errors = () => [...browser.errors, ...server.errors];
    const known = errors().length;
    checkToldOnce(await finishOnce(page));
    assert.deepEqual(errors().slice(known), []);
  });
});

void it("roam-page-turns#acceptance-queued-pages: a second finished change is sent while Exo is still at the first", { skip }, async () => {
  const page = await openItinerary();
  try {
    const sent = () => storedActs(page.page.server.dataDir, page.session).length;
    await page.rested();
    const [free, before] = [page.model.hold(), sent()];
    await page.retype("Museum", "11:30");
    await page.finish();
    await page.received(2);
    await page.retype("Tram to Belem", "12:30");
    await page.finish();
    const over = Date.now() + 15_000;
    while (sent() < before + 2) {
      assert.ok(Date.now() < over, "sent before Exo ended");
      await sleep(50);
    }
    free();
    await page.rested();
  } finally {
    await page.close();
  }
});
