// Surfaces that grew large and old, in a browser on Pi Roam's offline test server: a journal after a restart, one measured as
// it grows, and typing among 200 blocks. Of four weeks and more: demo/journal. A paste on a surface larger than a model's window: writing-paste.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { measured, openLarge, twoHundredBlocks, weeksOf } from "../demo/journal-page.ts";
import { skip } from "./writing-live.ts";

let large: Awaited<ReturnType<typeof openLarge>>;
before(async () => { if (skip === false) large = await openLarge(); });
after(async () => { if (skip === false) await large.close(); });

void it("shared-page#acceptance-large-page: a sentence typed in the middle of 200 blocks: the next frame has each letter, the cursor stays behind it", { skip }, async () => {
  const sentence = " We leave at nine.";
  assert.equal((await twoHundredBlocks(large, sentence)).length, sentence.length);
  assert.deepEqual(large.page.errors(), []);
});

void it("shared-page#acceptance-growth: the same typing, saving and opening again is timed at each size of one journal, and all entries stay whole", { skip }, async () => {
  const all = await measured(large, [2, 4], 2);
  assert.deepEqual(all.map(({ days, blocks, versions }) => ({ days, blocks, versions })), [{ days: 2, blocks: 20, versions: 4 }, { days: 4, blocks: 40, versions: 8 }]);
  for (const { shown, saved, opened } of all) {
    assert.deepEqual([shown.length, opened.length], [2 * " Round 0.".length, 2]);
    assert.ok(saved.length > 0 && [...shown, ...saved, ...opened].every((ms) => ms > 0));
  }
  assert.deepEqual(large.page.errors(), []);
});

// The last one: it restarts Pi Roam.
void it("shared-page#acceptance-weeks: a journal of a week, a note near its start changed and a to-do added at its end, is whole after a restart", { skip }, async () => {
  const now = await weeksOf(large, 7, () => undefined);
  assert.equal(now.length, 71);
  assert.deepEqual(large.page.errors(), []);
});
