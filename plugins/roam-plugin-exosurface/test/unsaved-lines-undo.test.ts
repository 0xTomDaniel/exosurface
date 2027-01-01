// Whole lines deleted of which one is not saved yet, and Ctrl+Z, in real browsers on a surface in Pi Roam: shared-page#acceptance-range-undo.
// The server's answers are held until the lines are deleted.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { hold, line, offeredBy, saved, same, until } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = ["Pack the bags", "Book the train", "Lock the door", "Leave the keys"];
const REFS = ["a", "b", "c", "d"];

/** An emptied surface shows a line to write in, which is in no document. */
const shownOf = (lines: readonly string[]) => (lines.length === 0 ? [""] : lines);
/** Ann writes `typed` in new lines behind B, of which the server has nothing yet. */
async function written(t: TestContext, typed: readonly string[]) {
  const ann = await openSurface(REFS.map((ref, n) => line(ref, LINES[n] ?? "")), WIDE);
  t.after(() => ann.close());
  const { browser } = ann, hers = keepingOn(browser), hand = handleOn(browser);
  await ann.putCaret("b");
  const { release } = await hold(ann);
  const made: string[] = [];
  for (const words of typed) {
    await ann.press("Enter");
    await ann.typeEach(words);
    made.push(await browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`));
  }
  const all = LINES.toSpliced(2, 0, ...typed);
  await hers.shows(all);
  return {
    ann, hers, hand, release, all, first: made[0] ?? "", ...undoingOn(browser),
    /** What the page shows, and what is saved once all is decided; nothing is offered. */
    stands: async (lines: readonly string[]) => {
      await hers.shows(shownOf(lines));
      await until(`saved: ${lines.join(" | ")}`, async () => same(await saved(ann), lines), async () => JSON.stringify(await saved(ann)));
      assert.deepEqual(await offeredBy(ann), []);
    },
  };
}
type On = Awaited<ReturnType<typeof written>>;
/** From the first new line to D. */
const chosen = async ({ hers, first }: On) => {
  await hers.hold(first, "shift");
  await hers.hold("d", "shift");
};
const byMenu = async (on: On) => {
  await chosen(on);
  await on.hand.press(on.first);
  await on.hand.choose("Delete");
};
const WAYS: readonly (readonly [how: string, typed: readonly string[], deletes: (on: On) => Promise<void>, left: readonly string[]])[] = [
  ["the menu, with the lines below", ["Buy bread"], byMenu, LINES.slice(0, 2)],
  ["the menu, two new lines and those below", ["Buy bread", "Buy milk"], byMenu, LINES.slice(0, 2)],
  ["the menu, alone", ["Buy bread"], async ({ hand, first }) => { await hand.press(first); await hand.choose("Delete"); }, LINES],
  ["the key, with the lines below", ["Buy bread"], async (on) => {
    // The key takes whole blocks only while the cursor is in no line.
    await on.ann.browser.evaluate("document.activeElement.blur()");
    await chosen(on);
    await on.ann.press("Delete");
  }, LINES.slice(0, 2)],
  ["Clear all but kept", ["Buy bread"], async ({ hers }) => { await hers.bar("Clear all but kept"); }, []],
];
for (const [how, typed, deletes, left] of WAYS) for (const when of ["once it is taken", "before it is"] as const)
  void it(`acceptance-range-undo: a line not saved yet deleted by ${how}, Undo pressed ${when}: it is back with its words, once; Redo takes it out, and Undo brings it back`, { skip }, async (t) => {
    const on = await written(t, typed);
    await deletes(on);
    await on.hers.shows(shownOf(left));
    if (when === "before it is") await on.undo();
    await on.release();
    if (when === "once it is taken") {
      await on.stands(left);
      await on.undo();
    }
    await on.stands(on.all);
    await on.redo();
    await on.stands(left);
    await on.undo();
    await on.stands(on.all);
    // What was typed before the delete is a step of its own still.
    await on.undo();
    await on.stands(on.all.with(1 + typed.length, ""));
    assert.deepEqual(on.ann.errors(), []);
  });

void it("acceptance-range-undo: a line not saved yet, deleted by the menu with the lines below, and refused: its words are there once, and no Undo or Redo takes them twice or loses them", { skip }, async (t) => {
  const on = await written(t, ["Buy bread"]);
  await byMenu(on);
  await on.hers.shows(LINES.slice(0, 2));
  const bob = await on.ann.another("Bob");
  await bob.putCaret("d", 3);
  await bob.typeEach("s");
  await on.ann.saved((now) => { assert.equal(now.get("d")?.words[""], "Leasve the keys"); });
  await on.release();
  const all = on.all.with(-1, "Leasve the keys");
  await on.stands(all);
  await on.undo();
  await on.redo();
  await on.stands(all);
  assert.deepEqual(on.ann.errors(), []);
});

void it("acceptance-range-undo: a line not saved yet in a card that is deleted by the menu: it is back in the card with its words, once; Redo takes it out, and Undo brings it back", { skip }, async (t) => {
  const ann = await openSurface([line("a", "Pack the bags"), insert("g", { type: "group", text: true, value: { as: "card" } }, { "": "Trip" }), insert("b", plain, { "": "Book the train" }, "g"), line("d", "Leave the keys")], WIDE);
  t.after(() => ann.close());
  const hers = keepingOn(ann.browser), hand = handleOn(ann.browser), { undo, redo } = undoingOn(ann.browser);
  /** The card shows its title in no line. */
  const seenOf = (lines: readonly string[]) => lines.filter((words) => words !== "Trip");
  const stands = async (lines: readonly string[]) => {
    await hers.shows(seenOf(lines));
    await until(`saved: ${lines.join(" | ")}`, async () => same(await saved(ann), lines), async () => JSON.stringify(await saved(ann)));
    assert.deepEqual(await offeredBy(ann), []);
  };
  const [all, left] = [["Pack the bags", "Trip", "Book the train", "Buy bread", "Leave the keys"], ["Pack the bags", "Leave the keys"]];
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  await hers.shows(seenOf(all));
  await hand.press("g");
  await hand.choose("Delete");
  await hers.shows(left);
  await release();
  await stands(left);
  await undo();
  await stands(all);
  await redo();
  await stands(left);
  await undo();
  await stands(all);
  assert.deepEqual(ann.errors(), []);
});
