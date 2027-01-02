// What became of the letters a person typed, once all is decided, for the tests: each is in its line or offered, once.
import assert from "node:assert/strict";
import { deviceOf, Letters, nameOf } from "./on-device.ts";
import { drawn, same, saved, type Surface, until } from "./writing-live.ts";

/** What the page offers with Copy. */
export const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
/** How much the newest page has on its way, as the device keeps it; undefined: it has no record of letters, which a page takes away once it has nothing to keep and took nothing over. */
async function waiting({ browser }: Surface, first?: string): Promise<number | undefined> {
  const records = Object.entries(await deviceOf(browser, first)).filter(([key]) => nameOf(key) === "letters").map(([, record]) => record);
  const [newest] = records.toSorted((one, two) => two.lastUse - one.lastUse);
  return newest && Letters.parse(newest.value).sittings.length;
}

/** What stands and what is offered once all is decided: an act goes when all before it are decided and all letters are home. `hasLine`: of which words the page shows a line. */
export async function decided(ann: Surface, hasLine: (words: string) => boolean = () => true) {
  await ann.putCaret("a");
  await ann.press("Enter");
  await ann.typeEach("Late");
  // In the turn of a letter the device has it: so the record is where it is looked for, and when it is gone later, all is saved.
  assert.ok(((await waiting(ann, `document.execCommand("insertText", false, "r")`)) ?? 0) > 0, "the device keeps a letter as it is typed");
  await until("a later act is saved", async () => (await saved(ann)).includes("Later"), async () => JSON.stringify({ saved: await saved(ann), offered: await ann.browser.evaluate(OFFERED) }));
  const lines = (await saved(ann)).map((words) => words ?? "").filter((words) => words !== "Later");
  await until("the page shows what is saved", async () => same((await drawn(ann)).filter((words) => words !== "Later" && hasLine(words)), lines.filter(hasLine)));
  await until("the device keeps nothing to bring home", async () => ((await waiting(ann)) ?? 0) === 0);
  assert.deepEqual(ann.errors(), []);
  return { lines, offered: await ann.browser.evaluate<readonly string[]>(OFFERED) };
}
/** Each of `typed` is there once, in a line or offered. */
export const isOnce = (typed: readonly string[], now: Awaited<ReturnType<typeof decided>>) => {
  const all = [...now.lines, ...now.offered].join("\n");
  assert.deepEqual(typed.map((words) => [words, all.split(words).length - 1]), typed.map((words) => [words, 1]), JSON.stringify(now));
};
