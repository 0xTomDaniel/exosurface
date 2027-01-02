// The titles of columns, in real browsers on a surface in Pi Roam: a person sees them and nobody types in them. Whatever she takes out,
// types or undoes around one, before and after the server has it, no title and no letter is lost.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { inNextRound, keepingOn } from "./keeping-hands.ts";
import { decided, isOnce, OFFERED } from "./letters-once.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { versionsOn } from "./versions-hands.ts";
import { done, named, versionsPage } from "./versions-page.ts";
import { hold, line, same, saved, seen, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();
const COLUMN: BlockBody = { type: "group", text: true, value: { as: "stack" } };
/** Two columns between two lines, the second one's title as given. */
const columns = (second: string): readonly Insert[] => [
  line("a", "Pack the bags"), insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", COLUMN, { "": "Morning" }, "set"),
  insert("p", plain, { "": "Water the plants" }, "left"), insert("q", plain, { "": "Feed the cat" }, "left"), insert("right", COLUMN, { "": second }, "set"),
  insert("r", plain, { "": "Take the lamp" }, "right"), line("z", "Go home"),
];
const TITLED = columns("Evening");
const LINES = ["Pack the bags", "Morning", "Water the plants", "Feed the cat", "Evening", "Take the lamp", "Go home"];

/** The set of columns and a column without a title have no line. */
const hasLine = (words: string) => words !== "";
/** The line with the cursor, when a person sees it. */
const cursorIn = ({ browser }: Surface) => browser.evaluate<string | null>(`((line) => (line?.checkVisibility({ checkOpacity: true }) ? line.closest(".b").dataset.id : null))(document.activeElement.closest(".txt"))`);
async function open(t: TestContext, blocks: readonly Insert[] = TITLED) {
  const ann = await openSurface(blocks, WIDE);
  t.after(() => ann.close());
  return { ann, mouse: dragWordsOn(ann.browser), hand: handleOn(ann.browser), hers: keepingOn(ann.browser), ...undoingOn(ann.browser) };
}
/** Each block with what it stands in and its words, as the server has them. */
const standing = async (ann: Surface) => (await ann.exo.read()).blocks.map(({ ref, parent, words }) => [ref, parent, words[""] ?? ""]);
const asOpened = (blocks: readonly Insert[]) => blocks.map(({ block, parent, words }) => [block.ref, parent, words[""] ?? ""]);
const stands = (ann: Surface, blocks: readonly (readonly unknown[])[]) => until("saved", async () => same(await standing(ann), blocks), async () => JSON.stringify(await standing(ann)));
const shows = (ann: Surface, lines: readonly string[]) => until(`shown: ${lines.join(" | ")}`, async () => same(await seen(ann), lines), async () => JSON.stringify(await seen(ann)));
/** The lines of each column on the page, its title first. */
const inColumns = ({ browser }: Surface) => browser.evaluate<readonly (readonly string[])[]>(`[...document.querySelectorAll(".sheet > .cols > .col")].map((one) => [...one.querySelectorAll(":scope > .b > .ln > .txt")].map((line) => line.textContent))`);
/** Bob writes an "s" behind the third letter of that line, so that what Ann takes out there is refused. */
async function writesIn(ann: Surface, ref: string) {
  const bob = await ann.another("Bob");
  await bob.putCaret(ref, 3);
  await bob.typeEach("s");
  const said = TITLED.find(({ block }) => block.ref === ref)?.words[""] ?? "", now = `${said.slice(0, 3)}s${said.slice(3)}`;
  await ann.saved((all) => { assert.equal(all.get(ref)?.words[""], now); });
  return now;
}

/** The refusal of what she typed over is on the page: each line stands as it is saved, with Bob's letter in `his`, and her "ZZ" is offered. */
async function refusedOn(ann: Surface, bobs: string, his: string) {
  await shows(ann, TITLED.flatMap(({ block, words }) => (hasLine(words[""] ?? "") ? [block.ref === bobs ? his : (words[""] ?? "")] : [])));
  await until("offered", async () => same(await ann.browser.evaluate<readonly string[]>(OFFERED), ["ZZ"]), async () => JSON.stringify(await ann.browser.evaluate(OFFERED)));
}
/** What is selected, the line Bob writes in, what stands once it is taken out, and with "ZZ" typed then. */
const WAYS: readonly (readonly [name: string, way: readonly [Letter, Letter], bobs: string, left: readonly string[], typed: readonly string[]])[] = [
  ["from the line above over the title into the column", [["a", 5], ["p", 6]], "p", ["Pack ", "Morning", "the plants", ...LINES.slice(3)], ["Pack ZZ", "Morning", "the plants", ...LINES.slice(3)]],
  ["back from the column over its title to the line above", [["p", 6], ["a", 5]], "p", ["Pack ", "Morning", "the plants", ...LINES.slice(3)], ["Pack ZZ", "Morning", "the plants", ...LINES.slice(3)]],
  ["from the title's first letter into its column", [["left", 0], ["p", 6]], "p", ["Pack the bags", "Morning", "the plants", ...LINES.slice(3)], ["Pack the bags", "Morning", "ZZthe plants", ...LINES.slice(3)]],
  ["from the title's first letter through its column into the next", [["left", 0], ["r", 5]], "r", ["Pack the bags", "Morning", "", "Evening", "the lamp", "Go home"], ["Pack the bags", "Morning", "ZZ", "Evening", "the lamp", "Go home"]],
  // No block of the first column is left in it: its title stays, as the other one's would be left alone.
  ["from the line above over the whole first column into the next", [["a", 5], ["r", 5]], "r", ["Pack ", "Morning", "Evening", "the lamp", "Go home"], ["Pack ZZ", "Morning", "Evening", "the lamp", "Go home"]],
  ["over everything", [["a", 0], ["z", 7]], "z", [""], ["ZZ"]],
];
for (const [name, way, bobs, left, typed] of WAYS) {
  void it(`shared-page#acceptance-drag-words-delete, -undo: ${name}, by Delete and by letters typed over the words: no title changes, the letters stand where they would without it, and one undo brings all back`, { skip }, async (t) => {
    const { ann, mouse, undo, redo } = await open(t);
    for (const isTyped of [false, true]) {
      await mouse.selects(way);
      if (isTyped) for (const letter of "ZZ") await mouse.letter(letter);
      else await ann.press("Delete");
      const now = isTyped ? typed : left;
      await shows(ann, now);
      await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), now), async () => JSON.stringify(await saved(ann)));
      await undo();
      await stands(ann, asOpened(TITLED));
      await shows(ann, LINES);
      if (isTyped) continue;
      await redo();
      await shows(ann, left);
      await undo();
      await stands(ann, asOpened(TITLED));
      // The server has it before the page: a selection begun on the lines from before the undo is another one.
      await shows(ann, LINES);
    }
    assert.deepEqual(ann.errors(), []);
  });
  for (const isRefused of [false, true]) for (const isLoaded of [false, true])
    void it(`rule: typed over the words ${name}, before the server has any of it: ${isRefused ? "refused" : "taken"}, ${isLoaded ? "the page loaded again before the answer" : "the page left open"}: the titles stand, and each letter is in its line or offered, once`, { skip }, async (t) => {
      const { ann, mouse } = await open(t);
      const { release } = await hold(ann);
      await mouse.selects(way);
      for (const letter of "ZZ") await mouse.letter(letter);
      await shows(ann, typed);
      const his = isRefused ? await writesIn(ann, bobs) : undefined;
      if (isLoaded) await ann.browser.reload();
      else await release();
      if (!isRefused) await until("taken", async () => same((await saved(ann)).filter((words) => words !== undefined), typed), async () => JSON.stringify(await saved(ann)));
      // Before it the cursor that `decided` puts in the first line would be moved under its Enter: the case below.
      if (his !== undefined) await refusedOn(ann, bobs, his);
      const now = await decided(ann, hasLine);
      if (his === undefined) assert.deepEqual({ ...now, lines: now.lines.filter(hasLine) }, { lines: typed, offered: [] });
      else isOnce(["ZZ", "Morning", "Evening", his, "Feed the cat"], now);
    });
}

void it("rule: what she typed over the first column is refused once her cursor is in that line again and before her Enter: each letter that she types then is saved, in one line, once, and what was refused is offered", { skip }, async (t) => {
  const { ann, mouse } = await open(t);
  const { release } = await hold(ann);
  await mouse.selects([["a", 5], ["r", 5]]);
  for (const letter of "ZZ") await mouse.letter(letter);
  await shows(ann, ["Pack ZZ", "Morning", "Evening", "the lamp", "Go home"]);
  const his = await writesIn(ann, "r");
  await ann.putCaret("a");
  assert.equal(await ann.caret(), "a: Pack ZZ|");
  await release();
  await refusedOn(ann, "r", his);
  await until("the cursor is where the refused act began", async () => (await ann.caret()) === "a: Pack |the bags", () => ann.caret());
  await ann.press("Enter");
  await ann.typeEach("Later");
  const now = async () => ({ lines: (await saved(ann)).map((words) => words ?? ""), offered: await ann.browser.evaluate<readonly string[]>(OFFERED) });
  // The line may be split there: a refusal puts the cursor back where the act began (#878), and her Enter comes after that.
  await until("her word is saved in one line", async () => (await now()).lines.some((words) => words.includes("Later")), async () => JSON.stringify(await now()));
  isOnce(["Later", "ZZ", "Pack", "the bags", "Morning", "Water the plants", "Feed the cat", "Evening", his, "Go home"], await now());
  assert.deepEqual((await now()).offered, ["ZZ"]);
  await shows(ann, (await now()).lines.filter(hasLine));
  assert.deepEqual(ann.errors(), []);
});

/** The server hears nothing for so long, from before the first Delete; undefined: it hears all. */
for (const gap of [undefined, 300, 3000]) for (const second of ["", "Evening"]) for (const isFar of [false, true])
  void it(`shared-page#acceptance-columns-close: the lines of a titled column are deleted one by one beside ${second ? "another titled one" : "one without a title"}${isFar ? ", two screens away from where she is then" : ""}, ${gap === undefined ? "the connection fine" : `the connection back after ${String(gap)} ms`}: as many Undos bring column, title and lines back, and Redo does it again`, { skip }, async (t) => {
    const blocks = [...columns(second), ...(isFar ? Array.from({ length: 90 }, (_, n) => line(`f${String(n)}`, `Far line ${String(n)}`)) : [])];
    const { ann, hand, undo, redo } = await open(t, blocks);
    const all = blocks.map(({ words }) => words[""] ?? "").filter(hasLine);
    const without = all.filter((words) => !["Water the plants", "Feed the cat", ...(second ? [] : ["Morning"])].includes(words));
    const held = gap === undefined ? undefined : await hold(ann);
    for (const ref of ["p", "q"]) {
      await hand.press(ref);
      await hand.choose("Delete");
      await ann.wait(`${ann.part(ref, ".txt")} === null`);
    }
    await shows(ann, without);
    if (isFar) {
      await ann.browser.evaluate(`${ann.part("f85", ".txt")}.scrollIntoView({ block: "center" })`);
      await ann.click(ann.part("f85", ".txt"));
    }
    if (gap === undefined) await until("closed or not", async () => (await saved(ann)).filter((words) => words !== undefined && words !== "").length === without.length);
    for (let n = 0; n < 2; n++) await undo();
    if (gap) await sleep(gap);
    await held?.release();
    await shows(ann, all);
    await stands(ann, asOpened(blocks));
    for (let n = 0; n < 2; n++) await redo();
    await shows(ann, without);
    await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined && words !== ""), without), async () => JSON.stringify(await saved(ann)));
    for (let n = 0; n < 2; n++) await undo();
    await stands(ann, asOpened(blocks));
    await shows(ann, all);
    assert.deepEqual(await ann.browser.evaluate(OFFERED), []);
    assert.deepEqual(ann.errors(), []);
  });

for (const second of ["", "Evening"]) void it(`shared-page#acceptance-columns-close: a Delete over the first column ${second ? "with another titled one" : "with one without a title"} behind it is refused: the columns stand again with their blocks in their places, on the page as in the document`, { skip }, async (t) => {
  const { ann, mouse } = await open(t, columns(second));
  const before = await inColumns(ann);
  assert.deepEqual(before, [["Morning", "Water the plants", "Feed the cat"], [...(second ? [second] : []), "Take the lamp"]]);
  const { release } = await hold(ann);
  await mouse.selects([["a", 5], ["r", 5]]);
  await ann.press("Delete");
  await shows(ann, ["Pack ", ...(second ? ["Morning", second] : []), "the lamp", "Go home"]);
  const his = await writesIn(ann, "r");
  await release();
  await shows(ann, LINES.flatMap((words) => (words === "Take the lamp" ? [his] : words === "Evening" && !second ? [] : [words])));
  assert.deepEqual(await inColumns(ann), before.map((lines) => lines.map((words) => (words === "Take the lamp" ? his : words))));
  await stands(ann, asOpened(columns(second)).map(([ref, parent, words]) => [ref, parent, ref === "r" ? his : words]));
  assert.deepEqual(ann.errors(), []);
});

void it("rule: nobody types in a column's title: with a click in it letters, a paste and a composed word go nowhere, and no key leads the cursor there", { skip }, async (t) => {
  const { ann, mouse } = await open(t);
  const { browser } = ann, title = ann.part("left", ".txt");
  const isIn = () => browser.evaluate<boolean>(`${title}.contains(document.activeElement)`);
  await mouse.selects([["z", 3], ["z", 7]]);
  await mouse.copy();
  await ann.putCaret("a", 4);
  await ann.click(title);
  for (const letter of "xy") await mouse.letter(letter);
  await mouse.paste();
  for (const text of ["n", "ni"]) await browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await browser.call("Input.insertText", { text: "ni" });
  for (const key of ["Enter", "Backspace", "Delete"] as const) await ann.press(key);
  // Its own words selected.
  await mouse.selects([["left", 1], ["left", 5]]);
  for (const key of ["Delete", "Backspace"] as const) await ann.press(key);
  await mouse.letter("x");
  await mouse.cut();
  assert.equal(await isIn(), false);
  await ann.putCaret("a", 4);
  await ann.press("ArrowDown");
  assert.equal(await ann.caret(), "p: Wate|r the plants");
  await ann.press("ArrowUp");
  assert.equal(await ann.caret(), "a: Pack| the bags");
  await ann.putCaret("p", 0);
  await ann.press("Backspace");
  assert.equal(await isIn(), false);
  for (let n = 0; n < 12; n++) {
    await ann.press("Tab");
    assert.equal(await isIn(), false);
  }
  await sleep(500);
  await shows(ann, LINES);
  await stands(ann, asOpened(TITLED));
  assert.deepEqual(await browser.evaluate(OFFERED), []);
  // A click opens nothing either that would hide what Exo writes there next.
  await ann.click(title);
  assert.ok((await ann.exo.act({ do: "text", ref: "left", old: "Morning", new: "Early" })).ok);
  await ann.says("left", "Early");
  assert.deepEqual(ann.errors(), []);
});

void it("rule: words selected from a title on choose the lines they touch and not the column", { skip }, async (t) => {
  const { ann, mouse, hers } = await open(t);
  for (const [way, refs] of [[[["left", 2], ["p", 5]], ["p"]], [[["p", 5], ["left", 2]], ["p"]], [[["q", 5], ["right", 3]], ["q"]], [[["a", 5], ["left", 3]], ["a"]]] as const) {
    await mouse.selects(way);
    await hers.chosen(refs);
  }
  assert.deepEqual(ann.errors(), []);
});

void it("rule: Exo changes a title while she selects across it: what she takes out then goes, and the title stands as Exo has it", { skip }, async (t) => {
  const { ann, mouse } = await open(t);
  await mouse.over([["a", 5], ["p", 6]]);
  assert.ok((await ann.exo.act({ do: "text", ref: "left", old: "Morning", new: "Early morning" })).ok);
  await ann.says("left", "Early morning");
  await mouse.letGo();
  await ann.press("Delete");
  await shows(ann, ["Pack ", "Early morning", "the plants", ...LINES.slice(3)]);
  await until("saved", async () => (await saved(ann)).includes("Early morning") && (await saved(ann)).includes("the plants"));
  assert.deepEqual(ann.errors(), []);
});

void it("rule: a titled column that Exo makes empty and fills with its next act stands on the page all the while, also while an act of hers waits; so does one that holds nothing when another is emptied", { skip }, async (t) => {
  const { ann, hand } = await open(t);
  const { release } = await hold(ann);
  // Her act alone is kept back.
  await release("remove");
  await hand.press("p");
  await hand.choose("Delete");
  assert.ok((await ann.exo.act(insert("noon", COLUMN, { "": "Noon" }, "set", "right"))).ok);
  const lines = (...noon: string[]) => ["Pack the bags", "Morning", "Feed the cat", "Noon", ...noon, "Evening", "Take the lamp", "Go home"];
  await shows(ann, lines());
  await release();
  await until("hers is saved", async () => !(await saved(ann)).includes("Water the plants"));
  await shows(ann, lines());
  assert.ok((await ann.exo.act(insert("n", plain, { "": "Eat" }, "noon"))).ok);
  await shows(ann, lines("Eat"));
  await hand.press("n");
  await hand.choose("Delete");
  await shows(ann, lines().filter((words) => words !== "Noon"));
  await until("it closed in the document too", async () => !(await saved(ann)).includes("Noon"));
  assert.deepEqual(ann.errors(), []);
});

for (const second of ["", "Evening"]) for (const back of ["Put back: Water the plants", "Take all back"]) void it(`shared-page#acceptance-put-back: Exo removes the last line of a titled column beside ${second ? "another titled one" : "one without a title"}: the title stays, and "${back}" puts the line under it again`, { skip }, async (t) => {
  const blocks = columns(second).filter(({ block }) => block.ref !== "q");
  const { ann } = await open(t, blocks);
  const all = blocks.map(({ words }) => words[""] ?? "").filter(hasLine), before = await inColumns(ann);
  // One more change where all is taken back: one alone has no button for all.
  const isAll = back === "Take all back";
  await inNextRound(ann, { do: "remove", ref: "p" }, ...(isAll ? [{ do: "text", ref: "a", old: "Pack", new: "Fill" } as const] : []));
  await shows(ann, all.filter((words) => words !== "Water the plants").map((words) => (isAll ? words.replace("Pack", "Fill") : words)));
  const button = `[...document.querySelectorAll(".sheet button")].find((one) => (one.ariaLabel || one.textContent) === ${JSON.stringify(back)} && one.checkVisibility())`;
  await ann.wait(`${button} !== undefined`);
  await ann.browser.evaluate(`${button}.click()`);
  await shows(ann, all);
  await stands(ann, asOpened(blocks));
  assert.deepEqual(await inColumns(ann), before);
  await ann.wait(`${ann.part("p", ".txt")}?.isContentEditable === true`);
  assert.deepEqual(ann.errors(), []);
});

void it("shared-page#acceptance-version-back: a person deletes the last line of a titled column, which closes, and loads the page again: an older version brings column, title and line back whole", { skip }, async (t) => {
  const ann = await openSurface([], WIDE);
  t.after(() => ann.close());
  const blocks = columns("").filter(({ block }) => block.ref !== "q"), hand = handleOn(ann.browser), versions = versionsOn(ann.browser);
  const page = await versionsPage(ann.page.server, ann.page.as, ann.session);
  done(await page.act(...blocks));
  named(await page.finish("first"));
  await ann.upToDate();
  await hand.press("p");
  await hand.choose("Delete");
  const left = ["Pack the bags", "Take the lamp", "Go home"];
  await until("closed", async () => same(await saved(ann), left));
  await ann.browser.reload();
  await shows(ann, left);
  await versions.look("added ");
  await versions.press("Bring this version back");
  await shows(ann, ["Pack the bags", "Morning", "Water the plants", "Take the lamp", "Go home"]);
  await stands(ann, asOpened(blocks));
  // The version is still drawn until the page has left it.
  await until("in their columns", async () => same(await inColumns(ann), [["Morning", "Water the plants"], ["Take the lamp"]]));
  assert.deepEqual(ann.errors(), []);
});

/** What a person reads in the empty place under a column's title before any press; undefined: nothing. */
const offers = ({ browser, part }: Pick<Surface, "browser" | "part">, ref: string) => browser.evaluate<string>(`((line) => (getComputedStyle(line, "::after").content === "none" ? "none" : line.dataset.ph))(${part(ref, ".txt")})`);
/** Presses the empty place under a column's title, on a phone with a finger. */
async function pressUnder({ browser, part }: Surface, ref: string, isPhone: boolean) {
  const at = await browser.evaluate<{ readonly x: number; readonly y: number }>(`((title) => { title.scrollIntoView({ block: "center" }); const { left, bottom } = title.closest(".b").getBoundingClientRect(); return { x: left + 30, y: bottom + 14 }; })(${part(ref, ".txt")})`);
  if (isPhone) for (const type of ["touchStart", "touchEnd"]) await browser.call("Input.dispatchTouchEvent", { type, touchPoints: type === "touchStart" ? [at] : [] });
  else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  await until("the cursor is there", () => browser.evaluate<boolean>(`document.activeElement.closest(".col")?.dataset.id === ${JSON.stringify(ref)}`));
}
const PAIR = TITLED.filter(({ block }) => block.ref !== "q");
const EMPTIED = ["Pack the bags", "Morning", "Evening", "Take the lamp", "Go home"];
const FISH = ["Pack the bags", "Morning", "Feed the fish", "Evening", "Take the lamp", "Go home"];
for (const view of [WIDE, NARROW]) for (const isExos of [false, true])
  void it(`shared-page#acceptance-columns-close: ${isExos ? "Exo" : "a person"} takes the last line of one of two titled columns at ${String(view.width)}: she writes under its title again at once, nothing is saved before her first letter, and Undo goes back to the start`, { skip }, async (t) => {
    const ann = await openSurface(PAIR, view);
    t.after(() => ann.close());
    const hand = handleOn(ann.browser), { undo } = undoingOn(ann.browser), isPhone = view === NARROW;
    if (isExos) await inNextRound(ann, { do: "remove", ref: "p" });
    else {
      await hand.press("p");
      await hand.choose("Delete");
    }
    await shows(ann, EMPTIED);
    await until("saved", async () => (await saved(ann)).length === PAIR.length - 1);
    const { revision } = await ann.exo.read();
    assert.match(await offers(ann, "left"), /^Write, /);
    assert.equal(await offers(ann, "right"), "none");
    await pressUnder(ann, "left", isPhone);
    await sleep(500);
    assert.equal((await ann.exo.read()).revision, revision, "nothing is saved before she writes");
    await ann.typeEach("Feed the fish");
    await shows(ann, FISH);
    await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), FISH), async () => JSON.stringify(await saved(ann)));
    assert.equal((await ann.exo.read()).blocks.find(({ words }) => words[""] === "Feed the fish")?.parent, "left");
    await undo();
    await shows(ann, EMPTIED);
    if (!isExos) {
      await undo();
      await stands(ann, asOpened(PAIR));
      await shows(ann, PAIR.map(({ words }) => words[""] ?? "").filter(hasLine));
      await hand.press("p");
      await hand.choose("Delete");
    }
    await shows(ann, EMPTIED);
    // Loaded again, the place is there too.
    await until("saved", async () => (await saved(ann)).length === PAIR.length - 1);
    await ann.browser.reload();
    await shows(ann, EMPTIED);
    await ann.wait(`${ann.part("r", ".txt")}?.isContentEditable === true`);
    await pressUnder(ann, "left", isPhone);
    await ann.typeEach("Feed the fish");
    await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), FISH), async () => JSON.stringify(await saved(ann)));
    await ann.browser.reload();
    await shows(ann, FISH);
    assert.deepEqual(ann.errors(), []);
  });

for (const isRefused of [false, true])
  void it(`rule: she writes under the title of a column while the delete that emptied it is on its way, and it is ${isRefused ? "refused" : "taken"}: each letter is there, once`, { skip }, async (t) => {
    const { ann, hand } = await open(t, PAIR);
    const { release } = await hold(ann);
    await hand.press("p");
    await hand.choose("Delete");
    await shows(ann, EMPTIED);
    await pressUnder(ann, "left", false);
    await ann.typeEach("Feed the fish");
    await shows(ann, FISH);
    const his = isRefused ? await writesIn(ann, "p") : undefined;
    await release();
    const now = await decided(ann, hasLine);
    isOnce(["Feed the fish", "Morning", "Evening", "Take the lamp", ...(his === undefined ? [] : [his])], now);
    assert.ok(now.lines.includes("Feed the fish"));
    assert.equal((await ann.exo.read()).blocks.find(({ words }) => words[""] === "Feed the fish")?.parent, "left");
  });

for (const first of ["before", "after"]) for (const gap of [0, 3000])
  void it(`rule: the delete that emptied a titled column is refused${gap ? ", the server out of reach for 3 s before" : ""}, her first letter under its title ${first} that, and she types on through it: her line stands in that column below what came back, with each letter once`, { skip }, async (t) => {
    const { ann, hand, mouse } = await open(t, PAIR);
    const { release } = await hold(ann);
    await hand.press("p");
    await hand.choose("Delete");
    await shows(ann, EMPTIED);
    const his = await writesIn(ann, "p");
    await pressUnder(ann, "left", false);
    const letters = Array.from("feedthefishandthebirdsnow");
    if (first === "before") await mouse.letter(letters.shift() ?? "");
    await sleep(gap);
    await release();
    if (first === "after") await ann.wait(`${ann.part("p", ".txt")} !== null`);
    for (const letter of letters) {
      await mouse.letter(letter);
      // A quick hand's pace: the refusal is to come between two of them.
      await sleep(12);
    }
    const lines = ["Pack the bags", "Morning", his, "feedthefishandthebirdsnow", "Evening", "Take the lamp", "Go home"];
    await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), lines), async () => JSON.stringify([await saved(ann), await ann.browser.evaluate(OFFERED)]));
    await shows(ann, lines);
    assert.equal((await standing(ann)).find(([, , words]) => words === "feedthefishandthebirdsnow")?.[1], "left");
    assert.deepEqual(await ann.browser.evaluate(OFFERED), []);
    assert.deepEqual(ann.errors(), []);
  });

void it("rule: the line she wrote under an emptied title is on its way when Exo takes the column away: its words are offered, once, and stand nowhere else", { skip }, async (t) => {
  const { ann, hand } = await open(t, PAIR);
  const { release } = await hold(ann);
  await hand.press("p");
  await hand.choose("Delete");
  await shows(ann, EMPTIED);
  await pressUnder(ann, "left", false);
  await ann.typeEach("Fish");
  assert.ok((await ann.exo.act({ do: "remove", ref: "left" })).ok);
  await release();
  await until("offered", async () => same(await ann.browser.evaluate<readonly string[]>(OFFERED), ["Fish"]), async () => JSON.stringify([await ann.browser.evaluate(OFFERED), await seen(ann), await saved(ann)]));
  await sleep(500);
  assert.ok(![...(await saved(ann)), ...(await seen(ann))].some((words) => words?.includes("Fish")));
  assert.deepEqual(ann.errors(), []);
});

void it("rule: the arrows go through the empty place under a column's title, which is there only while she is in it, and Backspace there takes nothing out", { skip }, async (t) => {
  const { ann } = await open(t, PAIR);
  await inNextRound(ann, { do: "remove", ref: "p" });
  await shows(ann, EMPTIED);
  const before = await standing(ann);
  const isIn = () => ann.browser.evaluate<boolean>(`document.activeElement.closest(".col")?.dataset.id === "left"`);
  await ann.putCaret("a", 4);
  await ann.press("ArrowDown");
  assert.ok(await isIn());
  await ann.press("ArrowDown");
  assert.match(await ann.caret(), /^r: /);
  await ann.press("ArrowUp");
  assert.ok(await isIn());
  await ann.press("Backspace");
  await ann.putCaret("z", 0);
  await shows(ann, EMPTIED);
  await sleep(500);
  assert.deepEqual(await standing(ann), before);
  await ann.putCaret("a", 4);
  await ann.press("ArrowDown");
  await ann.press("ArrowUp");
  assert.match(await ann.caret(), /^a: /);
  assert.deepEqual(ann.errors(), []);
});

void it("rule: under the titles of two empty columns the arrows lead from one line to the other; and when Exo takes the column away that she is about to write in, her letters stand on the page, once", { skip }, async (t) => {
  // With a third, so that none is left alone.
  const { ann } = await open(t, [...PAIR.slice(0, -1), insert("night", COLUMN, { "": "Night" }, "set"), insert("s", plain, { "": "Sleep" }, "night"), line("z", "Go home")]);
  await inNextRound(ann, { do: "remove", ref: "p" }, { do: "remove", ref: "r" });
  await shows(ann, ["Pack the bags", "Morning", "Evening", "Night", "Sleep", "Go home"]);
  await ann.putCaret("a", 4);
  for (const ref of ["left", "right"]) {
    await ann.press("ArrowDown");
    assert.equal(await ann.browser.evaluate(`document.activeElement.closest(".col")?.dataset.id`), ref);
  }
  await ann.typeEach("Read");
  await until("saved", async () => (await ann.exo.read()).blocks.some(({ parent, words }) => parent === "right" && words[""] === "Read"));
  await pressUnder(ann, "left", false);
  assert.ok((await ann.exo.act({ do: "remove", ref: "left" })).ok);
  await ann.wait(`${ann.part("left", ".txt")} === null || !${ann.part("left", ".txt")}.textContent.includes("Morning")`);
  await ann.typeEach("Soap");
  isOnce(["Soap", "Read"], await decided(ann, hasLine));
});

void it("rule: Exo puts a line in the column while she is in the empty line under its title: hers stands below it before her first letter as after", { skip }, async (t) => {
  const { ann } = await open(t, PAIR);
  await inNextRound(ann, { do: "remove", ref: "p" });
  await shows(ann, EMPTIED);
  await pressUnder(ann, "left", false);
  assert.ok((await ann.exo.act(insert("eat", plain, { "": "Eat" }, "left"))).ok);
  await ann.says("eat", "Eat");
  const place = () => ann.browser.evaluate<readonly string[]>(`[...document.querySelectorAll('.col[data-id="left"] > .b')].map((one) => (one.contains(document.activeElement) ? "hers" : one.dataset.id))`);
  assert.deepEqual(await place(), ["left", "eat", "hers"]);
  await ann.typeEach("Fish");
  assert.deepEqual(await place(), ["left", "eat", "hers"]);
  const lines = ["Pack the bags", "Morning", "Eat", "Fish", "Evening", "Take the lamp", "Go home"];
  await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), lines), async () => JSON.stringify(await saved(ann)));
  await shows(ann, lines);
  assert.deepEqual(ann.errors(), []);
});

void it("rule: from the empty line under a title to the page's last one and back: each line she writes is where she wrote it", { skip }, async (t) => {
  const { ann } = await open(t, PAIR);
  const { browser } = ann;
  await inNextRound(ann, { do: "remove", ref: "p" });
  await shows(ann, EMPTIED);
  const below = async () => {
    const at = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left }, lines) => ({ x: left + 60, y: lines.at(-1).getBoundingClientRect().bottom + 60 }))(document.querySelector(".sheet").getBoundingClientRect(), [...document.querySelectorAll(".sheet > *")].filter((one) => one.checkVisibility()))`);
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
    await until("the cursor is there", () => browser.evaluate<boolean>(`document.activeElement.closest(".b") !== null && document.activeElement.closest(".col") === null`));
  };
  await pressUnder(ann, "left", false);
  await below();
  await pressUnder(ann, "left", false);
  await below();
  await ann.typeEach("End");
  await pressUnder(ann, "left", false);
  await ann.typeEach("Fish");
  const parents = async () => (await standing(ann)).filter(([, , words]) => words === "End" || words === "Fish").map(([, parent, words]) => [parent, words]);
  await until("saved", async () => same(await parents(), [["left", "Fish"], [null, "End"]]), async () => JSON.stringify(await standing(ann)));
  await shows(ann, ["Pack the bags", "Morning", "Fish", "Evening", "Take the lamp", "Go home", "End"]);
  assert.deepEqual(ann.errors(), []);
});

void it("rule: who may only read sees no words of an empty line under a title, and a press there begins none", { skip }, async (t) => {
  const { ann } = await open(t, PAIR);
  await inNextRound(ann, { do: "remove", ref: "p" });
  const bob = await ann.another("Bob");
  await until("Bob may write", async () => (await offers(bob, "left")).startsWith("Write, "));
  await ann.role(bob, "viewer");
  await until("Bob may only read", async () => (await offers(bob, "left")) === "none");
  const at = await bob.browser.evaluate<{ readonly x: number; readonly y: number }>(`((title) => { const { left, bottom } = title.getBoundingClientRect(); return { x: left + 30, y: bottom + 6 }; })(${bob.part("left", ".txt")})`);
  for (const type of ["mousePressed", "mouseReleased"]) await bob.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  await bob.typeEach("no");
  await sleep(500);
  assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b") === null`), true);
  await shows(ann, EMPTIED);
  assert.deepEqual(ann.errors(), []);
});

void it("rule: the words of the empty line are no part of the title for who hears the page", { skip }, async (t) => {
  const { ann } = await open(t, PAIR);
  await inNextRound(ann, { do: "remove", ref: "p" });
  await shows(ann, EMPTIED);
  assert.match(await offers(ann, "left"), /^Write, /);
  const { nodes } = await ann.browser.call("Accessibility.getFullAXTree", {}) as { readonly nodes: readonly { readonly name?: { readonly value?: string } }[] };
  const heard = nodes.map(({ name }) => name?.value ?? "");
  assert.ok(heard.includes("Morning"));
  assert.deepEqual(heard.filter((name) => name.includes("for blocks")), []);
});

for (const second of ["", "Evening"]) void it(`shared-page#acceptance-version-back: a version where a titled column is empty is brought back after a line was written under that title, beside ${second ? "two titled ones" : "one without a title"}: the column is there with its title`, { skip }, async (t) => {
  const ann = await openSurface([], WIDE);
  t.after(() => ann.close());
  const blocks = columns(second).filter(({ block }) => block.ref !== "q"), versions = versionsOn(ann.browser);
  if (second) blocks.splice(-1, 0, insert("night", COLUMN, { "": "Night" }, "set"), insert("s", plain, { "": "Sleep" }, "night"));
  const page = await versionsPage(ann.page.server, ann.page.as, ann.session);
  done(await page.act(...blocks));
  await inNextRound(ann, { do: "remove", ref: "p" });
  named(await page.finish("first"));
  await ann.upToDate();
  const was = await standing(ann), columnsWere = await inColumns(ann);
  await pressUnder(ann, "left", false);
  await ann.typeEach("Feed the fish");
  await until("saved", async () => (await saved(ann)).includes("Feed the fish"));
  await versions.look("added ");
  await versions.press("Bring this version back");
  await stands(ann, was);
  await until("in their columns", async () => same(await inColumns(ann), columnsWere), async () => JSON.stringify(await inColumns(ann)));
  assert.deepEqual(ann.errors(), []);
});

void it("rule: over words selected from the line above across a title a paste changes nothing, and a composed word stands where they were: the title is as it was, and one undo brings all back", { skip }, async (t) => {
  const { ann, mouse, undo } = await open(t);
  const { browser } = ann;
  await mouse.selects([["z", 0], ["z", 2]]);
  await mouse.copy();
  await mouse.selects([["a", 5], ["p", 6]]);
  await mouse.paste();
  await sleep(500);
  await shows(ann, LINES);
  await stands(ann, asOpened(TITLED));
  await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Process", code: "KeyN", windowsVirtualKeyCode: 229 });
  for (const text of ["n", "ni"]) await browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
  await browser.call("Input.insertText", { text: "ni" });
  const now = ["Pack ni", "Morning", "the plants", ...LINES.slice(3)];
  await shows(ann, now);
  await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined), now), async () => JSON.stringify(await saved(ann)));
  await undo();
  await stands(ann, asOpened(TITLED));
  await shows(ann, LINES);
  assert.deepEqual(ann.errors(), []);
});

void it("shared-page#acceptance-columns-close: the last line of a titled column dragged out closes it beside one without a title, and not beside another titled one; Undo brings all back, and a line dropped on the empty line under a title is in that column", { skip }, async (t) => {
  for (const second of ["", "Evening"]) {
    const blocks = columns(second).filter(({ block }) => block.ref !== "q");
    const { ann, hand, undo } = await open(t, blocks);
    const all = blocks.map(({ words }) => words[""] ?? "").filter(hasLine);
    await hand.drag("p", { below: "z" });
    const out = [...all.filter((words) => words !== "Water the plants" && (second !== "" || words !== "Morning")), "Water the plants"];
    await shows(ann, out);
    await until("saved", async () => same((await saved(ann)).filter((words) => words !== undefined && words !== ""), out), async () => JSON.stringify(await saved(ann)));
    await undo();
    await stands(ann, asOpened(blocks));
    await shows(ann, all);
    if (second === "") continue;
    await hand.press("p");
    await hand.choose("Delete");
    await shows(ann, EMPTIED);
    await hand.lift("z", { below: "left" });
    const { left, bottom } = await ann.browser.evaluate<{ readonly left: number; readonly bottom: number }>(`${ann.part("left", ".txt")}.closest(".b").getBoundingClientRect().toJSON()`);
    for (const type of ["mouseMoved", "mouseReleased"] as const) await hand.mouse(type, { x: left + 60, y: bottom + 16 });
    await until("in the column", async () => (await standing(ann)).some(([ref, parent]) => ref === "z" && parent === "left"), async () => JSON.stringify(await standing(ann)));
    await shows(ann, ["Pack the bags", "Morning", "Go home", "Evening", "Take the lamp"]);
    assert.deepEqual(ann.errors(), []);
  }
});

void it("rule: words selected from a title to the next one with nothing between choose no block, and Delete and a letter change nothing", { skip }, async (t) => {
  const { ann, mouse, hers } = await open(t, PAIR);
  await inNextRound(ann, { do: "remove", ref: "p" });
  await shows(ann, EMPTIED);
  const before = await standing(ann);
  for (const way of [[["left", 2], ["right", 3]], [["right", 3], ["left", 2]]] as const) {
    await mouse.selects(way);
    await hers.chosen([]);
    await ann.press("Delete");
    await mouse.letter("x");
  }
  await sleep(500);
  await shows(ann, EMPTIED);
  assert.deepEqual(await standing(ann), before);
  assert.deepEqual(ann.errors(), []);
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

void it("rule: a Delete from the line above into the second column: what is left there is a line to type in before the answer too, and a line written above it meanwhile is saved, with the cursor in it", { skip }, async (t) => {
  const { ann, mouse } = await open(t, columns(""));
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
