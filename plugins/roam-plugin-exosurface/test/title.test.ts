// The surface's name as the title above its lines, and a rename there (#510): the rules of editor/surface-editor.ts, in a real browser.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, newSurface } from "./support.ts";
import { openTitled } from "./title-page.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void describe("the title of a surface", { skip }, () => {
  let opened: Awaited<ReturnType<typeof openTitled>>;
  const names = async () => (await opened.title.calls()).map(({ name }) => name);
  /** What went wrong before this test. */
  let known = 0;
  const errors = () => opened.surface.errors().slice(known);
  before(async () => { opened = await openTitled([insert("one", plain, { "": "Pack bags" }), insert("two", plain, { "": "Leave" })], WIDE); }, { timeout: 60_000 });
  after(async () => { await opened.close(); });
  beforeEach(async () => {
    const { surface, title } = opened;
    await title.leave();
    await title.hold({ name: "Trip", may: true, session: surface.session });
    await title.shows("Trip");
    await title.forget();
    known = surface.errors().length;
  }, { timeout: 10_000 });

  void it("shows the name above the lines, and a new one as it comes; without the right to rename it is no field", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    assert.equal(await title.isField(), true);
    await title.hold({ may: false, name: "Trip to Rome" });
    await title.shows("Trip to Rome");
    assert.equal(await title.isField(), false);
    assert.equal(await surface.browser.evaluate(`document.querySelectorAll(".exo-editor > h1 button, .sheet h1").length`), 0, "no handle, no comment button, no block");
    assert.deepEqual((await surface.exo.read()).blocks.map(({ ref }) => ref), ["one", "two"]);
    assert.deepEqual(errors(), []);
  });

  void it("sends a rename once, at Enter and at leaving, and none for unchanged or blank words", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    await title.enter();
    await surface.typeEach("s");
    assert.deepEqual(await names(), [], "not per letter");
    await surface.press("Enter");
    assert.equal(await title.isIn(), false);
    assert.deepEqual(await names(), ["Trips"]);
    assert.equal(await title.words(), "Trips", "their words stand while the host decides");
    await title.answer(0, { ok: true });
    await title.hold({ name: "Trips!" });
    await title.shows("Trips!");
    await title.enter(0);
    await surface.type(" Our\nnew ");
    await title.leave();
    assert.deepEqual(await names(), ["Trips", "Our new Trips!"], "one line, without spaces around it");
    await title.answer(1, { ok: true });
    await title.hold({ name: "Our new Trips!" });

    await title.enter();
    await title.leave();
    await title.enter();
    await surface.type("x");
    await surface.press("Backspace");
    await surface.press("Enter");
    for (const blank of ["", "  "]) {
      await title.enter();
      await title.clear();
      await surface.type(blank);
      await title.leave();
      assert.equal(await title.words(), "Our new Trips!", "the old name comes back");
    }
    assert.equal((await names()).length, 2);
    assert.deepEqual(errors(), []);
  });

  void it("leaves the words of a person who types when a new name comes; one who typed nothing sees it on leaving", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    await title.enter();
    await surface.typeEach(" to Ro");
    await title.hold({ name: "Named by Exo" });
    await surface.typeEach("me");
    assert.equal(await title.words(), "Trip to Rome");
    await title.leave();
    assert.deepEqual(await names(), ["Trip to Rome"]);
    await title.answer(0, { ok: true });
    await title.hold({ name: "Trip to Rome" });
    await title.enter();
    await title.hold({ name: "From elsewhere" });
    await title.leave();
    await title.shows("From elsewhere");
    assert.equal((await names()).length, 1);
    assert.deepEqual(errors(), []);
  });

  void it("brings the name back and says why when a rename is refused, and when it throws", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    const said = () => surface.browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".foot [role=alert]")].map((one) => one.textContent)`);
    await title.enter();
    await surface.typeEach("s");
    await surface.press("Enter");
    await title.answer(0, { ok: false, say: "You may not rename this surface." });
    await title.shows("Trip");
    await surface.shows("You may not rename this surface.");
    await title.enter();
    await surface.typeEach(" two");
    await title.leave();
    await title.answer(1, "it throws");
    await title.shows("Trip");
    await surface.shows("Trip two");
    assert.deepEqual(await said(), ["The name “Trip two” could not be saved. Write it again."]);
    assert.equal(errors().length, 1);
    assert.match(JSON.stringify(errors()), /renaming the surface: Error: no connection/);
  });

  void it("sends a rename once for the surface it was typed on when the person goes to another, or closes the page", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    const other = await newSurface(surface.page.server, surface.page.as);
    await title.enter();
    await surface.typeEach("s");
    await title.hold({ session: other, name: "Other" });
    await title.shows("Other");
    assert.deepEqual(await title.calls(), [{ session: surface.session, name: "Trips" }]);
    await title.answer(0, { ok: false, say: "Not for this surface." });
    await title.enter();
    await surface.typeEach("s");
    assert.ok(!(await surface.words()).includes("Not for this surface."));
    await surface.browser.evaluate(`dispatchEvent(new PageTransitionEvent("pagehide"))`);
    await title.leave();
    assert.deepEqual((await title.calls()).slice(1), [{ session: other, name: "Others" }]);
  });

  void it("stands in full at the top of a phone when the page opens and when a longer name comes", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    const { browser } = surface;
    await browser.size(NARROW);
    try {
      await browser.reload();
      await browser.wait(surface.part("two", ".txt"));
      for (const name of ["Three weeks in the mountains", "Three weeks in the mountains with Bob and all of his dogs"]) {
        await title.hold({ name });
        await title.shows(name);
        // Two pictures later: the browser moves a page only while it draws.
        await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))");
        assert.deepEqual(await title.inFull(), { isInFull: true, scrolled: 0 }, name);
      }
    } finally {
      await browser.size(WIDE);
    }
  });

  for (const size of [{ ...WIDE, height: 1300 }, NARROW])
    void it(`the line a person types in never stands under Exo's circle, at ${String(size.width)} by ${String(size.height)}`, { timeout: 20_000 }, async () => {
      const { surface } = opened;
      const { browser } = surface;
      const session = await newSurface(surface.page.server, surface.page.as);
      const exo = await clientOf(surface.page.server, exoOf(session), session);
      try {
        await browser.size(size);
        assert.ok((await exo.act(...Array.from({ length: 80 }, (_, n) => insert(`n${String(n)}`, plain, { "": `Line ${String(n)}` })))).ok);
        await opened.title.hold({ session, name: "Long" });
        await opened.title.shows("Long");
        await surface.says("n79", "Line 79");
        const CIRCLE = `document.querySelector(".exo-circle span").getBoundingClientRect()`;
        /** Its ring is 5 pixels wide. The page scrolls the line higher, 12 pixels above the whole foot, and a little after the line is drawn: only there has that scrolling ended. */
        const clear = (what: string) => browser.wait(`/* ${what} */ document.activeElement.matches(".sheet .txt") && (({ bottom }) => bottom <= ${CIRCLE}.top - 5 && bottom <= document.querySelector(".foot").getBoundingClientRect().top - 11)(document.activeElement.getBoundingClientRect())`);
        /** Scrolls until line `ref` stands at the circle's middle, and gives a place in it. */
        const under = (ref: string) => browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => {
          let scroller = document.querySelector(".sheet");
          while (!["auto", "scroll"].includes(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
          window.scroller = scroller;
          const line = ${surface.part(ref, ".txt")}, circle = ${CIRCLE};
          scroller.scrollBy(0, line.getBoundingClientRect().top - circle.top - 10);
          const { left, top, height } = line.getBoundingClientRect();
          return { x: left + 20, y: top + height / 2 };
        })()`);
        const tap = async (ref: string) => {
          const at = await under(ref);
          for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
          await browser.wait(`document.activeElement === ${surface.part(ref, ".txt")}`);
        };
        await tap("n40");
        await clear("a tap on a line under it");
        for (let rows = 0; rows < 8; rows++) {
          await surface.type(" and more words that make the line go on to the next row");
          await clear("the line grows");
        }
        for (let lines = 0; lines < 4; lines++) {
          await surface.press("Enter");
          await clear("a new line");
          await surface.typeEach("x");
          await clear("a letter in it");
        }
        // What Exo adds above moves it no more than before.
        const line = "Math.round(document.activeElement.getBoundingClientRect().top)";
        const before = await browser.evaluate<number>(line);
        assert.ok((await exo.act(insert("above", plain, { "": "From Exo" }, null, "n0"))).ok);
        await surface.says("above", "From Exo");
        assert.equal(await browser.evaluate<number>(line), before);
        // The keyboard of a phone takes a part of the window.
        await browser.size({ ...size, height: 500 });
        await clear("a smaller window");
        await browser.size(size);
        // Nobody types: a line under it stays there, also when Exo writes further down.
        await browser.evaluate("document.activeElement.blur()");
        await under("n20");
        const scrolled = await browser.evaluate<number>("window.scroller.scrollTop");
        assert.ok((await exo.act(insert("last", plain, { "": "The last" }))).ok);
        await surface.says("last", "The last");
        assert.equal(await browser.evaluate<number>("window.scroller.scrollTop"), scrolled);
        await browser.evaluate("window.scroller.scrollTo(0, window.scroller.scrollHeight)");
        assert.equal(await browser.evaluate(`${surface.part("last", ".txt")}.getBoundingClientRect().bottom <= ${CIRCLE}.top - 5`), true, "the last line can be scrolled clear");
        assert.deepEqual(errors(), []);
      } finally {
        await browser.size(WIDE);
      }
    });

  void it("Enter and arrow down go to the first line, arrow up in its first row back, and no letter is lost", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    await surface.browser.wait(`${surface.part("one", ".txt")}?.contentEditable === "plaintext-only"`);
    await title.enter();
    await surface.typeEach("s");
    await surface.press("Enter");
    await surface.typeEach("1 ");
    assert.equal(await surface.caret(), "one: 1 |Pack bags");
    await surface.press("ArrowUp");
    assert.equal(await title.isIn(), true);
    assert.equal(await surface.caret(), "nowhere: Tr|ips", "at the same letter");
    await surface.typeEach("!");
    await surface.press("ArrowDown");
    assert.equal(await surface.caret(), "one: 1 P|ack bags");
    await surface.typeEach("?");
    assert.deepEqual(await names(), ["Trips", "Tr!ips"]);
    await surface.saved((blocks) => { assert.equal(blocks.get("one")?.words[""], "1 P?ack bags"); });

    // A long name on a phone: the rows of it first.
    await surface.browser.size(NARROW);
    await title.answer(0, { ok: true });
    await title.answer(1, { ok: true });
    const long = "Everything we need for three weeks in the mountains";
    await title.hold({ name: long });
    await title.shows(long);
    await title.enter(3);
    await surface.press("ArrowDown");
    assert.equal(await title.isIn(), true);
    for (let presses = 0; presses < 6 && (await title.isIn()); presses++) await surface.press("ArrowDown");
    assert.match(await surface.caret(), /^one: /);
    await surface.press("ArrowUp");
    assert.equal(await title.isIn(), true);
    await surface.browser.size(WIDE);
    assert.deepEqual(errors(), []);
  });

  /** Another surface with nothing on it, opened from `from`: a row of a sidebar, or a field the person types in. The focus stays there. */
  const openBlank = async (from?: "button" | "input") => {
    const { surface, title } = opened;
    const session = await newSurface(surface.page.server, surface.page.as);
    if (from) await surface.browser.evaluate(`(() => { const one = document.createElement("${from}"); one.id = "from"; document.body.append(one); one.focus(); })()`);
    await title.hold({ session, name: "Blank" });
    await title.shows("Blank");
    await surface.browser.wait(BLANK);
    return clientOf(surface.page.server, exoOf(session), session);
  };
  /** Its one empty line can be typed in. */
  const BLANK = `document.querySelectorAll(".sheet .b").length === 1 && document.querySelector(".sheet .b .txt[contenteditable=plaintext-only]")?.textContent === ""`;
  const inBlank = () => opened.surface.browser.evaluate<boolean>(`document.activeElement.matches(".sheet .txt")`);
  const top = (ref: string) => opened.surface.browser.evaluate<number>(`${opened.surface.part(ref, ".txt")}.getBoundingClientRect().top`);
  const first = [insert("e1", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "The plan" }), insert("e2", plain, { "": "Pack bags" }), insert("e3", plain, { "": "Leave at nine" })];

  void it("Exo's first lines stand in view while a person has the cursor on a blank surface, and what they type then stays", { timeout: 20_000 }, async () => {
    const { surface, title } = opened;
    const exo = await openBlank();
    await surface.browser.wait(`document.activeElement.matches(".sheet .txt")`);
    assert.ok((await exo.act(...first)).ok);
    await surface.says("e3", "Leave at nine");
    assert.deepEqual(await title.inFull(), { isInFull: true, scrolled: 0 });
    // More of them, one act after the other, as Exo writes.
    assert.ok((await exo.act(insert("e4", plain, { "": "Lunch" }))).ok);
    await surface.says("e4", "Lunch");
    assert.deepEqual(await title.inFull(), { isInFull: true, scrolled: 0 });
    assert.equal(await inBlank(), true, "the cursor is still there");
    await surface.typeEach("Mine");
    const mine = (await surface.caret()).split(":")[0] ?? "";
    assert.equal(await surface.caret(), `${mine}: Mine|`);
    const before = await top(mine);
    assert.ok((await exo.act(insert("e0", plain, { "": "Before all" }, null, "e1"), insert("e5", plain, { "": "Dinner" }, null, "e4"))).ok);
    await surface.says("e5", "Dinner");
    assert.ok(Math.abs((await top(mine)) - before) <= 1, "from the first letter on the line stays where it is");
    await surface.typeEach("!");
    assert.equal(await surface.caret(), `${mine}: Mine!|`);
    for (const end = Date.now() + 5_000; (await exo.read()).blocks.find(({ ref }) => ref === mine)?.words[""] !== "Mine!"; ) assert.ok(Date.now() < end, "it is saved");
    assert.deepEqual(errors(), []);
  });

  void it("Exo's circle stands at its place above the bottom, on an empty and on a long surface", { timeout: 20_000 }, async () => {
    const { surface } = opened;
    const exo = await openBlank();
    const above = () => surface.browser.evaluate<number>(`innerHeight - document.querySelector(".exo-circle span").getBoundingClientRect().bottom`);
    const sizes = [{ ...WIDE, height: 1300 }, NARROW, { ...WIDE, height: 1700 }];
    try {
      const all: number[] = [];
      for (const size of sizes) {
        await surface.browser.size(size);
        all.push(Math.round(await above()));
      }
      assert.ok((await exo.act(...Array.from({ length: 80 }, (_, n) => insert(`n${String(n)}`, plain, { "": `Line ${String(n)}` })))).ok);
      await surface.says("n79", "Line 79");
      for (const size of sizes) {
        await surface.browser.size(size);
        all.push(Math.round(await above()));
      }
      assert.deepEqual(all, [36, 36, 36, 36, 36, 36]);
    } finally {
      await surface.browser.size(WIDE);
    }
  });

  void it("an empty surface opened by a row in a sidebar takes the first letter; a person who types in a field stays there", { timeout: 20_000 }, async () => {
    const { surface } = opened;
    const { browser } = surface;
    const gone = () => browser.evaluate(`document.querySelector("#from").remove()`);
    await openBlank("input");
    await surface.typeEach("search");
    assert.equal(await browser.evaluate(`document.querySelector("#from").value`), "search");
    assert.equal(await inBlank(), false);
    await gone();
    await openBlank("button");
    try {
      await surface.typeEach("Hi");
      assert.match(await surface.caret(), /^(?!nowhere).*: Hi\|$/);
    } finally {
      await gone();
    }
  });
});
