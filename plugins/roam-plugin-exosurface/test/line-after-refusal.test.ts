// A line that a person makes while an act of theirs is on its way, and that act is then refused, in real browsers on a surface in
// Pi Roam: the line stands where they made it, with every letter once, and they write on in it.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { OFFERED } from "./letters-once.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { hold, line, same, saved, seen, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const COLUMNS: readonly Insert[] = [
  line("a", "Pack the bags"), insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", COLUMN, { "": "" }, "set"),
  insert("p", plain, { "": "Water the plants" }, "left"), insert("q", plain, { "": "Feed the cat" }, "left"), insert("right", COLUMN, { "": "" }, "set"),
  insert("r", plain, { "": "Take the lamp" }, "right"), line("z", "Go home"),
];
/** The first column with a title: it closes with that, beside one without. */
const titled = (gone = "") => COLUMNS.filter(({ block }) => block.ref !== gone).map((one) => (one.block.ref === "left" ? { ...one, words: { "": "Morning" } } : one));
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go home now")];
type Hands = ReturnType<typeof dragWordsOn>;
interface Story {
  readonly blocks: readonly Insert[];
  /** What she does first, and where Bob writes a letter after the third, so that it is refused. */
  readonly does: (ann: Surface, mouse: Hands) => Promise<unknown>;
  readonly bobs?: string | undefined;
  /** Or what Exo does, so that it is. */
  readonly exos?: Edit;
  /** The line she goes on from. */
  readonly from?: string;
  /** What of the refused act is offered. */
  readonly offered?: readonly string[];
  /** All lines with words once it is refused; `NEW` is hers. */
  readonly now: readonly string[];
}
type Edit = Parameters<Surface["exo"]["act"]>[number];
const NEW = "<new>";
const selects = (from: Letter, to: Letter, typed?: string) => async (ann: Surface, mouse: Hands) => {
  await mouse.selects([from, to]);
  if (typed === undefined) await ann.press("Delete");
  else for (const letter of typed) await mouse.letter(letter);
};
const deletes = (ref: string) => async ({ browser }: Surface) => {
  await handleOn(browser).press(ref);
  await handleOn(browser).choose("Delete");
};
const IN_COLUMNS = ["Pack the bags", NEW, "Water the plants", "Feed the cat", "Takse the lamp", "Go home"];
const A_DELETE: Story = { blocks: COLUMNS, does: selects(["a", 5], ["r", 5]), bobs: "r", now: IN_COLUMNS };
const STORIES: Readonly<Record<string, Story>> = {
  "a delete into a column": A_DELETE,
  "a delete that closes a titled column": { blocks: titled(), does: selects(["a", 5], ["r", 5]), bobs: "r", now: ["Pack the bags", NEW, "Morning", ...IN_COLUMNS.slice(2)] },
  "a titled column's only block that is deleted by its menu": { blocks: titled("q"), does: deletes("p"), bobs: "p", from: "r", now: ["Pack the bags", "Morning", "Watser the plants", "Take the lamp", NEW, "Go home"] },
  "words typed over a selection into a column": { blocks: COLUMNS, does: selects(["a", 5], ["r", 5], "zz"), bobs: "r", offered: ["zz"], now: IN_COLUMNS },
  "a delete over plain lines": { blocks: LINES, does: selects(["a", 5], ["c", 5]), bobs: "c", now: ["Pack the bags", NEW, "Book the train", "Locsk the door", "Leave the keys", "Go home now"] },
  "a block that is moved out of a column": {
    blocks: COLUMNS, does: ({ browser }) => handleOn(browser).drag("p", { below: "a" }), exos: { do: "move", ref: "p", parent: "left", before: null },
    now: ["Pack the bags", NEW, "Feed the cat", "Water the plants", "Take the lamp", "Go home"],
  },
  "a column's only block that is deleted by its menu": { blocks: COLUMNS, does: deletes("r"), bobs: "r", from: "p", now: ["Pack the bags", "Water the plants", NEW, "Feed the cat", "Takse the lamp", "Go home"] },
  "a Backspace that joins two lines": {
    blocks: LINES, does: async (ann) => { await ann.putCaret("b", 0); await ann.press("Backspace"); }, exos: { do: "turn", ref: "b", block: { type: "input", text: true, value: { holds: "number", value: 1, unit: "" } } },
    now: ["Pack the bags", NEW, "Book the train", "Lock the door", "Leave the keys", "Go home now"],
  },
};
/** She has done it and made `lines` new lines after it, all on its way, and Bob wrote where it is refused. */
async function onItsWay(t: TestContext, { blocks, does, bobs, exos, from = "a" }: Story, typed: readonly string[]) {
  const ann = await openSurface(blocks, WIDE), mouse = dragWordsOn(ann.browser);
  t.after(() => ann.close());
  const bob = await ann.another("Bob");
  if (bobs !== undefined) await bob.putCaret(bobs, 3);
  await ann.putCaret(from);
  const { release } = await hold(ann);
  await does(ann, mouse);
  await ann.putCaret(from);
  for (const words of typed) {
    await ann.press("Enter");
    for (const letter of words) await mouse.letter(letter);
  }
  return { ann, mouse, release, meanwhile: async () => {
    if (exos !== undefined) assert.ok((await ann.exo.act(exos)).ok);
    if (bobs === undefined) return;
    await bob.typeEach("s");
    await ann.saved((now) => { assert.match(now.get(bobs)?.words[""] ?? "", /^...s/); });
  } };
}
const withWords = (all: readonly (string | undefined)[]) => all.filter((words) => words !== undefined && words !== "");
const at = ({ browser }: Surface) => browser.evaluate<string>(`((one) => (one ? one.textContent.slice(0, getSelection().focusOffset) + "|" + one.textContent.slice(getSelection().focusOffset) : "no line"))(document.activeElement.closest(".txt"))`);
/** These lines stand there, on the page and saved, and only `offered` is offered. */
async function stands(ann: Surface, lines: readonly string[], offered: readonly string[] = []) {
  await until(`saved: ${lines.join(" | ")}`, async () => same(withWords(await saved(ann)), lines), async () => JSON.stringify({ saved: withWords(await saved(ann)), shown: await seen(ann), offered: await ann.browser.evaluate(OFFERED), at: await at(ann) }));
  await until(`shown: ${lines.join(" | ")}`, async () => same(withWords(await seen(ann)), lines), async () => JSON.stringify(await seen(ann)));
  assert.deepEqual(await ann.browser.evaluate(OFFERED), offered);
  assert.deepEqual(ann.errors(), []);
}
const having = (now: readonly string[], ...made: readonly string[]) => now.flatMap((one) => (one === NEW ? made : [one]));

for (const [what, story] of Object.entries(STORIES)) {
  void it(`rule: a line made while ${what} is on its way stands where it was made once that is refused, and what is typed through the refusal and after it goes on in it`, { skip }, async (t) => {
    const { ann, mouse, release, meanwhile } = await onItsWay(t, story, ["late"]);
    await meanwhile();
    await release();
    let typed = "late";
    for (const letter of "rabcdefghijklmnopqrstuvwxyz") {
      await mouse.letter(letter);
      typed += letter;
      // A quick hand's pace, no wait for anything: the refusal is to come between two of them.
      await sleep(12);
    }
    await stands(ann, having(story.now, typed), story.offered);
    assert.equal(await at(ann), `${typed}|`);
    await mouse.letter("n");
    await stands(ann, having(story.now, `${typed}n`), story.offered);
  });
  void it(`rule: the same while only the new line waits, after ${what} was refused`, { skip }, async (t) => {
    const { ann, mouse, release, meanwhile } = await onItsWay(t, story, ["late"]);
    await meanwhile();
    await release(`"do":"insert"`);
    await until("refused", async () => same((await seen(ann)).filter((one) => story.now.includes(one)), story.now.filter((one) => one !== NEW)), async () => JSON.stringify(await seen(ann)));
    await mouse.letter("r");
    await until("the letter is in her line", async () => (await at(ann)) === "later|", () => at(ann));
    await mouse.letter("s");
    assert.equal(await at(ann), "laters|");
    assert.deepEqual(withWords(await seen(ann)), having(story.now, "laters"));
    await release();
    await stands(ann, having(story.now, "laters"), story.offered);
    assert.equal(await at(ann), "laters|");
  });
  void it(`rule: two lines made while ${what} is on its way stand one after the other where they were made once that is refused`, { skip }, async (t) => {
    const { ann, mouse, release, meanwhile } = await onItsWay(t, story, ["late", "later"]);
    await meanwhile();
    await release();
    await stands(ann, having(story.now, "late", "later"), story.offered);
    await mouse.letter("n");
    await stands(ann, having(story.now, "late", "latern"), story.offered);
  });
}
void it("rule: a line made while a delete into a column is on its way stands where it was made once that is taken", { skip }, async (t) => {
  const { ann, mouse, release } = await onItsWay(t, A_DELETE, ["late"]);
  await release();
  await mouse.letter("r");
  await stands(ann, ["Pack ", "later", "the lamp", "Go home"]);
});
void it("rule: a line made in a column, which another takes away with all in it while she writes, is offered whole once a delete before it is refused, and no other line gets the next letters", { skip }, async (t) => {
  const { ann, mouse, release, meanwhile } = await onItsWay(t, { ...A_DELETE, does: selects(["p", 5], ["q", 4]), from: "p", bobs: undefined, exos: { do: "remove", ref: "set" } }, ["late"]);
  await meanwhile();
  await release();
  await until("it is offered", async () => same(await ann.browser.evaluate(OFFERED), ["late"]), async () => JSON.stringify([await ann.browser.evaluate(OFFERED), await seen(ann)]));
  await until("the page has heard of the refusal", async () => (await at(ann)) === "no line", () => at(ann));
  for (const letter of "more") await mouse.letter(letter);
  assert.equal(await at(ann), "no line");
  // Something that comes after those letters: by then they would be saved too.
  assert.ok((await ann.exo.act(line("last", "From Exo"))).ok);
  await stands(ann, ["Pack the bags", "Go home", "From Exo"], ["late"]);
});
void it("rule: the line made while a delete was refused is taken back by Ctrl+Z, and comes again where it stood", { skip }, async (t) => {
  const { ann, release, meanwhile } = await onItsWay(t, A_DELETE, ["late"]), { undo, redo } = undoingOn(ann.browser);
  await meanwhile();
  await release();
  await stands(ann, having(IN_COLUMNS, "late"));
  await undo();
  await stands(ann, having(IN_COLUMNS));
  await redo();
  await stands(ann, having(IN_COLUMNS, "late"));
});
