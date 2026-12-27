// shared-page#acceptance-told-once: a person finishes one change to a line on the open surface. Read from the requests the
// scripted model received and from every state of the page's words since.
import assert from "node:assert/strict";
import { it } from "node:test";
import { changesIn } from "../demo/itinerary.ts";
import { finishOnce, OUTLINE, outlineIn, shownOf } from "../demo/told-once.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("tells Exo a finished change once, with the line before and after and the outline, and the page shows none of it", { skip }, async () => {
  const { looks, frames, errors } = await finishOnce();
  const [look = "", ...more] = looks;
  assert.deepEqual(more, [], "one turn for it");
  assert.deepEqual(changesIn(look).map(({ ref, how, before, now }) => [ref, how, before?.words, now.words]), [
    ["museum", "changed", { value: "10:00" }, { "": "Museum", value: "11:30" }],
  ]);
  assert.deepEqual(outlineIn(look), OUTLINE);
  assert.ok(frames.at(-1)?.includes("Total: 0"), "the page was watched up to the later press's answer");
  assert.deepEqual(shownOf(frames), [], "nothing of it on the page");
  assert.deepEqual(errors, []);
});
