// New lines on a surface in Pi Roam, in real browsers: shared-page#acceptance-insert and #acceptance-new-page-here on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, openSurface, WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
type Surface = Awaited<ReturnType<typeof openSurface>>;
const drawn = async (one: Pick<Surface, "lines">) => (await one.lines()).map(({ words }) => words);
/** The lines a person sees: not the one that only holds their cursor. */
const seen = ({ browser }: Pick<Surface, "browser">) => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".sheet .b")].filter((line) => line.checkVisibility({ checkOpacity: true })).map((line) => line.querySelector(".txt").textContent)`);
const saved = async (surface: Surface) => (await surface.exo.read()).blocks.map(({ words }) => words[""]);
const until = async (what: string, holds: () => Promise<boolean>) => {
  const end = Date.now() + 15_000;
  while (!(await holds())) {
    assert.ok(Date.now() < end, what);
    await new Promise((done) => setTimeout(done, 20));
  }
};
/** Keeps back all that the page sends, until `release`. */
const hold = async ({ browser }: Pick<Surface, "browser">) => {
  await browser.evaluate(`(() => { const { send } = WebSocket.prototype; const kept = []; WebSocket.prototype.send = function (data) { kept.push([this, data]); }; window.release = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept) send.call(socket, data); }; })()`);
  return { release: () => browser.evaluate("window.release()") };
};
const same = (one: readonly unknown[], other: readonly unknown[]) => JSON.stringify(one) === JSON.stringify(other);

void it("two people start on a blank surface at once; both keep their words", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    await surface.press("Escape"); // At work: the circle does not open by itself (#476).
    const bob = await surface.another("Bob");
    await bob.press("Escape");
    for (const one of [surface, bob]) await until("the cursor is on the blank surface", async () => /^(?!nowhere).*: \|$/.test(await one.caret()));
    assert.deepEqual(await saved(surface), [], "nothing is saved before a letter is typed");
    await Promise.all([surface.typeEach("Pack bags"), bob.typeEach("Book the train")]);
    const both = async (one: Pick<Surface, "lines">) => same((await drawn(one)).sort(), ["Book the train", "Pack bags"]);
    await until("both see both lines", async () => (await both(surface)) && (await both(bob)));
    await until("both lines are saved", async () => same((await saved(surface)).sort(), ["Book the train", "Pack bags"]));
    assert.match(await surface.caret(), /: Pack bags\|$/);
    assert.match(await bob.caret(), /: Book the train\|$/);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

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

void it("a new line that was not sent yet comes back after a reload, with a word composed in it", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "last")]);
  try {
    await surface.putCaret("one");
    await hold(surface);
    await surface.typeEach(" line");
    await surface.press("Enter");
    const compose = (text: string) => surface.browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
    await compose("k");
    await compose("kan");
    await surface.type("缶");
    await surface.typeEach(" and more");
    const all = ["first line", "缶 and more", "last"];
    assert.deepEqual(await drawn(surface), all);
    assert.deepEqual(await saved(surface), ["first", "last"]);
    await surface.browser.reload();
    await until("the line and its words are saved, once", async () => same(await saved(surface), all));
    await until("and shown", async () => same(await drawn(surface), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a refused line goes away again, says why, and this device keeps its words", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "last")]);
  try {
    await surface.putCaret("one");
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("mine to keep");
    assert.deepEqual(await drawn(surface), ["first", "mine to keep", "last"]);
    assert.ok((await surface.exo.act({ do: "remove", ref: "two" })).ok);
    await release();
    await until("the line is taken back", async () => same(await drawn(surface), ["first"]));
    await surface.shows("Nothing was changed.");
    await until("this device keeps its words", () => surface.browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes("mine to keep") && kept.includes("refused"))`));
    assert.deepEqual(await saved(surface), ["first"]);
  } finally {
    await surface.close();
  }
});

void it("Enter inside a line splits it and Backspace at a line's start joins it, with the letters typed right after", { skip }, async () => {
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

void it("a split not sent yet comes back after a reload with what was typed in both parts; one whose mark is gone loses no letters", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags and shoes")]);
  try {
    await surface.putCaret("one", 9);
    await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("Buy");
    await surface.putCaret("one");
    await surface.typeEach(" now");
    const all = ["Pack bags now", "Buy and shoes"];
    assert.deepEqual(await drawn(surface), all);
    await surface.browser.reload();
    await until("both parts are saved, once", async () => same(await saved(surface), all));
    await until("and shown", async () => same(await drawn(surface), all));

    await surface.putCaret("one", 4);
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("mine to keep");
    assert.ok((await surface.exo.act({ do: "text", ref: "one", old: "Pack bags now", new: "Other words" })).ok);
    await release();
    await until("the line is drawn anew", async () => same(await drawn(surface), ["Other words", "Buy and shoes"]));
    await until("this device keeps the letters", () => surface.browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes("mine to keep") && kept.includes("refused"))`));
    await surface.putCaret("one", 5);
    await surface.press("Enter");
    await until("Enter works again", async () => same(await saved(surface), ["Other", " words", "Buy and shoes"]));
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

void it("what another types in a line while it is joined is shown once the line has both", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags"), line("two", " and shoes")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("two", 0);
    const { release } = await hold(surface);
    await surface.press("Backspace");
    await bob.putCaret("one", 0);
    await bob.type("Now ");
    await until("his words are saved", async () => same(await saved(surface), ["Now Pack bags", " and shoes"]));
    await release();
    await until("both are saved", async () => same(await saved(surface), ["Now Pack bags and shoes"]));
    await until("both are shown", async () => same(await drawn(surface), ["Now Pack bags and shoes"]));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("on a narrow screen a tap anywhere on a blank surface puts the cursor in its line", { skip }, async () => {
  const surface = await openSurface([], NARROW);
  try {
    const there = `document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]") && document.activeElement.offsetHeight > 0`;
    await until("the cursor is there on opening", () => surface.browser.evaluate<boolean>(there));
    for (const y of [150, 420, 700, 760]) { // Exo's circle is below that.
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
    // Above the line and under Exo's status line, below it, and under the sheet itself.
    for (const y of [140, 400, 700, 850]) {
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

/** Redraws the whole page in the moments `what` of each letter, as the first to hear of it; Escape in a time does. */
const redrawAt = async ({ browser }: Surface, ...what: readonly string[]) => {
  await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `for (const what of ${JSON.stringify(what)}) addEventListener(what, (event) => {
    if (window.refuses && what === "beforeinput") event.preventDefault();
    document.querySelector('.b[data-id="at"] .when').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }, { capture: true })` });
  await browser.reload();
};
const time = insert("at", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Leave" });

void it("a word being composed stays one word when the page redraws at each of its letters", { skip }, async () => {
  const surface = await openSurface([line("one", "pack"), time]);
  try {
    const bob = await surface.another("Bob");
    await redrawAt(surface, "beforeinput", "input", "compositionupdate");
    await surface.putCaret("one");
    for (const text of ["k", "ka", "kan"]) {
      await surface.browser.call("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      assert.equal(await surface.caret(), `one: pack${text}|`);
      if (text === "ka") {
        await bob.putCaret("one", 0);
        await bob.type("Now ");
        await until("his words are saved", async () => (await saved(surface))[0]?.startsWith("Now pack") === true);
      }
    }
    // Were the composition over, this would come behind its letters and not in their place.
    await surface.type("缶");
    await until("it is saved once", async () => same(await saved(surface), ["Now pack缶", "Leave"]));
    for (const one of [surface, bob]) await one.says("one", "Now pack缶");
    assert.equal(await surface.caret(), "one: Now pack缶|");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a key that brings no letter makes no letter of what others typed", { skip }, async () => {
  const surface = await openSurface([line("one", "pack"), time]);
  try {
    const bob = await surface.another("Bob");
    await redrawAt(surface, "beforeinput", "input");
    const redraw = () => surface.browser.evaluate(`document.querySelector('.b[data-id="at"] .when').dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    let words = "pack";
    const bobTypes = async (more: string) => {
      await bob.putCaret("one", 0);
      await bob.type(more);
      words = more + words;
      await until(`the line says "${words}"`, async () => (await drawn(surface))[0] === words);
      await redraw();
      await redraw();
    };
    await surface.putCaret("one");
    await surface.browser.evaluate("window.refuses = true");
    await surface.type("x");
    await bobTypes("a ");
    await surface.browser.evaluate("window.refuses = false");
    await surface.browser.evaluate(`(() => { const clipboardData = new DataTransfer(); clipboardData.setData("text/plain", " two lines \\n"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true })); })()`);
    words += "two lines";
    await until("one line pasted stays in the line", async () => (await drawn(surface))[0] === words);
    await bobTypes("b ");
    await surface.press("Enter");
    await bobTypes("c ");
    await surface.typeEach("mine");
    const all = ["c b a packtwo lines", "mine", "Leave"];
    await until("each is saved once", async () => same(await saved(surface), all));
    assert.deepEqual(await drawn(surface), all);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** A page that hears nothing of a change on the surface while `window.deaf`; `window.missed` counts what it did not hear. */
const DEAF = `(() => {
  window.missed = 0;
  const { addEventListener } = WebSocket.prototype;
  const heard = (listener) => (event) => {
    if (window.deaf && event.data instanceof ArrayBuffer && new TextDecoder().decode(event.data).includes("recent")) window.missed++;
    else if (typeof listener === "function") listener(event);
    else listener.handleEvent(event);
  };
  WebSocket.prototype.addEventListener = function (what, listener, options) { return addEventListener.call(this, what, what === "message" ? heard(listener) : listener, options); };
  Object.defineProperty(WebSocket.prototype, "onmessage", { set(listener) { addEventListener.call(this, "message", heard(listener)); } });
})()`;
void it("a line shows the words its text has when it is opened, though nothing else draws the page then", { skip }, async () => {
  // The last line is too far below for its text to be open.
  const surface = await openSurface([...Array.from({ length: 120 }, (_, n) => line(`line-${String(n)}`, "words")), line("last", "old words")]);
  const { browser } = surface;
  try {
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: DEAF });
    await browser.reload();
    await surface.says("last", "old words");
    await browser.evaluate("window.deaf = true");
    const bob = await surface.another("Bob");
    const goThere = `document.querySelector('.b[data-id="last"]').scrollIntoView()`;
    await bob.browser.evaluate(goThere);
    await bob.putCaret("last", 0);
    await bob.type("not ");
    await until("his words are saved", async () => (await saved(surface)).at(-1) === "not old words");
    assert.ok((await surface.exo.act(insert("unheard", plain, { "": "a new line" }, null, "line-0"))).ok);
    await until("the page did not hear of it", () => browser.evaluate<boolean>("window.missed > 0"));
    await browser.evaluate(goThere);
    await surface.says("last", "not old words");
    assert.equal((await drawn(surface)).includes("a new line"), false, "nothing else drew it");
  } finally {
    await surface.close();
  }
});

const offered = ({ browser }: Surface) => browser.evaluate<readonly string[]>(`[...document.querySelectorAll('[role="option"]')].map((one) => one.textContent)`);

void it("a slash offers blocks, and the one picked takes the line's place", { skip }, async () => {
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

void it("a paste of many lines arrives whole, on a blank surface and inside a line, and typing goes on behind it", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    await surface.press("Escape"); // At work: the circle does not open by itself (#476).
    const bob = await surface.another("Bob");
    await until("the cursor is there", async () => /^(?!nowhere).*: \|$/.test(await surface.caret()));
    await surface.paste("Pack bags\r\n\r\nBook the train\n");
    await surface.typeEach(" today");
    const first = ["Pack bags", "Book the train today"];
    assert.deepEqual(await drawn(surface), first);
    await until("it is saved", async () => same(await saved(surface), first));

    const [{ ref } = { ref: "" }] = await surface.lines();
    await surface.putCaret(ref, 5);
    await surface.paste("shoes\nand hats\nand ");
    await surface.typeEach("two ");
    const all = ["Pack shoes", "and hats", "and two bags", "Book the train today"];
    assert.deepEqual(await drawn(surface), all);
    await until("it is saved whole", async () => same(await saved(surface), all));
    await until("the other person sees it", async () => same(await seen(bob), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("70,000 letters pasted as a thousand lines, and as one line, arrive whole for the writer and a reader", { skip }, async () => {
  const surface = await openSurface([line("one", ""), line("two", "")]);
  try {
    const bob = await surface.another("Bob");
    const lines = Array.from({ length: 1000 }, (_, n) => `${String(n).padStart(4, "0")} ${"word ".repeat(13)}`);
    const long = "letters ".repeat(8750);
    await surface.putCaret("one");
    await surface.paste(lines.join("\n"));
    await surface.typeEach("!");
    const all = [...lines.slice(0, -1), `${lines.at(-1) ?? ""}!`, ""];
    await until("the lines are saved", async () => same(await saved(surface), all));
    await until("the writer has them", async () => same(await drawn(surface), all));
    await until("the reader has them", async () => same(await drawn(bob), all));
    const before = (await surface.exo.read()).revision;
    await surface.putCaret("two");
    // One line of it, as many programs give it: with a break behind it.
    await surface.paste(`${long.trim()}\n`);
    await until("the long line is saved", async () => (await saved(surface)).at(-1) === long.trim());
    assert.ok((await surface.exo.read()).revision > before);
    await until("the reader has it", async () => (await drawn(bob)).at(-1) === long.trim());
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** While `window.late`, what the page asks to open a text stays on its way, or "all" it sends, until `window.arrive()`. */
const LATE = `(() => {
  window.late = true;
  const { send } = WebSocket.prototype;
  const kept = [];
  WebSocket.prototype.send = function (data) {
    if (window.late === "all" || window.late && (typeof data === "string" ? data : new TextDecoder().decode(data)).includes('"slot"')) kept.push([this, data]);
    else send.call(this, data);
  };
  // What asks for the text of the line refused arrives as nothing the server can take: "slut" for "slot", the other bytes as they are.
  const spoilt = (data, ref) => {
    const bytes = new Uint8Array(ArrayBuffer.isView(data) ? data.slice() : data.slice(0));
    const at = new TextDecoder("latin1").decode(bytes).indexOf('"ref":"' + ref + '","slot"');
    if (at >= 0) bytes[at + ref.length + 12] = "u".charCodeAt(0);
    return bytes;
  };
  window.arrive = (refused) => { window.late = false; for (const [socket, data] of kept.splice(0)) send.call(socket, refused === undefined ? data : spoilt(data, refused)); };
})()`;
for (const [how, viewport] of [["a click", WIDE], ["a tap", NARROW]] as const)
  void it(`${how} on words whose text is not open yet puts the cursor there, and what is typed then is in them once`, { skip }, async () => {
    const surface = await openSurface(Array.from({ length: 120 }, (_, n) => line(`l${String(n)}`, `Line ${String(n)} here`)), viewport);
    try {
      const { browser } = surface;
      const bob = await surface.another("Bob");
      /** Before letter 5 of a line, as soon as its words are there. */
      const press = async (ref: string) => {
        await browser.wait(`${surface.part(ref, ".txt")}?.firstChild?.length > 4`);
        const { x, y } = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => { const range = document.createRange(); const words = ${surface.part(ref, ".txt")}.firstChild; range.setStart(words, 5); range.setEnd(words, 6); const { left, top, bottom } = range.getBoundingClientRect(); return { x: left + 1, y: (top + bottom) / 2 }; })()`);
        if (viewport.phone) for (const [type, touchPoints] of [["touchStart", [{ x, y }]], ["touchEnd", []]] as const) await browser.call("Input.dispatchTouchEvent", { type, touchPoints });
        else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
        await until(`the cursor is in ${ref}`, async () => (await surface.caret()).startsWith(`${ref}: Line |`));
      };
      const isIn = async (ref: string, words: string) => {
        const at = Number(ref.slice(1));
        await until(`${ref} is saved: ${words}`, async () => (await saved(surface))[at] === words);
        for (const one of [surface, bob]) await until(`${ref} is shown: ${words}`, async () => (await drawn(one))[at] === words);
      };
      const isShut = async (ref: string) => { assert.equal(await browser.evaluate(`${surface.part(ref, ".txt")}.isContentEditable`), false, "its text is not open"); };
      const kept = (words: string) => browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes(${JSON.stringify(words)}))`);

      // As it comes, with nothing held back.
      for (const ref of ["l2", "l3", "l4"]) {
        await browser.reload();
        await press(ref);
        await surface.typeEach("new ");
        await isIn(ref, `Line new ${ref.slice(1)} here`);
      }
      // The text comes late, and Exo changes the words before the cursor meanwhile.
      await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE });
      await browser.reload();
      await browser.wait(`${surface.part("l5", ".txt")}?.textContent`);
      await isShut("l5");
      await press("l5");
      await surface.typeEach("new ");
      assert.equal(await surface.caret(), "l5: Line new |5 here");
      assert.ok((await surface.exo.act({ do: "text", ref: "l5", old: "Line", new: "One long line" })).ok);
      await until("this device keeps it", () => kept("new "));
      // One that is pressed and left is as before.
      await press("l6");
      await press("l7");
      await surface.typeEach("too ");
      assert.ok((await surface.exo.act({ do: "text", ref: "l6", old: "Line", new: "Other" })).ok);
      await browser.evaluate("window.arrive()");
      await isIn("l5", "One long line new 5 here");
      await isIn("l6", "Other 6 here");
      await isIn("l7", "Line too 7 here");
      await surface.typeEach("and ");
      await isIn("l7", "Line too and 7 here");
      // A jump far down and back, and a reload before the text is there.
      const jump = (to: string) => browser.evaluate(`${surface.part(to, ".txt")}.scrollIntoView({ block: "center" })`);
      await jump("l119");
      await until("the first lines are shut", () => browser.evaluate<boolean>(`!${surface.part("l8", ".txt")}.isContentEditable`));
      // All of it: Roam may still hold the text for the page, which then asks less.
      await browser.evaluate(`window.late = "all"`);
      await jump("l8");
      await isShut("l8");
      await press("l8");
      await surface.typeEach("new ");
      await until("this device keeps that", () => kept("new "));
      await browser.reload();
      await browser.wait("window.late");
      await browser.evaluate("window.arrive()");
      await isIn("l8", "Line new 8 here");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

/** Types in lines whose texts are not open yet: what they cannot take is offered, and an act behind it goes on. */
async function withEarly(does: (surface: Surface, early: { readonly typeIn: (ref: string, words: string) => Promise<void>; readonly offered: () => Promise<readonly string[]>; readonly goesOn: (words: string) => Promise<void> }) => Promise<void>) {
  const surface = await openSurface([line("aa", "Pack bags"), line("bb", "Call Anna"), line("cc", "Lock up")]);
  try {
    const { browser } = surface;
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: LATE });
    const typeIn = async (ref: string, words: string) => {
      const one = surface.part(ref, ".txt");
      await browser.wait(`${one}?.textContent`);
      assert.equal(await browser.evaluate(`${one}.isContentEditable`), false, "its text is not open");
      const { x, y } = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(({ left, top, height }) => ({ x: left + 2, y: top + height / 2 }))(${one}.getBoundingClientRect())`);
      for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      await surface.typeEach(words);
    };
    const offered = () => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".refused .said")].map((one) => one.textContent)`);
    /** An act waits for all that was typed before it. */
    const goesOn = async (words: string) => {
      await surface.putCaret("bb");
      await surface.press("Enter");
      await surface.typeEach(words);
      await until(`the act behind them is saved: ${words}`, async () => (await saved(surface)).includes(words));
    };
    await browser.reload();
    await does(surface, { typeIn, offered, goesOn });
  } finally {
    await surface.close();
  }
}

void it("words typed in a line that is taken away before its text is open are offered once, also when it comes back, and what waits behind them goes on", { skip }, () =>
  withEarly(async (surface, { typeIn, offered, goesOn }) => {
    await typeIn("aa", "mine ");
    assert.ok((await surface.exo.act({ do: "remove", ref: "aa" })).ok);
    await until("its words are offered", async () => same(await offered(), ["mine "]));
    await until("the line is gone", async () => same(await drawn(surface), ["Call Anna", "Lock up"]));
    assert.ok((await surface.exo.act({ do: "putBack", ref: "aa" })).ok);
    await until("the line is back", async () => same(await drawn(surface), ["Pack bags", "Call Anna", "Lock up"]));
    await surface.browser.evaluate("window.arrive()");
    await goesOn("one more");
    assert.deepEqual(await saved(surface), ["Pack bags", "Call Anna", "one more", "Lock up"]);
    assert.deepEqual(await offered(), ["mine "]);
    assert.deepEqual(surface.errors(), []);
  }));

void it("words typed in a line whose text the server refuses to open are offered once, and what waits behind them goes on", { skip }, () =>
  withEarly(async (surface, { typeIn, offered, goesOn }) => {
    await typeIn("cc", "too ");
    await surface.browser.evaluate("window.arrive('cc')");
    await until("they are offered", async () => same(await offered(), ["too "]));
    await surface.says("cc", "Lock up");
    assert.equal(await surface.browser.evaluate(`${surface.part("cc", ".txt")}.isContentEditable`), false);
    await goesOn("and more");
    assert.deepEqual(await saved(surface), ["Pack bags", "Call Anna", "and more", "Lock up"]);
    assert.deepEqual(await offered(), ["too "]);
  }));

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
for (const [how, viewport] of [["a click", WIDE], ["a tap", NARROW]] as const)
  void it(`${how} anywhere between and beside the lines puts the cursor in one, and a letter typed then is in it`, { skip }, async () => {
    const as = (type: "text" | "input", value: object) => ({ type, text: true, value }) as Parameters<typeof insert>[1];
    const surface = await openSurface([
      line("one", "Pack bags"), insert("heading", as("text", { as: "heading", level: 2 }), { "": "The day" }), insert("bullet", as("text", { as: "bullet" }), { "": "Milk" }),
      insert("todo", as("input", { holds: "check", value: false }), { "": "Book it" }), insert("time", as("input", { holds: "time", value: "09:30" }), { "": "Leave" }), line("empty", ""),
      insert("columns", { type: "group", text: false, value: { as: "columns" } }, {}), insert("left", { type: "group", text: true, value: { as: "stack" } }, { "": "" }, "columns"), insert("in", plain, { "": "In a column" }, "left"), insert("in2", plain, { "": "and below" }, "left"),
      insert("right", { type: "group", text: true, value: { as: "stack" } }, { "": "" }, "columns"), insert("beside", plain, { "": "Beside" }, "right"), line("last", "last"),
    ], viewport);
    try {
      const { browser } = surface;
      await surface.putCaret("last");
      const all = await browser.evaluate<readonly { readonly x: number; readonly y: number; readonly hit: string; readonly control: boolean }[]>(POINTS);
      assert.ok(all.length > 500);
      // A tap takes longer: some of those beside the words, each far enough in time from the last to be no double tap. One near a control is the control's: so the browser takes it.
      const points = viewport.phone ? all.filter(({ hit, control }) => !hit.startsWith("txt") && !control).filter((_, n) => n % 9 === 0) : all;
      assert.ok(points.length > 10);
      const press = async (x: number, y: number) => {
        if (viewport.phone) await new Promise((done) => setTimeout(done, 400));
        if (viewport.phone) for (const [type, touchPoints] of [["touchStart", [{ x, y }]], ["touchEnd", []]] as const) await browser.call("Input.dispatchTouchEvent", { type, touchPoints });
        else for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
      };
      const cursorIn = () => browser.evaluate<boolean>(`(async () => { for (let times = 0; times < ${viewport.phone ? "50" : "1"}; times++) { if (document.activeElement.matches(".sheet .txt") && document.activeElement.contains(getSelection().focusNode)) return true; await new Promise((done) => setTimeout(done, 10)); } return false; })()`);
      const missed = new Map<string, number[]>();
      for (const { x, y, hit } of points) {
        await browser.evaluate("document.activeElement.blur(); getSelection().removeAllRanges()");
        await press(x, y);
        const inLine = await cursorIn();
        if (!inLine) missed.set(`${hit} at x ${String(x)}`, [...(missed.get(`${hit} at x ${String(x)}`) ?? []), y]);
      }
      assert.deepEqual([...missed.keys()], [], "every press puts the cursor in a line");
      const count = async () => (await drawn(surface)).join("").length;
      const strips = points.filter(({ hit }) => !hit.startsWith("txt"));
      const before = await count();
      const lost: string[] = [];
      for (const { x, y, hit } of strips.filter((_, n) => n % 9 === 0)) {
        await browser.evaluate("document.activeElement.blur()");
        await press(x, y);
        await cursorIn();
        await surface.type("x");
        if ((await count()) !== before + 1) lost.push(`${hit} at ${String(x)}, ${String(y)}`);
        // The lines stay where they are.
        else await surface.press("Backspace");
      }
      assert.deepEqual(lost, [], "every letter typed then is in a line");
      // The dot of a bullet is at the start of its words; what is marked stays marked, and a tick is a tick.
      if (!viewport.phone) {
        const dot = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => { const { left, right, top, bottom } = ${surface.part("bullet", ".dotb")}.getBoundingClientRect(); return { x: (left + right) / 2, y: (top + bottom) / 2 }; })()`);
        await press(dot.x, dot.y);
        assert.match(await surface.caret(), /^bullet: \|/);
        await surface.tick("todo");
        await surface.values({ todo: true });
      }
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("a line split while another types in it and joined again is whole, and the joined line is no removed block", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags and shoes")]);
  try {
    const bob = await surface.another("Bob");
    await bob.putCaret("one", 4);
    await surface.putCaret("one", 9);
    const { release } = await hold(surface);
    await surface.press("Enter");
    await surface.typeEach("Buy");
    await bob.typeEach(" two");
    await release();
    const parts = ["Pack two bags", "Buy and shoes"];
    await until("it is cut at its letter", async () => same(await saved(surface), parts));
    for (const one of [surface, bob]) await until("and shown", async () => same(await drawn(one), parts));
    const made = (await surface.lines())[1]?.ref ?? "";
    for (let times = 0; times < 4; times++) await surface.press("Backspace");
    await bob.typeEach(" big");
    const whole = ["Pack two big bags and shoes"];
    await until("it is whole again", async () => same(await saved(surface), whole));
    for (const one of [surface, bob]) await until("and shown", async () => same(await drawn(one), whole));
    const back = await surface.exo.act({ do: "putBack", ref: made });
    assert.match(back.ok ? "" : back.say, /joined to another/, "nothing to put back");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a paste of someone who may write no more is refused, saves nothing, and this device keeps all its words", { skip }, async () => {
  const surface = await openSurface([line("one", "first"), line("two", "")]);
  try {
    const bob = await surface.another("Bob");
    const kept = (words: string) => bob.browser.evaluate<boolean>(`Object.values(localStorage).some((kept) => kept.includes(${JSON.stringify(words)}) && kept.includes("offered"))`);
    await bob.putCaret("two");
    const { release } = await hold(bob);
    const many = Array.from({ length: 1000 }, (_, n) => `${String(n)} ${"word ".repeat(13)}end`);
    await bob.paste(many.join("\n"));
    await bob.typeEach("typed after");
    assert.equal((await drawn(bob)).length, 1001);
    await surface.role(bob, "viewer");
    await release();
    await until("it is taken back", async () => same(await drawn(bob), ["first", ""]));
    await until("the words are kept", async () => (await kept("999 word")) && (await kept("0 word")) && (await kept("typed after")));
    assert.deepEqual(await saved(surface), ["first", ""]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("20,000 letters pasted into a line that was typed in a lot are there once, for both", { skip }, async () => {
  const surface = await openSurface([line("one", "")]);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("one");
    await surface.typeEach("typed ".repeat(50));
    // Between letters each of its own, so that the text has many parts.
    for (let at = 280; at > 0; at -= 20) {
      await surface.putCaret("one", at);
      await surface.typeEach("x");
    }
    const [now = ""] = await drawn(surface);
    await surface.putCaret("one", 100);
    const long = "letters ".repeat(2500).trim();
    await surface.paste(`${long}\n`);
    await surface.typeEach("!");
    const all = `${now.slice(0, 100)}${long}!${now.slice(100)}`;
    await until("it is saved", async () => same(await saved(surface), [all]));
    await until("the other person has it", async () => same(await drawn(bob), [all]));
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

void it("shared-page#acceptance-too-large: notes pasted on a surface larger than a model reads at once are there once after reopening, beside all that was there", { skip }, async () => {
  const words = (letters: number) => "word ".repeat(letters / 5).trim();
  const surface = await openSurface([insert("trip", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Trip" }), line("notes", "")]);
  try {
    // 900,000 letters: more than 200,000 tokens.
    const days = Array.from({ length: 30 }, (_, day) => [`Day ${String(day)}`, ...Array.from({ length: 10 }, (_, n) => `${String(day)}.${String(n)} ${words(3000)}`)]);
    for (const [day, [title = "", ...notes]] of days.entries())
      assert.ok((await surface.exo.act(insert(`d${String(day)}`, { type: "text", text: true, value: { as: "heading", level: 2 } }, { "": title }), ...notes.map((note, n) => line(`d${String(day)}-${String(n)}`, note)))).ok);
    await surface.upToDate();
    // More than Pi Roam sends of a text at once, 256 * 1024 letters.
    const pasted = Array.from({ length: 600 }, (_, n) => `note ${String(n)} ${words(500)}`);
    await surface.putCaret("notes");
    await surface.paste(pasted.join("\n"));
    await surface.typeEach("!");
    const all = ["Trip", ...pasted.slice(0, -1), `${pasted.at(-1) ?? ""}!`, ...days.flat()];
    await until("all of it is saved, once", async () => same(await saved(surface), all));
    await surface.browser.reload();
    await until("and there after reopening", async () => same(await drawn(surface), all));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
