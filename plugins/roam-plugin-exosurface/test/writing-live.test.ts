// New lines on a surface in Pi Roam, in real browsers: shared-page#acceptance-insert and #acceptance-new-page-here on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
type Surface = Awaited<ReturnType<typeof openSurface>>;
const drawn = async (one: Pick<Surface, "lines">) => (await one.lines()).map(({ words }) => words);
const saved = async (surface: Surface) => (await surface.exo.read()).blocks.map(({ words }) => words[""]);
const until = async (what: string, holds: () => Promise<boolean>) => {
  const end = Date.now() + 15_000;
  while (!(await holds())) {
    assert.ok(Date.now() < end, what);
    await new Promise((done) => setTimeout(done, 20));
  }
};
/** Keeps back all that the page sends, until `release`. */
const hold = async ({ browser }: Surface) => {
  await browser.evaluate(`(() => { const { send } = WebSocket.prototype; const kept = []; WebSocket.prototype.send = function (data) { kept.push([this, data]); }; window.release = () => { WebSocket.prototype.send = send; for (const [socket, data] of kept) send.call(socket, data); }; })()`);
  return { release: () => browser.evaluate("window.release()") };
};
const same = (one: readonly unknown[], other: readonly unknown[]) => JSON.stringify(one) === JSON.stringify(other);

void it("two people start on a blank surface at once; both keep their words", { skip }, async () => {
  const surface = await openSurface([]);
  try {
    const bob = await surface.another("Bob");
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

void it("a letter stays before the cursor when the page redraws in the moment it is typed", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack  and shoes")]);
  try {
    await surface.putCaret("one", 5);
    // The end of a composition redraws its line: here once the browser has put the letter in, before the line hears of it.
    await surface.browser.evaluate(`document.addEventListener("input", ({ target }) => { target.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true })); }, { capture: true })`);
    await surface.typeEach("bags");
    assert.equal(await surface.caret(), "one: Pack bags| and shoes");
    await until("it is saved", async () => same(await saved(surface), ["Pack bags and shoes"]));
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
    const revision = await browser.evaluate<string>(`window.deaf = true, document.querySelector(".sheet").dataset.revision`);
    const bob = await surface.another("Bob");
    const goThere = `document.querySelector('.b[data-id="last"]').scrollIntoView()`;
    await bob.browser.evaluate(goThere);
    await bob.putCaret("last", 0);
    await bob.type("not ");
    await until("his words are saved", async () => (await saved(surface)).at(-1) === "not old words");
    await until("the page did not hear of it", () => browser.evaluate<boolean>("window.missed > 0"));
    await browser.evaluate(goThere);
    await surface.says("last", "not old words");
    assert.equal(await browser.evaluate(`document.querySelector(".sheet").dataset.revision`), revision, "nothing else drew it");
  } finally {
    await surface.close();
  }
});
