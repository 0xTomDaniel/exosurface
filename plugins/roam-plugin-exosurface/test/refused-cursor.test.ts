// A Delete over words of several lines that is refused, in real browsers on a surface in Pi Roam, with a keyboard's own keys: the person
// writes on where it began, and who has gone elsewhere stays there.
import assert from "node:assert/strict";
import { it, type TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { WIDE } from "../demo/surface-page.ts";
import { dragWordsOn, type Letter } from "./drag-words-hands.ts";
import { insert } from "./every-kind.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { drawn, hold, line, offeredBy, same, until } from "./writing-live.ts";

const openSurface = await oneServer();
const LINES = [line("a", "Pack the bags"), line("b", "Book the train"), line("c", "Lock the door"), line("d", "Leave the keys"), line("e", "Go home now"), insert("n", { type: "input", text: true, value: { holds: "number", value: 4, unit: "" } }, { "": "Seats" })];
const REFUSED = ["Pack the bags", "Book the train", "Locsk the door", "Leave the keys", "Go home now", "Seats"];
type Ann = Awaited<ReturnType<typeof openSurface>>;
type Hands = ReturnType<typeof dragWordsOn>;
type Bob = Awaited<ReturnType<Ann["another"]>>;

/** Ann's `acts` are on their way while Bob writes in the line that the Delete ends in, and does `meanwhile`; then they are refused. */
async function refused(t: TestContext, acts: (mouse: Hands, ann: Ann) => Promise<unknown>, { lines = REFUSED, blocks = LINES, meanwhile, goes }: { readonly lines?: readonly string[]; readonly blocks?: typeof LINES; readonly meanwhile?: (bob: Bob, ann: Ann, release: (but?: string) => Promise<unknown>) => Promise<unknown>; readonly goes?: (ann: Ann) => Promise<unknown> } = {}) {
  const ann = await openSurface(blocks, WIDE), mouse = dragWordsOn(ann.browser);
  t.after(() => ann.close());
  await ann.putCaret("a", 5);
  const { release } = await hold(ann);
  await acts(mouse, ann);
  const bob = await ann.another("Bob");
  await bob.putCaret("c", 3);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("c")?.words[""], "Locsk the door"); });
  await meanwhile?.(bob, ann, release);
  await goes?.(ann);
  const before = await standsAt(ann);
  await release();
  await shows(ann, lines);
  return { ann, mouse, before, bob };
}
const shows = (ann: Ann, lines: readonly string[]) => until(`shown: ${lines.join(" | ")}`, async () => same(await drawn(ann), lines), async () => JSON.stringify(await drawn(ann)));
/** What has the focus, with the cursor, and how far the page is scrolled. */
const standsAt = ({ browser }: Ann) => browser.evaluate<readonly unknown[]>(`(() => { const one = document.activeElement; return [one.tagName, one.className, one.ariaLabel, one.closest(".b")?.dataset.id ?? null, one === document.body ? null : one.selectionStart ?? getSelection().focusOffset, [...document.querySelectorAll("*")].filter((box) => box.scrollTop > 0).map((box) => box.scrollTop)]; })()`);
const removes = async (bob: Bob, ref: string) => {
  await handleOn(bob.browser).press(ref);
  await handleOn(bob.browser).choose("Delete");
};
/** Bob removes the line while Ann's acts wait, and her page has drawn that. */
const removedBefore = (ref: string) => async (bob: Bob, ann: Ann, release: (but?: string) => Promise<unknown>) => {
  await release(`"edits"`);
  await removes(bob, ref);
  await ann.wait(`document.querySelector('.sheet .b[data-id="${ref}"]') === null`);
};
/** The next letter, by its key, stands in the line and is saved. */
async function writesOn({ ann, mouse }: Pick<Awaited<ReturnType<typeof refused>>, "ann" | "mouse">, ref: string, caret: string, lines: readonly string[]) {
  assert.equal(await ann.caret(), `${ref}: ${caret}`);
  await mouse.letter("q");
  const written = lines.map((words) => (words === caret.replace("|", "") ? caret.replace("|", "q") : words));
  await shows(ann, written);
  await ann.saved((now) => { assert.equal(now.get(ref)?.words[""], caret.replace("|", "q")); });
  assert.deepEqual(ann.errors(), []);
}
const FROM_A: readonly [Letter, Letter] = [["a", 5], ["c", 5]];

const WAYS: readonly (readonly [how: string, acts: (mouse: Hands, ann: Ann) => Promise<unknown>, offered: readonly string[]])[] = [
  ["Delete", async (mouse, ann) => { await mouse.selects(FROM_A); await ann.press("Delete"); }, []],
  ["Delete, with letters typed after it", async (mouse, ann) => { await mouse.selects(FROM_A); await ann.press("Delete"); await mouse.letter("x"); await mouse.letter("y"); }, ["xy"]],
  ["a letter typed over them", async (mouse) => { await mouse.selects(FROM_A); await mouse.letter("t"); }, ["t"]],
  ["a cut", async (mouse) => { await mouse.selects(FROM_A); await mouse.cut(); }, []],
];
for (const [how, acts, offered] of WAYS) void it(`shared-page#acceptance-drag-words-delete: words of several lines taken out by ${how}, and refused: the cursor is where they began, and the next letter stands there and is saved`, { skip }, async (t) => {
  const one = await refused(t, acts);
  await writesOn(one, "a", "Pack |the bags", REFUSED);
  assert.deepEqual(await offeredBy(one.ann), offered);
});

void it("rule: a refused Delete that began in a line not saved yet: the cursor is where it began in that line, and the next letter is saved", { skip }, async (t) => {
  const ann = await openSurface(LINES, WIDE), mouse = dragWordsOn(ann.browser);
  t.after(() => ann.close());
  await ann.putCaret("b");
  const { release } = await hold(ann);
  await ann.press("Enter");
  await ann.typeEach("Buy bread");
  const made = await ann.browser.evaluate<string>(`document.activeElement.closest(".b").dataset.id`);
  await mouse.selects([[made, 4], ["c", 5]]);
  await ann.press("Delete");
  const bob = await ann.another("Bob");
  await bob.putCaret("c", 3);
  await bob.typeEach("s");
  await ann.saved((now) => { assert.equal(now.get("c")?.words[""], "Locsk the door"); });
  await release();
  const lines = [...REFUSED.slice(0, 2), "Buy bread", ...REFUSED.slice(2)];
  await shows(ann, lines);
  await writesOn({ ann, mouse }, made, "Buy |bread", lines);
});

/** A page long enough to scroll, and the person far down in it. */
const MORE = Array.from({ length: 60 }, (_, n) => `More ${String(n)}`);
const LONG = [...LINES, ...MORE.map((words, n) => line(`m${String(n)}`, words))];
const SCROLLER = `(() => { for (let one = document.querySelector(".sheet"); one; one = one.parentElement) if (one.scrollHeight > one.clientHeight + 100 && ["auto", "scroll"].includes(getComputedStyle(one).overflowY)) return one; return document.scrollingElement; })()`;
const scrolls = async ({ browser }: Ann) => { assert.ok(await browser.evaluate<number>(`((one) => { one.scrollTop = 900; return one.scrollTop; })(${SCROLLER})`) > 500, "the page scrolls"); };
const DELETES = async (mouse: Hands, ann: Ann) => { await mouse.selects(FROM_A); await ann.press("Delete"); };
const WITHOUT_A = REFUSED.slice(1);
void it("rule: the line that a refused Delete began in was removed, and the page heard it before the answer: the cursor is in the nearest line", { skip }, async (t) => {
  await writesOn(await refused(t, DELETES, { lines: WITHOUT_A, meanwhile: removedBefore("a") }), "b", "|Book the train", WITHOUT_A);
});
void it("rule: the line that a refused Delete began in was removed, and the page hears it right after the answer: the cursor is in the nearest line", { skip }, async (t) => {
  let sends: (() => Promise<unknown>) | undefined;
  const one = await refused(t, DELETES, { meanwhile: async (bob) => {
    sends = (await hold(bob)).release;
    await removes(bob, "a");
  } });
  await sends?.();
  await shows(one.ann, WITHOUT_A);
  await writesOn(one, "b", "|Book the train", WITHOUT_A);
});
void it("rule: the same while another act of the person's is taken between that news and the refusal: the cursor is in the nearest line", { skip }, async (t) => {
  const lines = [...WITHOUT_A.slice(0, 3), "Good", "night", "Seats"];
  const one = await refused(t, async (mouse, ann) => {
    await ann.putCaret("e");
    await ann.press("Enter");
    await ann.typeEach("night");
    await DELETES(mouse, ann);
  }, { blocks: LINES.map((one) => (one.block.ref === "e" ? line("e", "Good") : one)), lines, meanwhile: async (bob, ann, release) => {
    await removedBefore("a")(bob, ann, release);
    await release(`"do":"join"`);
    await ann.saved((now) => { assert.ok([...now.values()].some(({ words }) => words[""] === "night"), "the other act is taken"); });
  } });
  await writesOn(one, "b", "|Book the train", lines);
});
void it("rule: the line that has the cursor since a refusal is removed long after it: nothing takes the focus and nothing scrolls, as for any line", { skip }, async (t) => {
  const { ann, bob } = await refused(t, DELETES, { blocks: LONG, lines: [...REFUSED, ...MORE] });
  await sleep(4_000);
  await scrolls(ann);
  await removes(bob, "a");
  await shows(ann, [...WITHOUT_A, ...MORE]);
  await sleep(100);
  assert.equal(await ann.browser.evaluate("document.activeElement === document.body"), true, "nothing took the focus");
  assert.ok(await ann.browser.evaluate<number>(`${SCROLLER}.scrollTop`) > 500, "the page is where they read");
});
for (const isGone of [false, true]) void it(`rule: a person who has scrolled away from the line before their Delete is refused${isGone ? ", and that line was removed," : ""} stays where they read, and the cursor is in ${isGone ? "the nearest line" : "the line"}`, { skip }, async (t) => {
  let before = 0;
  const reads = ({ browser }: Ann) => browser.evaluate<number>(`document.querySelector('[data-id="m40"]').getBoundingClientRect().top`);
  const lines = [...(isGone ? WITHOUT_A : REFUSED), ...MORE];
  const one = await refused(t, DELETES, { blocks: LONG, lines, ...(isGone && { meanwhile: removedBefore("a") }), goes: async (ann) => {
    await scrolls(ann);
    before = await reads(ann);
  } });
  await sleep(100);
  assert.ok(Math.abs(await reads(one.ann) - before) < 2, "the lines on the screen stay where they are");
  await (isGone ? writesOn(one, "b", "|Book the train", lines) : writesOn(one, "a", "Pack |the bags", lines));
});
void it("rule: a Backspace that joins two lines is refused, as the line above was removed: the cursor is in the nearest line", { skip }, async (t) => {
  const lines = ["Pack the bags", "Locsk the door", "Leave the keys", "Go home now", "Seats"];
  const one = await refused(t, async (_, ann) => { await ann.putCaret("c", 0); await ann.press("Backspace"); }, { lines, meanwhile: removedBefore("b") });
  await writesOn(one, "a", "Pack the bags|", lines);
});

void it("rule: two Deletes on top of each other, both refused: the cursor is where the last one began, and the next letter is saved", { skip }, async (t) => {
  const one = await refused(t, async (mouse, ann) => {
    await mouse.selects(FROM_A);
    await ann.press("Delete");
    await mouse.selects([["a", 2], ["d", 5]]);
    await ann.press("Delete");
  });
  await writesOn(one, "a", "Pa|ck the bags", REFUSED);
});

/** Where the person goes before the answer. */
const PLACES: Readonly<Record<string, (ann: Ann) => Promise<unknown>>> = {
  "another line": (ann) => ann.putCaret("e", 3),
  "another place in the line": (ann) => ann.putCaret("a", 2),
  "a number": (ann) => ann.click(ann.part("n", ".val")),
  "a comment": async ({ browser }) => {
    const hand = handleOn(browser);
    await hand.press("e");
    await hand.choose("Comment");
    await browser.wait(`document.activeElement?.matches("textarea, input, [role=textbox]") && !document.activeElement.matches(".txt")`);
  },
  "the title": ({ browser }) => browser.evaluate(`document.querySelector(".surface-name [role=textbox]").focus()`),
  "the field to Exo": async ({ browser }) => {
    for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "j", code: "KeyJ", windowsVirtualKeyCode: 74, modifiers: 2 });
    await browser.wait(`document.activeElement?.matches("textarea, input, [role=textbox]") && !document.activeElement.matches(".txt")`);
  },
  "no field at all": ({ browser }) => browser.evaluate("document.activeElement.blur()"),
};
for (const [where, goes] of Object.entries(PLACES)) void it(`rule: a person who has gone to ${where} before their Delete is refused stays there`, { skip }, async (t) => {
  const { ann, before } = await refused(t, async (mouse, one) => { await mouse.selects(FROM_A); await one.press("Delete"); }, { goes });
  await sleep(100);
  assert.deepEqual(await standsAt(ann), before);
  assert.deepEqual(ann.errors(), []);
});
for (const where of ["the title", "the field to Exo"]) void it(`rule: the line with the cursor was removed while the Delete waits, and the person has gone to ${where}: refused, they stay there`, { skip }, async (t) => {
  const { ann, before } = await refused(t, DELETES, { lines: WITHOUT_A, meanwhile: removedBefore("a"), goes: PLACES[where] ?? assert.fail() });
  await sleep(100);
  assert.deepEqual(await standsAt(ann), before);
});
