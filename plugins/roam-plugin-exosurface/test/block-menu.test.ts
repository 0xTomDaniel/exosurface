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
const BOX = `((box) => box && { hint: box.placeholder, words: box.value, focused: document.activeElement === box })(document.querySelector(".thread textarea"))`;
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
    assert.deepEqual(await bob.browser.evaluate(BOX), { hint: "New comment", words: "", focused: true });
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
    for (const one of [hers, his]) await one.shows(["Monday", "Monday", "Pack bags", "Book the train", "Lock the door", "Pack bags", "Lock the door"]);
    await hers.key("a-columns", "Enter");
    assert.deepEqual(await hers.items(), [KEEP, "Duplicate", "Move up", "Delete"]);
    await hers.byKeys(surface.press, "Duplicate");
    for (const one of [hers, his]) await one.shows(["Monday", "Monday", "Pack bags", "Book the train", "Lock the door", "Pack bags", "Lock the door", "Pack bags", "Lock the door"]);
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
