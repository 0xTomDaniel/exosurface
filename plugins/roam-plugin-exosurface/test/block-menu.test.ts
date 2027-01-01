// The menu of a block's handle on a surface in Pi Roam, in real browsers.
import assert from "node:assert/strict";
import { it } from "node:test";
import { holdBack, letGo, NARROW } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { everyKind, insert, plain } from "./every-kind.ts";
import { KEEP, keepingOn } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const BOX = `((box) => box && { pill: document.querySelector(".asking .pill")?.textContent, words: box.value, focused: document.activeElement === box })(document.querySelector(".asking .box:not([hidden]) textarea"))`;
const COUNT = (ref: string) => `document.querySelector('.b[data-id="${ref}"] .marks .bub')?.firstChild.textContent`;
const LINES = [line("one", "Pack bags"), line("two", "Book the train"), line("three", "Lock the door")];

void it("a person deletes a line by the handle's menu, with the mouse and with keys; both see it", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    await bob.putCaret("three", 4);
    await hers.key("two", "Enter");
    await surface.press("Escape");
    assert.deepEqual(await hers.items(), [], "Escape closes it");
    assert.equal(await surface.browser.evaluate(`document.activeElement === ${hers.handle("two")}`), true, "and the handle has the focus again");
    await hers.press("two");
    await hers.choose("Delete");
    for (const one of [hers, his]) await one.shows(["Pack bags", "Lock the door"]);
    assert.equal(await bob.caret(), "three: Lock| the door", "whoever types keeps the cursor");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["one", "three"]); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a kept line stays when its removal is refused, the menu then offers none, and a reader has no handles", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    // Kept while her menu is open: it still has Delete.
    await hers.press("one");
    assert.ok((await hers.items()).includes("Delete"));
    assert.ok((await surface.exo.act({ do: "keep", ref: "one", keep: "words" })).ok);
    await hers.choose("Delete");
    await surface.shows("Nothing was changed.");
    await hers.shows(["Pack bags", "Book the train", "Lock the door"]);
    await surface.upToDate();
    await surface.browser.evaluate(`${hers.handle("one")}.click()`);
    assert.ok(!(await hers.items()).includes("Delete"));

    await his.there("two", true);
    await surface.role(bob, "viewer");
    await his.there("two", false);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Move up, Move down and their keys move a line for both; the keys leave the cursor where it is", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    await hers.press("one");
    assert.deepEqual((await hers.items()).filter((name) => name.startsWith("Move")), ["Move down"]);
    await hers.choose("Move down");
    for (const one of [hers, his]) await one.shows(["Book the train", "Pack bags", "Lock the door"]);
    await surface.putCaret("one", 4);
    await hers.arrow("ArrowDown");
    await surface.typeEach("ed");
    for (const one of [hers, his]) await one.shows(["Book the train", "Lock the door", "Packed bags"]);
    await hers.arrow("ArrowUp");
    await hers.arrow("ArrowUp");
    for (const one of [hers, his]) await one.shows(["Packed bags", "Book the train", "Lock the door"]);
    assert.equal(await surface.caret(), "one: Packed| bags");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-keep-person: a kept line turned from the menu by keys stays kept at its place with its words and comments, for both", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    const kept = async () => { for (const one of [surface, bob]) await keepingOn(one.browser).says("two", "kept"); };
    await hers.press("two");
    await hers.choose(KEEP);
    await kept();
    await hers.key("two", "Enter");
    await hers.byKeys(surface.press, "Comment");
    await surface.browser.wait(`${BOX}?.focused`);
    await surface.type("Which train?");
    await surface.press("Enter");
    await bob.browser.wait(`${COUNT("two")} === "1"`);
    await bob.putCaret("three", 4);

    await hers.key("two", "Enter");
    await hers.byKeys(surface.press, "Turn into…");
    assert.deepEqual(await hers.items(), ["Big heading", "Heading", "Bullet", "To-do", "Time and plan", "Number or amount", "Callout"]);
    await surface.press("Escape");
    assert.deepEqual(await hers.items(), []);
    await hers.key("two", "Enter");
    // Before the document has answered.
    await holdBack(surface.browser);
    await hers.byKeys(surface.press, "Turn into…", "To-do");
    await surface.values({ two: false });
    await keepingOn(surface.browser).says("two", "kept");
    assert.equal(await surface.caret(), "two: Book the train|");
    await letGo(surface.browser);
    await bob.values({ two: false });
    await kept();
    for (const one of [hers, his]) await one.shows(["Pack bags", "Book the train", "Lock the door"]);
    for (const { browser } of [surface, bob]) await browser.wait(`${COUNT("two")} === "1"`);
    assert.equal(await bob.caret(), "three: Lock| the door", "whoever types keeps the cursor");
    await surface.saved((blocks) => {
      assert.deepEqual([...blocks.keys()], ["one", "two", "three"]);
      assert.deepEqual([blocks.get("two")?.type, blocks.get("two")?.keep?.what], ["input", "words"]);
    });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Comment in the menu begins a new comment, with the mouse and with a finger, also on a line that has one", { skip }, async () => {
  const surface = await openSurface(LINES);
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    await handleOn(surface.browser).press("one");
    await handleOn(surface.browser).choose("Comment");
    await surface.browser.wait(`${BOX}?.focused`);
    await surface.type("Which bags?");
    await surface.press("Enter");
    await bob.browser.wait(`${COUNT("one")} === "1"`);
    await handleOn(bob.browser).tap("one", "Comment");
    await bob.browser.wait(`${BOX}?.focused`);
    assert.deepEqual(await bob.browser.evaluate(BOX), { pill: "Comment on “Pack bags”", words: "", focused: true });
    await bob.type("And who packs?");
    await bob.press("Enter");
    await surface.browser.wait(`${COUNT("one")} === "2"`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a duplicate stands right below its block with the same words and values, not kept; a heading's is its line alone, and columns come with what they hold", { skip }, async () => {
  const surface = await openSurface([insert("day", heading, { "": "Monday" }), ...LINES, ...everyKind("a").slice(2, 7)]);
  try {
    const bob = await surface.another("Bob");
    await bob.browser.size(NARROW);
    const [hers, his] = [handleOn(surface.browser), handleOn(bob.browser)];
    await hers.press("day");
    await hers.choose(KEEP);
    await keepingOn(bob.browser).says("day", "kept");
    await his.tap("day", "Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Monday", "Pack bags", "Book the train", "Lock the door", "Before", "Pack bags", "Lock the door"]);
    await hers.key("a-columns", "Enter");
    assert.deepEqual(await hers.items(), ["Ask Exo", KEEP, "Duplicate", "Move up", "Delete"]);
    await hers.byKeys(surface.press, "Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Monday", "Pack bags", "Book the train", "Lock the door", "Before", "Pack bags", "Lock the door", "Before", "Pack bags", "Lock the door"]);
    await surface.saved((blocks) => {
      const [day, copy] = [...blocks.values()];
      assert.deepEqual([day?.keep?.what, copy?.keep, copy?.value, blocks.size], ["words", null, day?.value, 15]);
    });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("only a line that loses nothing can be turned; one that is refused shows why and stays as it was", { skip }, async () => {
  const surface = await openSurface(everyKind("a"));
  try {
    const hers = handleOn(surface.browser);
    const turns = async (ref: string) => {
      await surface.browser.evaluate(`${hers.handle(ref)}.click()`);
      const items = await hers.items();
      await surface.press("Escape");
      return items.includes("Turn into…");
    };
    for (const ref of ["a-heading", "a-line", "a-bullet", "a-seats"]) assert.ok(await turns(ref), ref);
    for (const ref of ["a-columns", "a-tabs", "a-divider", "a-table", "a-note", "a-meal", "a-book", "a-diagram"]) assert.ok(!(await turns(ref)), ref);
    // It gets a line of its own while her list is open.
    await hers.press("a-bullet");
    await hers.choose("Turn into…");
    assert.ok((await surface.exo.act(insert("a-under", plain, { "": "Twice" }, "a-bullet"))).ok);
    await hers.choose("To-do");
    await surface.shows("Nothing was changed.");
    await surface.upToDate();
    assert.equal(await surface.browser.evaluate(`${surface.part("a-bullet", ".ck")}.hidden`), true);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

/** A phone held sideways. */
const LOW = { width: 844, height: 390, phone: true };
const LONG = Array.from({ length: 40 }, (_, n) => line(`l${String(n)}`, n % 10 === 5 ? "" : `Line ${String(n)}`));
/** What the keyboard is at in an open list, as a screen reader is told. */
const AT = { menu: `document.querySelector("[role=menuitem]:focus")`, slash: `document.querySelector("[role=listbox] [role=option][aria-selected=true]")` };
/** Its name, and whether all of it is in sight with nothing over it. */
const SEEN_AT = (list: keyof typeof AT) => `((one) => {
  if (!one) return null;
  const { left, top, bottom, width } = one.getBoundingClientRect();
  return [one.textContent, top >= 0 && bottom <= visualViewport.height && document.elementFromPoint(left + width / 2, (top + bottom) / 2) === one];
})(${AT[list]})`;

for (const [where, y] of [["near the top", 120], ["in the middle", 200], ["at the bottom", 350]] as const) {
  void it(`shared-page#acceptance-item: on a phone held sideways every item of a line's menu and of the "/" list comes into view and is pressed, by keys and by finger, for a line ${where}`, { skip }, async () => {
    const surface = await openSurface(LONG);
    try {
      const { browser } = surface;
      const hers = handleOn(browser);
      await browser.size(LOW);
      await hers.there("l15", true);
      /** Scrolls the surface until this stands at `y`. */
      const bring = async (one: string) => {
        await browser.evaluate(`(() => { let on = ${one}.parentElement; while (on.parentElement && !(on.scrollHeight > on.clientHeight && /auto|scroll/.test(getComputedStyle(on).overflowY))) on = on.parentElement; on.scrollBy({ top: ${one}.getBoundingClientRect().top - ${String(y)}, behavior: "instant" }); })()`);
        assert.ok(Math.abs(await browser.evaluate<number>(`${one}.getBoundingClientRect().top`) - y) < 2, "the line is there");
      };
      /** Goes down the open list with the arrow from its first item to its last. */
      const down = async (list: keyof typeof AT, names: readonly string[]) => {
        assert.ok(names.length > 5);
        const seen: unknown[] = [];
        for (const name of names) {
          if (name !== names[0]) await surface.press("ArrowDown");
          seen.push(await browser.evaluate(SEEN_AT(list)));
        }
        assert.deepEqual(seen, names.map((name) => [name, true]), list);
      };
      /** Draws the list up with a finger, again and again, to its end. */
      const swipe = async (list: string) => {
        const one = `document.querySelector("${list}")`, isAtEnd = `${one}.scrollTop + ${one}.clientHeight >= ${one}.scrollHeight - 1`;
        await browser.evaluate(`(() => { const list = ${one}; list.addEventListener("scroll", () => { window.listMoves = true; }); list.addEventListener("scrollend", () => { window.listMoves = false; }); window.listMoves = false; })()`);
        for (let draws = 0; draws < 12 && !(await browser.evaluate(isAtEnd)); draws++) {
          const { x, y: from } = await hers.middle(one);
          await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: from + 30 }] });
          for (let by = 20; by >= -40; by -= 10) await browser.call("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: from + by }] });
          await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        }
        // A touch while the list still runs on only stops it: the browser makes no click of that.
        await browser.wait(`${isAtEnd} && !window.listMoves`);
      };

      await bring(hers.handle("l16"));
      await hers.key("l16", "Enter");
      const items = await hers.items();
      assert.equal(items.at(-1), "Delete");
      await down("menu", items);
      await surface.press("Enter");
      await browser.wait(`!${surface.part("l16", ".txt")}`);
      await bring(hers.handle("l17"));
      await hers.tap("l17");
      await swipe(".menu");
      await hers.touch(`document.querySelector(".menu [role=menuitem]:last-child")`);
      await browser.wait(`!${surface.part("l17", ".txt")}`);

      /** Opens the "/" list in an empty line. */
      const slash = async (ref: string) => {
        await surface.putCaret(ref);
        await surface.type("/");
        await browser.wait(`document.querySelector(".slash")`);
        await bring(surface.part(ref, ".txt"));
      };
      const isDivider = (ref: string) => `!document.querySelector(".slash") && document.querySelector('.b[data-id="${ref}"]')?.dataset.type === "divider"`;
      await slash("l15");
      const options = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".slash [role=option]")].map((one) => one.textContent)`);
      assert.equal(options.at(-1), "Divider");
      await down("slash", options);
      await surface.press("Enter");
      await browser.wait(isDivider("l15"));
      await slash("l25");
      await swipe(".slash");
      await hers.touch(`document.querySelector(".slash [role=option]:last-child")`);
      await browser.wait(isDivider("l25"));

      // The keyboard of a phone takes the lower part of what is in sight, not of the page.
      await bring(hers.handle("l14"));
      await browser.evaluate(`Object.defineProperty(visualViewport, "height", { value: ${String(Math.max(200, y + 30))}, configurable: true })`);
      await hers.key("l14", "Enter");
      await down("menu", await hers.items());
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
}

void it("shared-page#acceptance-item: on a phone held sideways the item that the keys are at stays in sight as the surface scrolls under the open list and leaves it less room", { skip }, async () => {
  const surface = await openSurface(LONG);
  try {
    const { browser } = surface;
    const hers = handleOn(browser);
    await browser.size(LOW);
    await hers.there("l15", true);
    /** Scrolls the surface until this stands at `y`, and waits until the page was told. */
    const bring = (one: string, y: number) => browser.evaluate(`new Promise((done) => { let on = ${one}.parentElement; while (on.parentElement && !(on.scrollHeight > on.clientHeight && /auto|scroll/.test(getComputedStyle(on).overflowY))) on = on.parentElement; on.scrollBy({ top: ${one}.getBoundingClientRect().top - ${String(y)}, behavior: "instant" }); requestAnimationFrame(() => requestAnimationFrame(() => done(true))); })`);
    const lower = async (list: keyof typeof AT, one: string, last: string) => {
      await bring(one, 100);
      await surface.press("ArrowUp"); // From the first to the last.
      assert.deepEqual(await browser.evaluate(SEEN_AT(list)), [last, true]);
      await bring(one, 150);
      assert.deepEqual(await browser.evaluate(SEEN_AT(list)), [last, true], `${list}, with less room`);
    };
    await bring(hers.handle("l16"), 100);
    await hers.key("l16", "Enter");
    await hers.items();
    await lower("menu", hers.handle("l16"), "Delete");
    await surface.press("Escape");
    await surface.putCaret("l15");
    await surface.type("/");
    await browser.wait(`document.querySelector(".slash")`);
    await lower("slash", surface.part("l15", ".txt"), "Divider");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a line made a divider is duplicated as one before the document has answered", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags"), line("rule", "")]);
  try {
    const hers = handleOn(surface.browser);
    await surface.putCaret("rule");
    await holdBack(surface.browser);
    await surface.typeEach("---");
    await surface.browser.wait(`document.querySelector('.b[data-id="rule"]').dataset.type === "divider"`);
    await hers.press("rule");
    await hers.choose("Duplicate");
    await letGo(surface.browser);
    await surface.saved((blocks) => {
      const [, ...below] = [...blocks.values()];
      assert.deepEqual(below.map(({ value, slots }) => [value, slots]), [[{ as: "divider" }, []], [{ as: "divider" }, []], [{ as: "plain" }, [""]]]);
    });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
