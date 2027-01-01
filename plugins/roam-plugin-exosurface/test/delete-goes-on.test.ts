// Blocks deleted by a menu or by a key, in real browsers on a surface in Pi Roam, with a keyboard's own keys: the person writes on, or
// undoes, without a click: shared-page#acceptance-range-delete. On a phone a keyboard that was closed stays closed.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { dragOverOn } from "./drag-over-hands.ts";
import { dragWordsOn } from "./drag-words-hands.ts";
import { insert } from "./every-kind.ts";
import { keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { undoingOn } from "./undoing-hands.ts";
import { drawn, hold, line, same, saved, until } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go home now")];
const ALL = ["Pack the bags", "Book the train", "Lock the door", "Leave the keys", "Go home now"];
const REFS = ["a", "b", "c", "d", "e"];

async function open(t: TestContext, view = WIDE, lines = LINES) {
  const ann = await openSurface(lines, view), { browser } = ann;
  t.after(() => ann.close());
  await ann.putCaret(lines.length === 1 ? "a" : "c", 4);
  return {
    ann, hers: keepingOn(browser), hand: handleOn(browser), over: dragOverOn(browser), letter: dragWordsOn(browser).letter, ...undoingOn(browser),
    shows: (lines: readonly string[]) => until(`shown: ${lines.join(" | ")}`, async () => same(await drawn(ann), lines), async () => JSON.stringify(await drawn(ann))),
    saves: (lines: readonly string[]) => until(`saved: ${lines.join(" | ")}`, async () => same(await saved(ann), lines), async () => JSON.stringify(await saved(ann))),
    /** What has the focus, with the cursor of a line. */
    caret: () => browser.evaluate<string>(`(() => { const one = document.activeElement; if (!one.matches(".txt")) return one.tagName; const at = getSelection().focusOffset; return one.textContent.slice(0, at) + "|" + one.textContent.slice(at); })()`),
  };
}
type Ann = Awaited<ReturnType<typeof open>>;

/** Each way to choose these blocks, and to delete them. */
const byKeyboard = async ({ ann, hers, hand }: Ann, refs: readonly string[]) => {
  await hand.there(refs[0] ?? "", true);
  await ann.browser.evaluate(`${hand.handle(refs[0] ?? "")}.focus()`);
  for (let more = 1; more < refs.length; more++) await hers.shiftArrow("ArrowDown");
  await hers.chosen(refs);
};
const byMouse = async ({ ann, hers, hand }: Ann, refs: readonly string[]) => {
  // With the cursor in a line the key would be that line's.
  await ann.browser.evaluate("document.activeElement.blur()");
  for (const ref of [refs[0] ?? "", refs.at(-1) ?? ""]) {
    await hand.there(ref, true);
    await hers.hold(ref, "shift");
  }
  await hers.chosen(refs);
};
const byDrag = async ({ hers, over }: Ann, refs: readonly string[]) => {
  await over.selects([refs[0] ?? "", refs.at(-1) ?? ""]);
  await hers.chosen(refs);
};
const byMenu = async ({ hand }: Ann, refs: readonly string[]) => {
  await hand.press(refs[0] ?? "");
  await hand.choose("Delete");
};
const WAYS: Readonly<Record<string, (ann: Ann, refs: readonly string[]) => Promise<unknown>>> = {
  "the menu of blocks chosen by the keyboard": async (ann, refs) => { await byKeyboard(ann, refs); await byMenu(ann, refs); },
  "the menu of blocks chosen by the mouse": async (ann, refs) => { await byMouse(ann, refs); await byMenu(ann, refs); },
  "Delete on blocks chosen by the keyboard": async (ann, refs) => { await byKeyboard(ann, refs); await ann.ann.press("Delete"); },
  "Backspace on blocks chosen by the keyboard": async (ann, refs) => { await byKeyboard(ann, refs); await ann.ann.press("Backspace"); },
  "Delete on blocks chosen by the mouse": async (ann, refs) => { await byMouse(ann, refs); await ann.ann.press("Delete"); },
  "Delete on blocks dragged over": async (ann, refs) => { await byDrag(ann, refs); await ann.ann.press("Delete"); },
};
/** Which blocks go, and where the cursor is then. */
const PLACES: readonly (readonly [where: string, refs: readonly string[], caret: string])[] = [
  ["at the top", ["a", "b"], "|Lock the door"],
  ["in the middle", ["b", "c"], "Pack the bags|"],
  ["at the end", ["d", "e"], "Lock the door|"],
  ["all of them", REFS, "|"],
];
const without = (refs: readonly string[]) => ALL.filter((_, n) => !refs.includes(REFS[n] ?? ""));
/** The next letter stands where the cursor is, and is saved. */
async function goesOn({ ann, letter, caret, shows, saves }: Ann, at: string, refs: readonly string[]) {
  assert.equal(await caret(), at);
  await letter("q");
  const left = without(refs), lines = left.length === 0 ? ["q"] : left.map((words) => (words === at.replace("|", "") ? at.replace("|", "q") : words));
  await shows(lines);
  await saves(lines);
  assert.deepEqual(ann.errors(), []);
}
for (const [how, does] of Object.entries(WAYS)) for (const [where, refs, at] of PLACES)
  void it(`shared-page#acceptance-range-delete: blocks ${where} deleted by ${how}: the next letter stands in the nearest line and is saved`, { skip }, async (t) => {
    const ann = await open(t);
    await does(ann, refs);
    await ann.shows(refs.length === REFS.length ? [""] : without(refs));
    await goesOn(ann, at, refs);
  });
for (const [ref, at] of [["a", "|Book the train"], ["c", "Book the train|"], ["e", "Leave the keys|"]] as const)
  void it(`shared-page#acceptance-range-delete: block ${ref} of five deleted by its own menu: the next letter stands in the nearest line and is saved`, { skip }, async (t) => {
    const ann = await open(t);
    await byMenu(ann, [ref]);
    await ann.shows(without([ref]));
    await goesOn(ann, at, [ref]);
  });

const BY_KEY = WAYS["Delete on blocks chosen by the keyboard"] ?? assert.fail();
for (const [how, does, refs] of [["the key", BY_KEY, ["b", "c"]], ["a block's menu", byMenu, ["b"]]] as const) {
  void it(`rule: a letter typed while a Delete by ${how} is on its way stands in the line above, and is saved`, { skip }, async (t) => {
    const ann = await open(t), { release } = await hold(ann.ann);
    await does(ann, refs);
    assert.equal(await ann.caret(), "Pack the bags|");
    await ann.letter("q");
    const lines = without(refs).map((words) => (words === ALL[0] ? "Pack the bagsq" : words));
    await ann.shows(lines);
    assert.deepEqual(await saved(ann.ann), ALL);
    await release();
    await ann.saves(lines);
    await ann.shows(lines);
  });
  void it(`rule: Undo and Redo by their keys right after a Delete by ${how}, and letters after each: no click is needed`, { skip }, async (t) => {
    const ann = await open(t);
    await does(ann, refs);
    await ann.undo();
    await ann.shows(ALL);
    await until("the cursor is in the first block that is back", async () => (await ann.caret()) === "Book the train|", ann.caret);
    await ann.redo();
    await ann.shows(without(refs));
    await until("the cursor is in the line above", async () => (await ann.caret()) === "Pack the bags|", ann.caret);
    await ann.undo();
    await ann.shows(ALL);
    await until("the cursor is in the first block that is back again", async () => (await ann.caret()) === "Book the train|", ann.caret);
    await ann.letter("q");
    await ann.saves(ALL.map((words) => (words === "Book the train" ? "Book the trainq" : words)));
  });
  void it(`rule: a Delete by ${how} is refused: the blocks are back, and the letters typed meanwhile and after it are saved`, { skip }, async (t) => {
    const ann = await open(t), { release } = await hold(ann.ann);
    await does(ann, refs);
    await ann.letter("q");
    const bob = await ann.ann.another("Bob");
    await bob.putCaret("b", 4);
    await bob.typeEach("s");
    await ann.ann.saved((now) => { assert.equal(now.get("b")?.words[""], "Books the train"); });
    await release();
    const back = ALL.map((words) => (words === "Book the train" ? "Books the train" : words === "Pack the bags" ? "Pack the bagsq" : words));
    await ann.shows(back);
    await ann.letter("z");
    await ann.saves(back.map((words) => (words === "Pack the bagsq" ? "Pack the bagsqz" : words)));
    assert.deepEqual(ann.ann.errors(), []);
  });
}

/** Where the person goes before the answer. */
const ELSEWHERE: Readonly<Record<string, (ann: Ann) => Promise<unknown>>> = {
  "another line": ({ ann }) => ann.putCaret("e", 3),
  "a comment": async ({ ann: { browser }, hand }) => {
    await hand.press("e");
    await hand.choose("Comment");
    await browser.wait(`document.activeElement?.matches("textarea, input, [role=textbox]")`);
  },
  "the title": ({ ann: { browser } }) => browser.evaluate(`document.querySelector(".surface-name [role=textbox]").focus()`),
};
for (const [where, goes] of Object.entries(ELSEWHERE)) for (const isRefused of [false, true])
  void it(`rule: a person who has gone to ${where} before their Delete of blocks is ${isRefused ? "refused" : "taken"} stays there`, { skip }, async (t) => {
    const ann = await open(t), { release } = await hold(ann.ann);
    await BY_KEY(ann, ["b", "c"]);
    const bob = isRefused ? await ann.ann.another("Bob") : undefined;
    await bob?.putCaret("b", 4);
    await bob?.typeEach("s");
    if (bob) await ann.ann.saved((now) => { assert.equal(now.get("b")?.words[""], "Books the train"); });
    await goes(ann);
    const is = `(() => { const one = document.activeElement; return [one.tagName, one.className, one.ariaLabel, one.closest(".b")?.dataset.id ?? null, one.selectionStart ?? getSelection().focusOffset]; })()`;
    const before = await ann.ann.browser.evaluate(is);
    await release();
    const lines = isRefused ? ALL.map((words) => (words === "Book the train" ? "Books the train" : words)) : without(["b", "c"]);
    await ann.saves(lines);
    await ann.shows(lines);
    await ann.ann.browser.evaluate("new Promise((done) => setTimeout(done, 100))");
    assert.deepEqual(await ann.ann.browser.evaluate(is), before);
  });

void it("rule: a person who has gone to the title while the Redo of their Delete is on its way stays there", { skip }, async (t) => {
  const ann = await open(t);
  await BY_KEY(ann, ["b", "c"]);
  await ann.saves(without(["b", "c"]));
  await ann.undo();
  await ann.saves(ALL);
  await until("the cursor is in the first block that is back", async () => (await ann.caret()) === "Book the train|", ann.caret);
  const { release } = await hold(ann.ann);
  await ann.redo();
  await ELSEWHERE["the title"]?.(ann);
  const title = `document.activeElement.matches(".surface-name [role=textbox]")`;
  assert.equal(await ann.ann.browser.evaluate(title), true);
  await release();
  await ann.saves(without(["b", "c"]));
  await ann.shows(without(["b", "c"]));
  await ann.ann.browser.evaluate("new Promise((done) => setTimeout(done, 300))");
  assert.equal(await ann.ann.browser.evaluate(title), true, "they are in the title");
});
void it("rule: an Undo that only moves a divider back, with the focus in no line, puts the cursor in none", { skip }, async (t) => {
  const ann = await open(t, WIDE, [...LINES.slice(0, 3), insert("r", { type: "group", text: false, value: { as: "divider" } }, {}), ...LINES.slice(3)]);
  const order = (refs: string) => ann.ann.saved((now) => { assert.equal([...now.keys()].join(" "), refs); });
  await ann.hand.press("r");
  await ann.hand.choose("Move up");
  await order("a b r c d e");
  await ann.ann.browser.evaluate("document.activeElement.blur()");
  await ann.undo();
  await order("a b c r d e");
  await ann.ann.browser.evaluate("new Promise((done) => setTimeout(done, 300))");
  assert.equal(await ann.caret(), "BODY");
});
const KEYS = {
  Delete: { key: "Delete", code: "Delete", windowsVirtualKeyCode: 46 },
  Backspace: { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 },
  Enter: { key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" },
  Space: { key: " ", code: "Space", windowsVirtualKeyCode: 32, text: " " },
} as const;
type Key = keyof typeof KEYS;
/** The key goes down, and as it stays down its repeats come, as a keyboard sends them. */
const holds = async ({ ann: { browser } }: Ann, name: Key, repeats = 10) => {
  for (let n = 0; n <= repeats; n++) await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...KEYS[name], autoRepeat: n > 0 });
};
const letsGo = async ({ ann: { browser } }: Ann, name: Key) => {
  const { key, code, windowsVirtualKeyCode } = KEYS[name];
  await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode });
};
/** Chooses the blocks for the key; for Enter and Space goes to Delete in their menu. */
const readyFor = async (ann: Ann, name: Key, refs: readonly string[]) => {
  if (name === "Delete" || name === "Backspace") {
    await byDrag(ann, refs);
    return;
  }
  await ann.hand.key(refs[0] ?? "", "Enter");
  for (let left = (await ann.hand.items()).indexOf("Delete"); left > 0; left--) await ann.ann.press("ArrowDown");
  assert.equal(await ann.ann.browser.evaluate("document.activeElement.textContent"), "Delete");
};
for (const name of ["Delete", "Backspace", "Enter", "Space"] as const) for (const isTop of [true, false])
  void it(`rule: the key that deletes blocks ${isTop ? "at the top" : "in the middle"}, ${name}, is held down: nothing more goes and nothing is written, and its next press works`, { skip }, async (t) => {
    const ann = await open(t), several = name === "Delete" || name === "Backspace";
    const refs = several ? (isTop ? ["a", "b"] : ["b", "c"]) : isTop ? ["a"] : ["b"];
    const left = without(refs), at = isTop ? `|${left[0] ?? ""}` : "Pack the bags|";
    await readyFor(ann, name, refs);
    await holds(ann, name);
    await letsGo(ann, name);
    await ann.saves(left);
    await ann.shows(left);
    assert.equal(await ann.caret(), at);
    await holds(ann, name, 0);
    await letsGo(ann, name);
    const [line = "", ...others] = left;
    const pressed = { Delete: isTop ? [line.slice(1), ...others] : left, Backspace: isTop ? left : [line.slice(0, -1), ...others], Enter: isTop ? ["", ...left] : [line, "", ...others], Space: isTop ? [` ${line}`, ...others] : [`${line} `, ...others] }[name];
    await ann.shows(pressed);
    await ann.saves(pressed);
  });
for (const [name, refs, eaten] of [["Backspace", ["b", "c"], "Pack the bag"], ["Delete", ["a", "b"], "ock the door"]] as const) {
  void it(`rule: after blocks were deleted by ${name}, one more press of it takes one letter, and two Undos bring back the letter and then the blocks`, { skip }, async (t) => {
    const ann = await open(t), left = without(refs);
    await byDrag(ann, refs);
    await ann.ann.press(name);
    await ann.shows(left);
    await ann.ann.press(name);
    await ann.shows([eaten, ...left.slice(1)]);
    await ann.undo();
    await ann.shows(left);
    await ann.undo();
    await ann.shows(ALL);
    await ann.saves(ALL);
  });
  void it(`rule: ${name} was let go outside the window, so the page never heard of that: its next press works`, { skip }, async (t) => {
    const ann = await open(t), left = without(refs);
    await byDrag(ann, refs);
    await holds(ann, name);
    await ann.ann.browser.evaluate(`dispatchEvent(new Event("blur")); dispatchEvent(new Event("focus"))`);
    await ann.shows(left);
    await holds(ann, name, 0);
    await ann.shows([eaten, ...left.slice(1)]);
  });
  void it(`rule: while ${name} is still held after it deleted blocks, a letter is written, and its repeats go on doing nothing`, { skip }, async (t) => {
    const ann = await open(t), left = without(refs), [line = "", ...others] = left;
    await byDrag(ann, refs);
    await holds(ann, name);
    await ann.letter("q");
    for (let n = 0; n < 3; n++) await ann.ann.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...KEYS[name], autoRepeat: true });
    const written = [name === "Delete" ? `q${line}` : `${line}q`, ...others];
    await ann.saves(written);
    await ann.shows(written);
  });
}
for (const isWriting of [false, true]) void it(`rule: on a phone a block is deleted by its menu while ${isWriting ? "a line is being written: the cursor is in the line above" : "nothing is being written: no line gets the focus, so the keyboard stays closed"}`, { skip }, async (t) => {
  const ann = await open(t, NARROW);
  if (!isWriting) await ann.ann.browser.evaluate("document.activeElement.blur()");
  await ann.hand.tap("b", "Delete");
  await ann.shows(without(["b"]));
  if (isWriting) await goesOn(ann, "Pack the bags|", ["b"]);
  else assert.doesNotMatch(await ann.caret(), /\|/);
});
void it("rule: on a phone the only block is deleted by its menu while nothing is being written: no line gets the focus, and a tap on the page writes there", { skip }, async (t) => {
  const ann = await open(t, NARROW, LINES.slice(0, 1));
  await ann.ann.browser.evaluate("document.activeElement.blur()");
  await ann.hand.tap("a", "Delete");
  await ann.shows([""]);
  assert.doesNotMatch(await ann.caret(), /\|/);
  await ann.ann.tap(`document.querySelector(".sheet .b .txt")`);
  await ann.letter("q");
  await ann.saves(["q"]);
});
