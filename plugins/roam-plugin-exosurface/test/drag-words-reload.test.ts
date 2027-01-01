// Words of several lines taken out, and the page loaded again before the server answers or not, in real browsers on a surface in Pi Roam:
// no letter a person typed goes without being on the page, saved or offered with Copy.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { drawn, hold, line, saved, same, until } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go home now")];
const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
/** How much the newest page's record on the device has on its way. */
const WAITING = `Object.entries(localStorage).filter(([key]) => key.includes("exosurface.surfaces.letters:")).map(([, kept]) => JSON.parse(kept)).sort((one, two) => two.lastUse - one.lastUse)[0]?.value.sittings.length ?? 0`;
type Ann = Awaited<ReturnType<typeof openSurface>>;

/** What becomes of the page before any answer came. */
const WAYS = {
  "loaded again": async ({ browser }: Ann) => { await browser.reload(); },
  "closed and opened later": async ({ browser }: Ann) => {
    const address = await browser.evaluate<string>("location.href");
    await browser.open("about:blank");
    await browser.open(address);
  },
  "left open": async (_: Ann, release: () => Promise<unknown>) => { await release(); },
} as const;
type Way = keyof typeof WAYS;

/** One selection from a place on, where a number is a letter of the new line, what takes it out, and what is typed then. */
type Goes = readonly [from: number | Letter, to: number | Letter, typed: string, by?: "menu"];
const CHECK = insert("d", { type: "input", text: true, value: { holds: "check", value: true } }, { "": "Leave the keys" });
/** Ann writes a line behind B that is not sent, and deletes; then Bob changes `bobs`, a line she deletes from, unless it is null. */
async function deleted(t: TestContext, goes: readonly Goes[], { bobs = "d", isCheck = false }: { readonly bobs?: "c" | "d" | null; readonly isCheck?: boolean } = {}) {
  const ann = await openSurface(isCheck ? LINES.map((one) => (one.block.ref === "d" ? CHECK : one)) : LINES, WIDE);
  t.after(() => ann.close());
  const mouse = dragWordsOn(ann.browser), hand = handleOn(ann.browser);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  const at = (place: number | Letter): Letter => (typeof place === "number" ? [made, place] : place);
  for (const [from, to, typed, by] of goes) {
    await mouse.selects([at(from), at(to)]);
    if (by === "menu") {
      await hand.press(made);
      await hand.choose("Delete");
    } else await ann.press("Delete");
    await ann.typeEach(typed);
  }
  if (bobs !== null) {
    const bob = await ann.another("Bob");
    await bob.putCaret(bobs, 3);
    await bob.typeEach("s");
    await ann.saved((now) => { assert.equal(now.get(bobs)?.words[""], bobs === "d" ? "Leasve the keys" : "Locsk the door"); });
  }
  const before = await drawn(ann);
  assert.ok(!(await saved(ann)).some((words) => words?.includes("Buy")), "nothing of it was sent");
  return { ann, before, release };
}
/** What stands and what is offered once all is decided: an act goes when all before it are decided and all letters are home. */
async function decided({ ann }: Pick<Awaited<ReturnType<typeof deleted>>, "ann">) {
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
const isOnce = (typed: readonly string[], now: Awaited<ReturnType<typeof decided>>) => {
  const all = [...now.lines, ...now.offered].join("\n");
  assert.deepEqual(typed.map((words) => [words, all.split(words).length - 1]), typed.map((words) => [words, 1]), JSON.stringify(now));
};

const D: Letter = ["d", 5];
const KINDS: readonly (readonly [what: string, goes: readonly Goes[], typed: readonly string[], offered: readonly string[], isCheck?: true])[] = [
  ["a Delete from inside a new line", [[4, D, ""]], ["Buy", "bread"], []],
  ["a Delete over a whole new line", [[["b", 5], D, ""]], ["Buy", "bread"], []],
  ["a Delete whose ends stay two lines", [[4, D, ""]], ["Buy", "bread"], [], true],
  ["Delete in the menu of blocks, a new line the first", [[4, D, "", "menu"]], ["Buy", "bread"], []],
  ["two Deletes on top of each other", [[4, D, "ZZ"], [2, ["e", 3], "YY"]], ["Buy", "bread", "ZZ", "YY"], ["YY", "ZZ"]],
];
for (const way of Object.keys(WAYS) as Way[])
  for (const [what, goes, typed, offered, isCheck = false] of KINDS) void it(`rule: ${what}, the page ${way} before the answer, and refused: every letter typed is in its line or offered, once`, { skip }, async (t) => {
    const on = await deleted(t, goes, { isCheck, bobs: isCheck ? "c" : "d" });
    await WAYS[way](on.ann, on.release);
    const now = await decided(on);
    isOnce(typed, now);
    assert.ok(now.lines.includes("Buy bread"), JSON.stringify(now));
    assert.deepEqual(now.offered.toSorted(), offered);
  });

for (const [what, goes, , , isCheck = false] of KINDS) void it(`rule: ${what}, the page loaded again before the answer, and taken: the lines are as they were shown, and nothing is offered`, { skip }, async (t) => {
  const on = await deleted(t, goes, { isCheck, bobs: null });
  await WAYS["loaded again"](on.ann);
  assert.deepEqual(await decided(on), { lines: on.before, offered: [] });
});

void it("rule: another tab of the browser takes the surface before the answer to a Delete that is refused, and the first takes it back: every letter typed is in its line, once, in both", { skip }, async (t) => {
  const on = await deleted(t, [[4, D, ""]]);
  const { browser } = on.ann;
  const second = `window.second?.document`;
  await browser.call("Runtime.evaluate", { expression: "window.second = open(location.href); undefined", userGesture: true });
  await browser.wait(`[...${second}?.querySelectorAll(".sheet .txt") ?? []].some((one) => one.textContent === "Buy bread")`);
  assert.deepEqual(await browser.evaluate(`[...${second}.querySelectorAll('.refused[role="group"] .said')].length`), 0);
  await on.release();
  const use = `[...document.querySelectorAll("button")].find((one) => one.textContent === "Use it here")`;
  await browser.wait(`${use}?.checkVisibility()`);
  await browser.evaluate(`${use}.click()`);
  const now = await decided(on);
  assert.deepEqual(now, { lines: ["Pack the bags", "Book the train", "Buy bread", "Lock the door", "Leasve the keys", "Go home now"], offered: [] });
});
