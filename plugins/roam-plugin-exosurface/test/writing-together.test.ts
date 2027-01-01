// Writing while the page changes under it, by others or by itself, in real browsers: shared-page#acceptance-insert on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { insert, plain } from "./every-kind.ts";
import { oneServer } from "./one-server.ts";
import { drawn, hold, line, offeredBy, same, saved, seen, skip, type Surface, until } from "./writing-live.ts";

const openSurface = await oneServer();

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

const column = (ref: string, words: string) => insert(ref, { type: "group", text: true, value: { as: "stack" } }, { "": words }, "set");
const TITLED = [
  line("a", "Pack"), insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), column("left", "Morning"), insert("p", plain, { "": "Water the plants" }, "left"), column("right", "Evening"), insert("r", plain, { "": "Take the lamp" }, "right"),
];
for (const held of [false, true]) void it(`one empties a column's title while another types in it, ${held ? "both at once" : "with the cursor in it"}: what the other typed stands as the title on both pages`, { skip }, async () => {
  const surface = await openSurface(TITLED);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret("left");
    const late = held ? await hold(surface) : undefined;
    if (held) await surface.typeEach(" at home");
    await bob.putCaret("left");
    for (let left = "Morning".length; left > 0; left--) await bob.press("Backspace");
    await until("it is empty", async () => (await surface.exo.read()).blocks.find(({ ref }) => ref === "left")?.words[""] === "");
    if (late) await late.release();
    else {
      await surface.says("left", "");
      assert.equal(await surface.caret(), "left: |", "her line stays while the cursor is in it");
      await surface.typeEach("Early");
    }
    const title = held ? " at home" : "Early";
    await until("it is the title", async () => (await surface.exo.read()).blocks.find(({ ref }) => ref === "left")?.words[""] === title);
    for (const one of [surface, bob]) await until("both see it", async () => same(await seen(one), ["Pack", title, "Water the plants", "Evening", "Take the lamp"]));
    assert.equal(await surface.caret(), `left: ${title}|`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

for (const [what, ref, words, rest] of [["a column", "left", "Morning", ["Pack", "Take the lamp"]], ["a line", "a", "Pack", ["Morning", "Water the plants", "Evening", "Take the lamp"]]] as const) void it(`one removes ${what} while another types in ${what === "a column" ? "its title" : "it"}: it is gone on both pages, and the other is offered the words that were not saved`, { skip }, async () => {
  const surface = await openSurface(ref === "left" ? TITLED.map((one) => (one.block.ref === "right" ? { ...one, words: { "": "" } } : one)) : TITLED);
  try {
    const bob = await surface.another("Bob");
    await surface.putCaret(ref);
    const { release } = await hold(surface);
    await surface.typeEach("Early");
    await bob.browser.evaluate(`[...document.querySelectorAll("button")].find((one) => one.ariaLabel === ${JSON.stringify(`Remove: ${words}`)}).click()`);
    /** All a person reads there. A titled column has its button beside an untitled one, whose lines then go out to the page. */
    const reads = ({ browser }: Pick<Surface, "browser">) => browser.evaluate<readonly string[]>(`document.querySelector(".sheet").innerText.split(/\\n+/).map((one) => one.trim()).filter((one) => one !== "").slice(-${String(rest.length)})`);
    const isGone = async (one: Pick<Surface, "browser">) => same(await reads(one), rest) && !(await one.browser.evaluate<string>(`document.querySelector(".sheet").innerText`)).split("\n").includes(words);
    await until("he sees it gone", async () => isGone(bob));
    await release();
    await until("she sees it gone", async () => isGone(surface));
    await until("her words are offered", async () => (await offeredBy(surface)).join("") === "Early");
    assert.equal((await surface.exo.read()).blocks.some((block) => block.ref === ref), false);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
