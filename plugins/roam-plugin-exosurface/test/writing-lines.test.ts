// Lines made, split, joined, turned and reached by a press on a surface in Pi Roam, in real browsers: shared-page#acceptance-insert and #acceptance-new-page-here on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer } from "./one-server.ts";
import { drawn, hold, line, same, saved, seen, skip, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();

void it("Enter makes a line below or above, and the letters typed right after it stay in it", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "last")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("one");
    await surface.typeEach(" line");
    await surface.press("Enter");
    await surface.typeEach("second");
    await surface.press("Enter");
    await surface.typeEach("third");
    const all = ["first line", "second", "third", "last"];
    assert.deepEqual(await drawn(surface), all, "shown at once");
    assert.match(await surface.caret(), /: third\|$/);
    await until("the other person sees them", async () => same(await drawn(bob), all));
    await until("they are saved", async () => same(await saved(surface), all));

    // At the start of a line the new one is above, and the cursor stays with the words.
    await surface.putCaret("two", 0);
    await surface.press("Enter");
    await surface.typeEach("the ");
    await until("the empty line is above", async () => same(await saved(surface), ["first line", "second", "third", "", "the last"]));
    assert.equal(await surface.caret(), "two: the |last");

    // A press on the empty page below makes a last line, saved with its first letter.
    for (const type of ["mousePressed", "mouseReleased"]) await surface.browser.call("Input.dispatchMouseEvent", { type, x: 600, y: 700, button: "left", clickCount: 1 });
    assert.match(await surface.caret(), /^(?!nowhere|two).*: \|$/);
    assert.equal((await saved(surface)).length, 5);
    await surface.typeEach("bottom");
    await until("the last line is saved", async () => same(await saved(surface), ["first line", "second", "third", "", "the last", "bottom"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-line-edit: Enter inside a line splits it and Backspace at a line's start joins it, with the letters typed right after", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags and shoes"), line("two", "last")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("one", 9);
    await surface.typeEach("!");
    await surface.press("Enter");
    await surface.typeEach("Clean");
    assert.deepEqual(await drawn(surface), ["Pack bags!", "Clean and shoes", "last"], "shown at once");
    // Again in the line just made, back together, and typed on.
    await surface.press("Enter");
    await surface.typeEach("dogs");
    assert.deepEqual(await drawn(surface), ["Pack bags!", "Clean", "dogs and shoes", "last"]);
    for (let times = 0; times < 5; times++) await surface.press("Backspace");
    await surface.typeEach(" hats");
    const all = ["Pack bags!", "Clean hats and shoes", "last"];
    assert.deepEqual(await drawn(surface), all);
    await until("it is saved", async () => same(await saved(surface), all));
    await until("the other person sees it", async () => same(await drawn(bob), all));
    assert.match(await surface.caret(), /: Clean hats\| and shoes$/);

    // Two lines whose words are long saved; then each goes on as any line.
    await surface.putCaret("two", 0);
    await surface.press("Backspace");
    await surface.typeEach(" at ");
    const joined = ["Pack bags!", "Clean hats and shoes at last"];
    assert.deepEqual(await drawn(surface), joined);
    await until("the joined line is saved", async () => same(await saved(surface), joined));
    await bob.putCaret("one", 0);
    await bob.typeEach("Now ");
    await surface.says("one", "Now Pack bags!");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Backspace takes an empty line away, and a divider above a line; the last line's words can be taken away whole", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), insert("rule", { type: "group", text: false, value: { as: "divider" } }, {}), line("two", "last")]);
  try {
    await surface.putCaret("one");
    await surface.press("Enter");
    await surface.press("Enter");
    await surface.press("Backspace");
    await surface.press("Backspace");
    await surface.typeEach("!");
    await until("the empty lines are gone", async () => same(await saved(surface), ["first!", undefined, "last"]));
    await surface.putCaret("two", 0);
    await surface.press("Backspace");
    await until("the divider is gone", async () => same(await saved(surface), ["first!", "last"]));
    assert.equal(await surface.caret(), "two: |last");

    // Nothing is left, and it is written on like a new one.
    assert.ok((await surface.exo.act({ do: "remove", ref: "one" }, { do: "remove", ref: "two" })).ok);
    await until("the cursor is on a blank surface", async () => same(await drawn(surface), [""]) && /^(?!two|nowhere).*: \|$/.test(await surface.caret()));
    await surface.typeEach("Again");
    await until("its first line is saved", async () => same(await saved(surface), ["Again"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a letter stays before the cursor when the page redraws in the moment it is typed", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack  and shoes")]);
  try {
    // The end of a composition redraws its line: here as the first to hear of the letter, which the browser has put in by then.
    await surface.browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("input", ({ target }) => { target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); }, { capture: true })` });
    await surface.browser.reload();
    await surface.putCaret("one", 5);
    await surface.typeEach("bags");
    assert.equal(await surface.caret(), "one: Pack bags| and shoes");
    await until("it is saved", async () => same(await saved(surface), ["Pack bags and shoes"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("the first letter behind a paste stays before the cursor when other lines leave the screen in the moment it is typed", { skip }, async () => {
  const surface = await openSurface(Array.from({ length: 200 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}.`)));
  try {
    const { browser } = surface;
    // The browser's word of which lines are near the screen waits in `notices` while there is such a list.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const { IntersectionObserver: Its } = window;
      window.IntersectionObserver = class extends Its {
        constructor(does, how) {
          super((seen, own) => {
            if (window.notices) window.notices.push({ left: seen.some(({ target, isIntersecting }) => target.dataset.id === "l1" && !isIntersecting), tell: () => { does(seen, own); } });
            else does(seen, own);
          }, how);
        }
      };
    }` });
    await browser.reload();
    await surface.putCaret("l0");
    const { release } = await hold(surface); // What is pasted is in no document yet.
    await surface.paste(" Pack bags\nand shoes");
    await browser.evaluate(`window.notices = []; document.querySelector('.b[data-id="l199"]').scrollIntoView()`);
    await browser.wait("window.notices.some(({ left }) => left)");
    await browser.evaluate(`{ const { notices } = window; window.notices = undefined; for (const { tell } of notices) tell(); document.execCommand("insertText", false, "a"); }`);
    await surface.typeEach("bc");
    assert.match(await surface.caret(), /: and shoesabc\|$/);
    await release();
    await until("it is saved", async () => same((await saved(surface)).slice(0, 3), ["Line 0. Pack bags", "and shoesabc", "Line 1."]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** Just under Exo's bar, wherever that stands: on a surface without a model there are words above it. */
const underBar = ({ browser }: Pick<Surface, "browser">) => browser.evaluate<number>(`Math.round(document.querySelector(".exo-bar").getBoundingClientRect().bottom) + 13`);

void it("on a narrow screen a tap anywhere on a blank surface puts the cursor in its line", { skip }, async () => {
  const surface = await openSurface([], NARROW);
  try {
    const there = `document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]") && document.activeElement.offsetHeight > 0`;
    await until("the cursor is there on opening", () => surface.browser.evaluate<boolean>(there));
    for (const y of [await underBar(surface), 420, 700, 760]) { // Between Exo's bar and its circle, the first above the title's words, which are a field of their own.
      await surface.browser.evaluate("document.activeElement.blur()");
      await surface.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y }] });
      await surface.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await until(`a tap at ${String(y)} puts the cursor there`, () => surface.browser.evaluate<boolean>(there));
    }
    await surface.typeEach("Pack bags");
    await until("the line is saved", async () => same(await saved(surface), ["Pack bags"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a blank surface has the cursor and nothing else, and shows no empty line once another has written", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    await surface.press("Escape"); // At work: the circle does not open by itself (#476).
    const bob = await surface.another("Bob");
    await bob.press("Escape");
    const cleo = await surface.another("Cleo");
    await cleo.press("Escape");
    const page = <T,>(one: Pick<Surface, "browser">, what: string) => one.browser.evaluate<T>(what);
    const inLine = `document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]") && document.activeElement.offsetHeight > 0`;
    const click = async (y: number) => {
      for (const type of ["mousePressed", "mouseReleased"]) await surface.browser.call("Input.dispatchMouseEvent", { type, x: 600, y, button: "left", clickCount: 1 });
    };
    for (const one of [surface, bob, cleo]) await until("the cursor is there on opening", () => page<boolean>(one, inLine));
    assert.equal(await page(surface, `getComputedStyle(document.activeElement, "::before").content`), "none", "no words where nobody wrote");
    assert.equal(await page(surface, `(() => { let room = 0; for (let one = document.querySelector(".exo-editor"); one !== null; one = one.parentElement) room = Math.max(room, one.scrollHeight - one.clientHeight); return room; })()`), 0, "nothing scrolls");
    // Above the line and under Exo's status line, below it, and under the sheet itself.
    for (const y of [await underBar(surface), 400, 700, 850]) {
      await page(surface, "document.activeElement.blur()");
      await click(y);
      assert.ok(await page<boolean>(surface, inLine), `a press at ${String(y)} puts the cursor there`);
    }
    await surface.typeEach("Pack bags");
    for (const one of [bob, cleo]) await until("the others see that line alone", async () => same(await seen(one), ["Pack bags"]));
    // Their cursor was there all the time: what one types now is a line of his own, and Tab leaves the place for good.
    assert.equal(await page(bob, `document.activeElement.ariaLabel`), "Write a new line");
    await bob.typeEach("Book the train");
    assert.equal(await page(bob, `document.activeElement.ariaLabel`), "Text");
    await cleo.press("Tab");
    await until("nothing is left of it", () => page<boolean>(cleo, `document.querySelector(".unseen") === null`));
    const both = ["Pack bags", "Book the train"];
    await until("both lines are saved", async () => same(await saved(surface), both));
    for (const one of [surface, bob, cleo]) await until("and shown", async () => same(await seen(one), both));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const size of [NARROW, WIDE])
  void it(`an empty line says what can be done in it, in one row, ${String(size.width)} wide`, { skip }, async () => {
    const surface = await openSurface([insert("one", plain, { "": "Pack bags" })], size);
    try {
      await surface.putCaret("one");
      const high = await surface.browser.evaluate<number>("document.activeElement.offsetHeight");
      await surface.press("Enter");
      const hint = `getComputedStyle(document.activeElement, "::before").content`;
      await until("the empty line has the cursor", () => surface.browser.evaluate<boolean>(`document.activeElement.textContent === "" && ${hint} !== "none"`));
      assert.deepEqual(await surface.browser.evaluate(`[${hint}, document.activeElement.offsetHeight]`), ['"Write, / for blocks, @Exo to ask"', high]);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

const offered = ({ browser }: Surface) => browser.evaluate<readonly string[]>(`[...document.querySelectorAll('[role="option"]')].map((one) => one.textContent)`);

void it("acceptance-insert: a slash offers blocks, and the one picked takes the line's place", { skip }, async () => {
  const surface = await openSurface([line("one", "first")]);
  try {
    const kinds = async () => (await surface.exo.read()).blocks.map(({ type, value }) => [type, value]);
    await surface.putCaret("one");
    await surface.press("Enter");
    await surface.typeEach("/");
    assert.equal((await offered(surface)).length, 9);
    await surface.typeEach("head");
    assert.deepEqual(await offered(surface), ["Big heading", "Heading"]);
    await surface.press("ArrowDown");
    await surface.press("Enter");
    await surface.typeEach("Plan");
    assert.deepEqual(await drawn(surface), ["first", "Plan"]);
    await until("the heading is saved", async () => same(await kinds(), [["text", { as: "plain" }], ["text", { as: "heading", level: 2 }]]) && same(await saved(surface), ["first", "Plan"]));
    // Escape leaves the words, and a slash inside a line asks for nothing.
    await surface.press("Enter");
    await surface.typeEach("/to");
    await surface.press("Escape");
    assert.deepEqual(await offered(surface), []);
    await until("the words stay", async () => same(await saved(surface), ["first", "Plan", "/to"]));
    // A time is asked for first.
    await surface.press("Enter");
    await surface.typeEach("/time");
    await surface.press("Enter");
    await surface.typeEach("9:30");
    await surface.press("Enter");
    await surface.typeEach("Leave");
    await until("the time and its words are saved", async () => same((await kinds()).at(-1) ?? [], ["input", { holds: "time", value: "09:30" }]) && (await saved(surface)).at(-1) === "Leave");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** Where a press or a tap can be: from the first line's middle to the last one's at each pixel, at the start of a row, at its words, behind them and at the row's end. Not on a control. */
const POINTS = `(() => {
  const lines = [...document.querySelectorAll(".sheet .txt")].filter((one) => one.isContentEditable && one.offsetHeight > 0);
  const middle = (one) => { const { top, bottom } = one.getBoundingClientRect(); return Math.round((top + bottom) / 2); };
  const controls = [...document.querySelectorAll(".sheet :is(button, input)")].filter((one) => one.offsetHeight > 0).map((one) => one.getBoundingClientRect());
  const points = [];
  for (const [at, one] of lines.slice(0, -1).entries()) {
    const row = one.closest(".b").getBoundingClientRect();
    const box = one.getBoundingClientRect();
    const words = document.createRange();
    words.selectNodeContents(one);
    const end = Math.max(box.left, words.getBoundingClientRect().right);
    for (let y = middle(one); y <= middle(lines[at + 1]); y++)
      for (const x of new Set([row.left + 1, box.left - 4, box.left + 1, (box.left + end) / 2, end + 12, row.right - 1].map(Math.round))) {
        const hit = document.elementFromPoint(x, y);
        if (hit?.closest(".sheet") && !hit.closest("button, input")) points.push({ x, y, hit: hit.className + " of " + (hit.closest(".b")?.dataset.id ?? "the sheet"), control: controls.some(({ left, right, top, bottom }) => x > left - 24 && x < right + 24 && y > top - 24 && y < bottom + 24) });
      }
  }
  return points;
})()`;
interface Point {
  readonly x: number;
  readonly y: number;
  readonly hit: string;
  readonly control: boolean;
}
/** Presses at a point of the page, by a mouse or a finger. */
function presser({ browser }: Surface, viewport: Viewport) {
  let last = { x: 0, y: 0, at: 0 };
  /** Whether the cursor is in a line after a press at this point, with none in any before it. */
  const press = async ({ x, y }: Pick<Point, "x" | "y">) => {
    await browser.evaluate("document.activeElement.blur(); getSelection().removeAllRanges()");
    if (viewport.phone) {
      // Two taps near each other are one double tap, unless time lies between them.
      if (Math.hypot(x - last.x, y - last.y) < NEAR) await new Promise((done) => setTimeout(done, Math.max(0, last.at + 400 - Date.now())));
      for (const [type, touchPoints] of [["touchStart", [{ x, y }]], ["touchEnd", []]] as const) await browser.call("Input.dispatchTouchEvent", { type, touchPoints });
      last = { x, y, at: Date.now() };
    } else await Promise.all(["mousePressed", "mouseReleased"].map((type) => browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 })));
    return browser.evaluate<boolean>(`(async () => { for (let times = 0; times < ${viewport.phone ? "50" : "1"}; times++) { if (document.activeElement.matches(".sheet .txt") && document.activeElement.contains(getSelection().focusNode)) return true; await new Promise((done) => setTimeout(done, 10)); } return false; })()`);
  };
  return press;
}
/** Lines of every kind, the points to press on and around them, and a press there. */
async function pressable(viewport: Viewport, does: (page: { readonly surface: Surface; readonly points: readonly Point[]; readonly press: (at: Pick<Point, "x" | "y">) => Promise<boolean> }) => Promise<void>): Promise<void> {
  const as = (type: "text" | "input", value: object) => ({ type, text: true, value }) as Parameters<typeof insert>[1];
  const surface = await openSurface([
    line("one", "Pack bags"), insert("heading", as("text", { as: "heading", level: 2 }), { "": "The day" }), insert("bullet", as("text", { as: "bullet" }), { "": "Milk" }),
    insert("full", as("text", { as: "bullet" }), { "": "Bread" }), insert("held", plain, { "": "Rye" }, "full"), insert("held2", plain, { "": "or wheat" }, "full"),
    insert("todo", as("input", { holds: "check", value: false }), { "": "Book it" }), insert("time", as("input", { holds: "time", value: "09:30" }), { "": "Leave" }), line("empty", ""),
    insert("columns", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", { type: "group", text: true, value: { as: "stack" } }, { "": "" }, "columns"), insert("in", plain, { "": "In a column" }, "left"), insert("in2", plain, { "": "and below" }, "left"),
    insert("right", { type: "group", text: true, value: { as: "stack" } }, { "": "" }, "columns"), insert("beside", plain, { "": "Beside" }, "right"), line("last", "last"),
  ], viewport);
  try {
    const { browser } = surface;
    await surface.putCaret("last");
    // The page may be scrolled down to the last line.
    await browser.evaluate(`(() => { window.scrolled = []; for (let one = document.querySelector(".sheet"); one !== null; one = one.parentElement) window.scrolled.push([one, one.scrollTop]); })()`);
    const all = await browser.evaluate<readonly Point[]>(POINTS);
    assert.ok(all.length > 500);
    // A tap takes longer: some of those beside the words. One near a control is the control's: so the browser takes it. On a phone every line has some at both ends.
    const points = viewport.phone ? all.filter(({ hit, control }) => !hit.startsWith("txt") && !control).filter((_, n) => n % 4 === 0) : all;
    assert.ok(points.length > 10);
    const press = presser(surface, viewport);
    await does({ surface, points, press });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
/** Closer than this, two taps may be a double tap. */
const NEAR = 150;
/** The same points, each far from the one before it as long as there are such. */
function apart(points: readonly Point[]): readonly Point[] {
  const left = [...points], order: Point[] = [];
  while (left.length > 0) {
    const last = order.at(-1);
    const far = last === undefined ? 0 : left.findIndex(({ x, y }) => Math.hypot(x - last.x, y - last.y) >= NEAR);
    order.push(...left.splice(Math.max(0, far), 1));
  }
  return order;
}
const isOnWords = ({ hit }: Point) => hit.startsWith("txt");
for (const [how, viewport, where, takes] of [
  ["a click", WIDE, "on the lines' words", isOnWords],
  ["a click", WIDE, "between and beside the lines", (point: Point) => !isOnWords(point)],
  ["a tap", NARROW, "between and beside the lines", (point: Point) => !isOnWords(point)],
] as const)
  void it(`${how} anywhere ${where} puts the cursor in one`, { skip }, async () => {
    const missed = new Map<string, number[]>();
    // Taps on two pages at once: each waits a tenth of a second for its cursor.
    const pages = viewport.phone ? [0, 1] : [0];
    await Promise.all(pages.map((page) => pressable(viewport, async ({ points, press }) => {
      const pressed = points.filter(takes).filter((_, n) => n % pages.length === page);
      assert.ok(pressed.length > 10);
      for (const point of apart(pressed)) {
        const one = `${point.hit} at x ${String(point.x)}`;
        if (!(await press(point))) missed.set(one, [...(missed.get(one) ?? []), point.y]);
      }
    })));
    assert.deepEqual([...missed], [], "every press puts the cursor in a line");
  });
for (const [how, viewport] of [["a click", WIDE], ["a tap", NARROW]] as const)
  void it(`a letter typed after ${how} between and beside the lines is in the line that has the cursor`, { skip }, () =>
    pressable(viewport, async ({ surface, points, press }) => {
      const count = async () => (await drawn(surface)).join("").length;
      const before = await count();
      const lost: string[] = [];
      for (const point of apart(points.filter((one) => !isOnWords(one)).filter((_, n) => n % 9 === 0))) {
        await press(point);
        await surface.type("x");
        if ((await count()) !== before + 1) lost.push(`${point.hit} at ${String(point.x)}, ${String(point.y)}`);
        else await surface.press("Backspace");
        // Typing moves the row above Exo's blocks, and the page scrolls by it to hold the line still: back to where the points were taken.
        await surface.browser.evaluate("for (const [one, top] of window.scrolled) one.scrollTop = top");
      }
      assert.deepEqual(lost, [], "every letter typed then is in a line");
      // The dot of a bullet is at the start of its words; what is marked stays marked, and a tick is a tick.
      if (!viewport.phone) {
        const dot = await surface.browser.evaluate<Pick<Point, "x" | "y">>(`(() => { const { left, right, top, bottom } = ${surface.part("bullet", ".dotb")}.getBoundingClientRect(); return { x: (left + right) / 2, y: (top + bottom) / 2 }; })()`);
        await press(dot);
        assert.match(await surface.caret(), /^bullet: \|/);
        await surface.tick("todo");
        await surface.values({ todo: true });
      }
    }));

/** What has controls and lines and no frame of its own in a bullet: in `parent`, or each by itself. */
const holding = (by: string, parent: string | null) => {
  const button = { type: "button", text: true, value: { action: "go", sends: [], look: "default" } } as const;
  return [
    insert(`${by}-fold`, { type: "group", text: true, value: { as: "toggle", open: true } }, { "": `${by} fold` }, parent), insert(`${by}-folded`, plain, { "": "Folded" }, `${by}-fold`),
    insert(`${by}-button`, button, { "": `${by} go` }, parent),
    insert(`${by}-tabs`, { type: "group", text: false, value: { as: "tabs" } }, {}, parent),
    ...["one", "two"].flatMap((day) => [insert(`${by}-${day}`, { type: "group", text: true, value: { as: "tab" } }, { "": `${by} ${day}` }, `${by}-tabs`), insert(`${by}-${day}-line`, plain, { "": `Day ${day}` }, `${by}-${day}`)]),
    insert(`${by}-card`, { type: "group", text: true, value: { as: "card" } }, { "": `${by} card` }, parent), insert(`${by}-in-card`, plain, { "": "In a card" }, `${by}-card`), insert(`${by}-pay`, button, { "": `${by} pay` }, `${by}-card`),
  ];
};
for (const [how, viewport] of [["a click", WIDE], ["a tap", NARROW]] as const)
  void it(`${how} on what stands in a bullet is its own, as when it stands by itself, and one in the room around it puts the cursor in a line`, { skip }, async () => {
    const surface = await openSurface([insert("full", { type: "text", text: true, value: { as: "bullet" } }, { "": "Full" }), insert("held", plain, { "": "Held" }, "full"), ...holding("in", "full"), ...holding("own", null), line("last", "last")], viewport);
    try {
      const { browser } = surface;
      const press = presser(surface, viewport);
      /** Brings what `find` finds to the middle of the screen, and says where on it `points` lie. */
      const pointsOf = (find: string, points: string) => browser.evaluate<readonly { readonly x: number; readonly y: number }[]>(`((one) => { one.scrollIntoView({ block: "center" }); const q = one.getBoundingClientRect(); return (${points})(q, one); })(${find})`);
      const middle = "({ left, right, top, bottom }) => [{ x: (left + right) / 2, y: (top + bottom) / 2 }]";
      const control = (words: string) => `[...document.querySelectorAll(".sheet :is(summary, .a2ui-button, .a2ui-tab-button)")].find((one) => one.textContent.trim() === ${JSON.stringify(words)})`;
      await browser.evaluate(`{ window.clicked = []; document.addEventListener("click", ({ target }) => { clicked.push(target.closest("summary, button")?.textContent.trim()); }, true); }`);
      const taken: string[] = [];
      for (const by of ["in", "own"]) {
        for (const words of [`${by} go`, `${by} pay`, `${by} two`, `${by} fold`]) {
          const [at] = await pointsOf(control(words), middle);
          assert.ok(at);
          if (await press(at)) taken.push(words);
          assert.equal(await browser.evaluate("clicked.at(-1)"), words, "it has the press");
        }
        assert.equal(await browser.evaluate(`${control(`${by} fold`)}.closest("details").open`), false, "it is folded");
        assert.equal(await browser.evaluate(`${control(`${by} two`)}.classList.contains("a2ui-tab-button-active")`), true, "the other tab is open");
        // In a card and in a tab, but on no words and no control; at the right, as near the start of a line the browser itself puts the cursor in it. A tap near a button that lies over them is the button's.
        for (const [what, inside] of [["card", `${control(`${by} pay`)}.closest(".a2ui-card")`], ["tabs", `${control(`${by} two`)}.closest(".a2ui-tabs")`]] as const) {
          const points = await pointsOf(inside, `({ right, top, bottom }, one) => { const all = [], x = right - 3, controls = [...document.querySelectorAll(".sheet button")].filter((button) => !one.contains(button)).map((button) => button.getBoundingClientRect()).filter(({ width }) => width > 0); for (let y = Math.ceil(top) + 1; y < bottom - 1; y += ${viewport.phone ? "12" : "2"}) { const hit = document.elementFromPoint(x, y); if (one.contains(hit) && !hit.closest(".txt, button") && !controls.some(({ left, right, top, bottom }) => x > left - 24 && x < right + 24 && y > top - 24 && y < bottom + 24)) all.push({ x, y }); } return all; }`);
          assert.ok(points.length > 0);
          for (const point of points) {
            await pointsOf(inside, "() => []"); // Back where the points were taken: a press can move the page.
            if (await press(point)) taken.push(`${by} ${what} at ${String(point.x)}, ${String(point.y)}`);
          }
        }
      }
      assert.deepEqual(taken, [], "the cursor goes to no line");
      const room = await pointsOf(`document.querySelector('.b[data-id="full"] > .viz')`, `({ left, top, bottom }, one) => { const all = [], x = left + 11, controls = [...document.querySelectorAll(".sheet button")].map((button) => button.getBoundingClientRect()).filter(({ width }) => ${String(viewport.phone)} && width > 0); for (let y = Math.ceil(top) + 1; y < Math.min(bottom, innerHeight) - 1; y += 6) if (y > 60 && document.elementFromPoint(x, y) === one && !controls.some(({ left, right, top, bottom }) => x > left - 24 && x < right + 24 && y > top - 24 && y < bottom + 24)) all.push({ x, y }); return all; }`);
      assert.ok(room.length > (viewport.phone ? 4 : 10));
      const missed: number[] = [];
      for (const point of room) {
        await browser.evaluate(`document.querySelector('.b[data-id="full"] > .viz').scrollIntoView({ block: "center" })`);
        if (!(await press(point))) missed.push(point.y);
      }
      assert.deepEqual(missed, [], "a press beside them puts the cursor in a line");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("a marker typed at a line's start turns that line, with its words and what another types in it, and Backspace turns it back", { skip }, async () => {
  const surface = await openSurface([line("one", "Book the train"), line("two", "last")]);
  try {
    const kinds = async () => (await surface.exo.read()).blocks.map(({ ref, value }) => [ref, (value as { as?: string }).as ?? (value as { holds?: string }).holds]);
    const bob = await surface.another("Bob");
    await bob.putCaret("one");
    await surface.putCaret("one", 0);
    const { release } = await hold(surface);
    await surface.typeEach("[] Now ");
    await bob.typeEach(" today");
    assert.equal((await drawn(surface))[0], "Now Book the train", "shown at once");
    await release();
    const all = ["Now Book the train today", "last"];
    await until("it is a to-do with the words of both", async () => same(await saved(surface), all) && same(await kinds(), [["one", "check"], ["two", "plain"]]));
    for (const one of [surface, bob]) await until("and shown", async () => same(await drawn(one), all));
    await bob.typeEach("!");
    await surface.putCaret("one", 0);
    await surface.press("Backspace");
    await surface.typeEach("So: ");
    await until("it is text again, the same line", async () => same(await saved(surface), ["So: Now Book the train today!", "last"]) && same(await kinds(), [["one", "plain"], ["two", "plain"]]));

    // In a line that is not saved yet, and in one without words.
    await surface.putCaret("two");
    await surface.press("Enter");
    await surface.typeEach("- milk");
    await surface.press("Enter");
    await surface.typeEach("jam");
    await surface.press("Enter");
    await surface.press("Enter");
    await surface.typeEach("---end");
    const list = ["So: Now Book the train today!", "last", "milk", "jam", undefined, "end"];
    await until("a list, a divider and a line under it", async () => same(await saved(surface), list));
    assert.deepEqual((await kinds()).slice(2).map(([, kind]) => kind), ["bullet", "bullet", "divider", "plain"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("shared-page#acceptance-large-page: in the middle of two hundred lines each letter shows as it is typed, and the cursor stays in the line", { skip }, async () => {
  const surface = await openSurface(Array.from({ length: 200 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)}.`)));
  try {
    // A line can be typed in once it is in view, or near it.
    await surface.browser.evaluate(`document.querySelector('.b[data-id="l100"]').scrollIntoView({ block: "center" })`);
    await surface.putCaret("l100");
    const sentence = " We leave at nine.";
    for (let typed = 1; typed <= sentence.length; typed++) {
      await surface.typeEach(sentence.charAt(typed - 1));
      assert.equal(await surface.caret(), `l100: Line 100.${sentence.slice(0, typed)}|`);
    }
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
