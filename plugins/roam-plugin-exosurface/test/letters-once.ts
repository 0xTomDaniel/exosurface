// What became of the letters a person typed, once all is decided, for the tests: each is in its line or offered, once.
import assert from "node:assert/strict";
import { drawn, same, saved, type Surface, until } from "./writing-live.ts";

/** What the page offers with Copy. */
export const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
/** How much the newest page's record on the device has on its way. */
const WAITING = `Object.entries(localStorage).filter(([key]) => key.includes("exosurface.surfaces.letters:")).map(([, kept]) => JSON.parse(kept)).sort((one, two) => two.lastUse - one.lastUse)[0]?.value.sittings.length ?? 0`;

/** What stands and what is offered once all is decided: an act goes when all before it are decided and all letters are home. */
export async function decided(ann: Surface) {
  await ann.putCaret("a");
  await ann.press("Enter");
  await ann.typeEach("Later");
  await until("a later act is saved", async () => (await saved(ann)).includes("Later"));
  const lines = (await saved(ann)).map((words) => words ?? "").filter((words) => words !== "Later");
  await until("the page shows what is saved", async () => same((await drawn(ann)).filter((words) => words !== "Later"), lines));
  await until("the device keeps nothing to bring home", async () => (await ann.browser.evaluate<number>(WAITING)) === 0);
  assert.deepEqual(ann.errors(), []);
  return { lines, offered: await ann.browser.evaluate<readonly string[]>(OFFERED) };
}
/** Each of `typed` is there once, in a line or offered. */
export const isOnce = (typed: readonly string[], now: Awaited<ReturnType<typeof decided>>) => {
  const all = [...now.lines, ...now.offered].join("\n");
  assert.deepEqual(typed.map((words) => [words, all.split(words).length - 1]), typed.map((words) => [words, 1]), JSON.stringify(now));
};
