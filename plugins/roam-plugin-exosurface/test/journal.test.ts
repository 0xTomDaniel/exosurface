// shared-page#acceptance-weeks: four weeks of a journal on one surface in Pi Roam, in the browsers of two people, with a restart.
import assert from "node:assert/strict";
import { it } from "node:test";
import { keepJournal } from "../demo/journal.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("acceptance-weeks: 28 days, a note edited near the start and a to-do added at the end; every day and value is there after a restart", { skip }, async () => {
  assert.deepEqual(await keepJournal(28), { entries: 28 * 10 + 1 });
});
