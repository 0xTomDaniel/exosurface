// A Delete over words dragged through a bullet that holds a line not saved yet, in real browsers on a surface in Pi Roam: that line's
// letters are in it when it stays, gone with it when it goes, and there again when the Delete is refused; and the Delete is sent.
import assert from "node:assert/strict";
import { it } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert } from "./every-kind.ts";
import { decided } from "./letters-once.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { drawn, hold, line, same, until } from "./writing-live.ts";

const openSurface = await oneServer();
const bullet = { type: "text", text: true, value: { as: "bullet" } } as const;
const BLOCKS = [line("a", "Pack the bags"), line("b", "Book the train"), insert("shop", bullet, { "": "Shop for food" }), insert("milk", bullet, { "": "Milk and eggs" }, "shop"), line("d", "Leave the keys")];
const ALL = ["Pack the bags", "Book the train", "Shop for food", "Milk and eggs", "Buy bread", "Leave the keys"];

/** What is selected, the lines once the Delete is taken, and the line that Bob writes in to have it refused, with that line then. */
const KINDS: readonly (readonly [what: string, from: Letter, to: Letter, taken: readonly string[], bobs: Letter, his: string])[] = [
  ["goes with its bullet", ["b", 5], ["d", 5], ["Pack the bags", "Book  the keys"], ["d", 3], "Leasve the keys"],
  ["goes from the bullet that the rest is joined into", ["shop", 5], ["d", 5], ["Pack the bags", "Book the train", "Shop  the keys"], ["d", 3], "Leasve the keys"],
  ["stays in the bullet, whose first words go", ["b", 5], ["shop", 4], ["Pack the bags", "Book ", " for food", "Milk and eggs", "Buy bread", "Leave the keys"], ["shop", 3], "Shosp for food"],
  ["stays in the bullet, whose last words go", ["shop", 5], ["milk", 4], ["Pack the bags", "Book the train", "Shop ", " and eggs", "Buy bread", "Leave the keys"], ["milk", 3], "Milsk and eggs"],
];
for (const [what, from, to, taken, [bobs, at], his] of KINDS) for (const isRefused of [false, true]) for (const isLoaded of [false, true])
  void it(`rule: a Delete over dragged words, and a line not saved yet ${what}: ${isRefused ? "refused" : "taken"}, ${isLoaded ? "the page loaded again before the answer" : "the page left open"}: its letters are where they belong, once`, { skip }, async (t) => {
    const ann = await openSurface(BLOCKS, WIDE);
    t.after(() => ann.close());
    await ann.putCaret("milk");
    const { release } = await hold(ann);
    await ann.press("Enter");
    await ann.typeEach("Buy bread");
    await dragWordsOn(ann.browser).selects([from, to]);
    await ann.press("Delete");
    await until("the page shows it done", async () => same(await drawn(ann), taken), async () => JSON.stringify(await drawn(ann)));
    if (isRefused) {
      const bob = await ann.another("Bob");
      await bob.putCaret(bobs, at);
      await bob.typeEach("s");
      await ann.saved((now) => { assert.equal(now.get(bobs)?.words[""], his); });
    }
    if (isLoaded) await ann.browser.reload();
    else await release();
    const lines = isRefused ? ALL.map((words) => (words === BLOCKS.find(({ block }) => block.ref === bobs)?.words[""] ? his : words)) : taken;
    assert.deepEqual(await decided(ann), { lines, offered: [] });
  });
for (const [what, from, to, taken] of KINDS) void it(`rule: a Delete over dragged words, and a line not saved yet ${what}: Undo brings all back with its letters, once, and Redo does the Delete again`, { skip }, async (t) => {
  const ann = await openSurface(BLOCKS, WIDE), { undo, redo } = undoingOn(ann.browser);
  t.after(() => ann.close());
  const shows = (lines: readonly string[]) => until(`shown: ${lines.join(" | ")}`, async () => same(await drawn(ann), lines), async () => JSON.stringify(await drawn(ann)));
  await ann.putCaret("milk");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  await dragWordsOn(ann.browser).selects([from, to]);
  await ann.press("Delete");
  await shows(taken);
  await release();
  await undo();
  await shows(ALL);
  await redo();
  await shows(taken);
  await undo();
  await shows(ALL);
  assert.deepEqual(await decided(ann), { lines: ALL, offered: [] });
});
