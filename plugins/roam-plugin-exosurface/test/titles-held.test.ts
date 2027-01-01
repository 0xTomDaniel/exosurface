// Columns with titles and what a person typed that the server has not got yet, in real browsers on a surface in Pi Roam: the words from a
// title on are taken out or typed over, refused, undone, or the page is loaded again: each letter is in its line or offered, once.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { decided, isOnce, OFFERED } from "./letters-once.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { hold, line, same, saved, seen, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
const FIRST: readonly Insert[] = [
  line("a", "Pack the bags"), insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", COLUMN, { "": "Morning" }, "set"),
  insert("p", plain, { "": "Water the plants" }, "left"), insert("q", plain, { "": "Feed the cat" }, "left"), insert("right", COLUMN, { "": "Evening" }, "set"),
];
const TITLED = [...FIRST, insert("r", plain, { "": "Take the lamp" }, "right"), line("z", "Go home")];
const NOTHING_BELOW = [...FIRST, insert("nights", { type: "input", text: true, value: { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } } }, { "": "Nights" }, "right")];

/** The set of columns and a column without a title have no line. */
const hasLine = (words: string) => words !== "";
/** The line with the cursor, when a person sees it. */
const cursorIn = ({ browser }: Surface) => browser.evaluate<string | null>(`((line) => (line?.checkVisibility({ checkOpacity: true }) ? line.closest(".b").dataset.id : null))(document.activeElement.closest(".txt"))`);
async function open(t: TestContext, blocks: readonly Insert[]) {
  const ann = await openSurface(blocks, WIDE);
  t.after(() => ann.close());
  return { ann, mouse: dragWordsOn(ann.browser), hand: handleOn(ann.browser), ...undoingOn(ann.browser) };
}
/** Bob writes an "s" behind the third letter of that line, so that what Ann takes out there is refused. */
async function writesIn(ann: Surface, ref: string) {
  const bob = await ann.another("Bob");
  await bob.putCaret(ref, 3);
  await bob.typeEach("s");
  const said = TITLED.find(({ block }) => block.ref === ref)?.words[""] ?? "";
  const now = `${said.slice(0, 3)}s${said.slice(3)}`;
  await ann.saved((all) => { assert.equal(all.get(ref)?.words[""], now); });
  return now;
}
const shows = (ann: Surface, lines: readonly string[]) => until(`shown: ${lines.join(" | ")}`, async () => same(await seen(ann), lines), async () => JSON.stringify(await seen(ann)));

/** To where from the title's first letter, the line that has the cursor then ("new": one that was not there), the line Bob writes in, and the lines once it is taken. */
const KINDS: readonly (readonly [name: string, blocks: readonly Insert[], to: Letter, caret: string, bobs: string, taken: readonly string[]])[] = [
  ["into its column", TITLED, ["p", 6], "left", "p", ["Pack the bags", "ZZ", "the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"]],
  ["through its column", TITLED, ["r", 5], "r", "r", ["Pack the bags", "ZZthe lamp", "Go home"]],
  ["to the end of the next title, with no line below", NOTHING_BELOW, ["right", 7], "new", "right", ["Pack the bags", "Nights", "ZZ"]],
];
for (const [name, blocks, to, caret, bobs, taken] of KINDS) for (const isRefused of [false, true]) for (const isLoaded of [false, true])
  void it(`rule: typed over the words from the first letter of a column's title ${name}, the title with letters not saved yet: ${isRefused ? "refused" : "taken"}, ${isLoaded ? "the page loaded again before the answer" : "the page left open"}: each letter is in its line or offered, once`, { skip }, async (t) => {
    const { ann, mouse } = await open(t, blocks);
    await ann.putCaret("left");
    const { release } = await hold(ann);
    await ann.typeEach("QQ");
    await mouse.selects([["left", 0], to]);
    for (const letter of "ZZ") await mouse.letter(letter);
    const at = await cursorIn(ann);
    assert.equal(at !== null && !blocks.some(({ block }) => block.ref === at) ? "new" : at, caret);
    const his = isRefused ? await writesIn(ann, bobs) : undefined;
    if (isLoaded) await ann.browser.reload();
    else await release();
    if (!isRefused) await until("taken", async () => same((await saved(ann)).filter(Boolean), taken), async () => JSON.stringify(await saved(ann)));
    if (!isRefused && !isLoaded) {
      await sleep(500);
      assert.equal(await cursorIn(ann), at, "the cursor is still there");
    }
    const now = await decided(ann, hasLine);
    if (his === undefined) assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: taken, offered: [] });
    else {
      isOnce(["QQ", "ZZ", "Morning", his, "Feed the cat"], now);
      if (caret === "new") assert.deepEqual(now.offered, []);
    }
  });

for (const isLoaded of [false, true]) void it(`rule: a Delete from the line above over a column with a title whose letters are not saved yet, refused${isLoaded ? ", the page loaded again before the answer" : ""}: the title is back with its letters, once${isLoaded ? "" : ", and Undo and Redo take them out and bring them back"}`, { skip }, async (t) => {
  const { ann, mouse, undo, redo } = await open(t, TITLED);
  await ann.putCaret("left");
  const { release } = await hold(ann);
  await ann.typeEach("QQ");
  await mouse.selects([["a", 5], ["r", 5]]);
  await ann.press("Delete");
  await ann.says("a", "Pack ");
  const his = await writesIn(ann, "r");
  const all = (title: string) => ["Pack the bags", title, "Water the plants", "Feed the cat", "Evening", his, "Go home"];
  if (isLoaded) await ann.browser.reload();
  else {
    await release();
    await shows(ann, all("MorningQQ"));
    await undo();
    await shows(ann, all("Morning"));
    await redo();
    await shows(ann, all("MorningQQ"));
  }
  const now = await decided(ann, hasLine);
  assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: all("MorningQQ"), offered: [] });
});

for (const when of ["before it is saved", "once all is saved"] as const) void it(`acceptance-range-undo: the new last line, made by typing over two column titles, is deleted by the menu, Undo pressed ${when}: it is back with its words, once; Redo takes it out, and Undo brings it back`, { skip }, async (t) => {
  const { ann, mouse, hand, undo, redo } = await open(t, NOTHING_BELOW);
  const [left, all] = [["Pack the bags", "Nights"], ["Pack the bags", "Nights", "ZZ"]];
  const { release } = await hold(ann);
  await mouse.selects([["left", 0], ["right", 7]]);
  for (const letter of "ZZ") await mouse.letter(letter);
  await hand.press(await cursorIn(ann) ?? assert.fail("no cursor"));
  await hand.choose("Delete");
  const stands = async (lines: readonly string[]) => {
    await until(`saved: ${lines.join(" | ")}`, async () => same((await saved(ann)).filter(Boolean), lines), async () => JSON.stringify(await saved(ann)));
    await until("the page shows it", async () => same((await ann.lines()).map(({ words }) => words).filter(Boolean), lines), async () => JSON.stringify(await ann.lines()));
  };
  if (when === "before it is saved") await undo();
  await release();
  if (when === "once all is saved") {
    await stands(left);
    await undo();
  }
  await stands(all);
  await redo();
  await stands(left);
  await undo();
  await stands(all);
  const now = await decided(ann, hasLine);
  assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: all, offered: [] });
});

const FIELDS = {
  "a number": [{ holds: "number", value: 5, unit: "kg" }, ".val", "77.50  kg", "77.50 kg"],
  "a time": [{ holds: "time", value: "14:00" }, ".when", "4:45 pm", "16:45"],
} as const;
for (const [what, [value, part, written, sent]] of Object.entries(FIELDS)) for (const gone of ["left", "right"] as const)
  void it(`rule: ${what} is being written in a line of a column when Exo takes ${gone === "left" ? "the other column" : "its column"} away: what was written is in its field, saved or offered, once, and so after the page is loaded again`, { skip }, async (t) => {
    const { ann } = await open(t, [...TITLED.slice(0, -1), insert("rice", { type: "input", text: true, value }, { "": "Rice" }, "right"), line("z", "Go home")]);
    const { browser } = ann, field = ann.part("rice", part);
    await ann.wait(`${field}?.readOnly === false`);
    await browser.evaluate(`${field}.focus(); ${field}.select()`);
    await ann.typeEach(written);
    assert.ok((await ann.exo.act({ do: "remove", ref: gone })).ok);
    await ann.wait(`${ann.part(gone === "left" ? "p" : "r", ".txt")} === null`);
    /** In its field, as written or in its plain form, and among what is offered. */
    const there = async () => [await browser.evaluate<string | null>(`${field}?.value ?? null`), ...(await browser.evaluate<readonly string[]>(OFFERED))].filter((words) => words === written || words === sent);
    for (const when of ["at once", "loaded again"]) {
      if (when === "loaded again") await browser.reload();
      await until(`${when}: there`, async () => (await there()).length > 0);
      await sleep(700);
      assert.equal((await there()).length, 1, `${when}: ${JSON.stringify(await there())}`);
    }
    assert.deepEqual(ann.errors(), []);
  });

/** Empties the first column's title with Backspace, nothing of it sent until `release`, and waits until its line is gone and the page had the time to see that. */
async function emptied(ann: Pick<Surface, "browser" | "part" | "press" | "putCaret" | "wait">) {
  await ann.putCaret("q");
  await ann.putCaret("left");
  const { release } = await hold(ann);
  for (let left = "Morning".length; left > 0; left--) await ann.press("Backspace");
  await ann.putCaret("q");
  await ann.wait(`${ann.part("left", ".txt")} === null`);
  await ann.browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(done, 100))))");
  return release;
}
const titleIs = ({ browser, part }: Pick<Surface, "browser" | "part">, words: string) =>
  until(`the title is ${words}`, () => browser.evaluate<boolean>(`${part("left", ".txt")}?.textContent === ${JSON.stringify(words)}`));
void it("rule: a column's title is emptied and its line goes while nothing reaches the server: Undo brings it back at once, a press in it and a letter are taken, and all is saved once the connection is back", { skip }, async (t) => {
  const { ann, undo } = await open(t, TITLED);
  const release = await emptied(ann);
  await undo();
  await titleIs(ann, "Morning");
  await ann.click(ann.part("left", ".txt"));
  await ann.typeEach("K");
  await ann.says("left", "MorningK");
  await release();
  const now = await decided(ann, hasLine);
  assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: TITLED.flatMap(({ words }) => words[""] ?? []).map((words) => (words === "Morning" ? "MorningK" : words)), offered: [] });
});

void it("rule: a column's title is emptied by one who may not edit any more before it is saved: it is back in its line without a reload", { skip }, async (t) => {
  const { ann } = await open(t, TITLED);
  const bob = await ann.another("Bob");
  const release = await emptied(bob);
  await ann.role(bob, "viewer");
  await bob.wait(`${bob.part("q", ".txt")}.contentEditable === "false"`);
  await release();
  await titleIs(bob, "Morning");
  assert.equal((await ann.exo.read()).blocks.find(({ ref }) => ref === "left")?.words[""], "Morning");
  assert.deepEqual(ann.errors(), []);
});

void it("rule: a Delete from the line above into the column behind, whose title goes with it: what is left there is a line to type in before the answer too, and a line written above it meanwhile is saved, with the cursor in it", { skip }, async (t) => {
  const { ann, mouse } = await open(t, TITLED);
  const { release } = await hold(ann);
  await mouse.selects([["a", 5], ["r", 5]]);
  await ann.press("Delete");
  await shows(ann, ["Pack ", "the lamp", "Go home"]);
  await ann.putCaret("a");
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const at = await cursorIn(ann), all = ["Pack ", "Buy bread", "the lamp", "Go home"];
  await shows(ann, all);
  await release();
  await until("saved", async () => same(await saved(ann), all), async () => JSON.stringify(await saved(ann)));
  await sleep(500);
  await shows(ann, all);
  assert.equal(await cursorIn(ann), at);
  const now = await decided(ann);
  assert.deepEqual(now, { lines: all, offered: [] });
});

void it("rule: a column's title is emptied and its line goes, and Undo brings it back: a press in it and a letter as soon as its line is there are taken, and every letter is there once", { skip }, async (t) => {
  const { ann, undo } = await open(t, TITLED);
  await ann.putCaret("left");
  for (let left = "Morning".length; left > 0; left--) await ann.press("Backspace");
  await ann.saved((now) => { assert.equal(now.get("left")?.words[""], ""); });
  await ann.putCaret("q");
  await ann.wait(`${ann.part("left", ".txt")} === null`);
  // In the next turn after the line is there: no hand is quicker.
  await ann.browser.evaluate(`void (() => {
    const title = () => document.querySelector('.b[data-id="left"] .txt');
    const seen = new MutationObserver(() => {
      if (!title()?.textContent) return;
      seen.disconnect();
      setTimeout(() => {
        const line = title();
        line.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
        line.focus();
        getSelection().collapse(line.firstChild, line.textContent.length);
        window.isTyped = document.execCommand("insertText", false, "K");
      });
    });
    seen.observe(document.querySelector(".sheet"), { childList: true, subtree: true, characterData: true });
  })()`);
  await undo();
  await ann.wait("window.isTyped");
  const now = await decided(ann, hasLine);
  assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: TITLED.flatMap(({ words }) => words[""] ?? []).map((words) => (words === "Morning" ? "MorningK" : words)), offered: [] });
});
