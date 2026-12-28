// What an older build of this plugin left on a person's device, and the surface opened there by the build of now, printed and
// checked. Real: Pi Roam's server, its page, Chromium, and the records, which that build wrote. Stands in: the model, scripted.
// With `take` it keeps the device of the build of now too (README.md, "Before you publish").
import assert from "node:assert/strict";
import { PRESS } from "./estimate.ts";
import { requireChromium } from "./chromium.ts";
import { closing, runDemo } from "./limits.ts";
import { BUILDS, LEFT, openDevice, takeDevice } from "./saved-device.ts";

const say = (step: string, what: string) => { console.log(`${step}: ${what}`); };

async function show(build: string): Promise<void> {
  const older = await openDevice(build);
  const close = closing("Pi Roam, its browser and the scripted model", older.close);
  const { hers } = older;
  say("left on the device", `by a page of the build ${build}, gone before Pi Roam had it`);
  for (const { store, value } of older.left) say(`    ${store}`, JSON.stringify(value));
  assert.deepEqual(older.unread, [], "stores whose record this build does not read");
  say("opened", "by the build of now, on that device: it read the record of every store");
  assert.deepEqual(await older.refused(), []);
  const lines = await older.lines();
  say("the lines", lines.join(" | "));
  assert.deepEqual(lines.slice(0, 2), [LEFT.typed, LEFT.newLine]);
  say("offered to be copied", (await older.offered()).join(" | "));
  assert.deepEqual(await older.offered(), [LEFT.offered]);
  await hers.reload();
  const [comment, question] = [await older.commenting("castle"), await older.asking("dinner")];
  say("after one more reload", `the comment begun on the castle: "${String(comment)}"; the question begun on the dinner: "${question}"`);
  assert.deepEqual([comment, question], [LEFT.commentBegun, LEFT.questionBegun]);
  const asked = await older.asked();
  const times = (words: string) => asked.filter((one) => one.includes(words)).length;
  const presses = asked.filter((one) => PRESS.test(one)).length;
  say("Exo got", `the press on Go ${String(presses)} time; ${[LEFT.comment, LEFT.question, LEFT.questionOnAll].map((words) => `"${words}" ${String(times(words))} time`).join("; ")}`);
  assert.deepEqual([presses, times(LEFT.comment), times(LEFT.question), times(LEFT.questionOnAll)], [1, 1, 1, 1]);
  assert.deepEqual([hers.errors(), older.server.errors], [[], []]);
  await close();
  say("ok", "shared-page#acceptance-safe-device: the letters stand in their line, and the press went to Exo once");
}

requireChromium();
const [what = "show", ...more] = process.argv.slice(2);
runDemo(async () => {
  if (more.length > 0 || !["show", "take"].includes(what)) throw new Error("usage: surface-device [take]");
  if (what === "take") {
    say("kept", `test/saved/device-${await takeDevice()}.json and .sql`);
    return;
  }
  assert.ok(BUILDS.length > 0, "no older device is kept");
  for (const build of BUILDS) await show(build);
});
