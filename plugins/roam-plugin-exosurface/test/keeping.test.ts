// Keep on a surface in Pi Roam, in real browsers: shared-page#acceptance-keep, -keep-value, -keep-heading, -keep-person,
// -keep-no-delete and -keep-exo on our own page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, type openSurface as Open } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";
import { KEEP, keepingOn, LOCK, onOneServer, STOP } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const line = (ref: string, words: string, body: BlockBody = plain) => insert(ref, body, { "": words });
const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const todo: BlockBody = { type: "input", text: true, value: { holds: "check", value: false } };
const time: BlockBody = { type: "input", text: true, value: { holds: "time", value: "14:00" } };
const card: BlockBody = { type: "group", text: true, value: { as: "card" } };
const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
type Hands = Pick<Awaited<ReturnType<typeof Open>>, "browser">;
const openSurface = await onOneServer(skip);
const says = ({ browser }: Hands, ref: string, said: string) => keepingOn(browser).says(ref, said);
/** What the menu offers of Keep for the block. */
const offered = async (surface: Hands & { press(key: "Escape"): Promise<void> }, ref: string) => {
  const hand = handleOn(surface.browser);
  await hand.press(ref);
  const items = await hand.items();
  await surface.press("Escape");
  return items.filter((name) => [KEEP, LOCK, STOP].includes(name));
};

void it("acceptance-keep, -keep-exo: a person keeps a line and its value in the menu, and stops keeping one that Exo kept; both see it", { skip }, async () => {
  const surface = await openSurface([line("one", "Pack bags"), line("plan", "Dinner", time), line("exos", "Book the train")]);
  try {
    const bob = await surface.another("Bob");
    const hers = handleOn(surface.browser);
    assert.deepEqual(await offered(surface, "one"), [KEEP]);
    await hers.press("one");
    await hers.choose(KEEP);
    for (const one of [surface, bob]) await says(one, "one", "kept");
    assert.deepEqual(await offered(surface, "one"), [STOP], "a line of words has no value to lock");
    await hers.press("plan");
    await hers.choose(KEEP);
    await says(surface, "plan", "kept");
    assert.deepEqual(await offered(surface, "plan"), [LOCK, STOP]);
    await hers.press("plan");
    await hers.choose(LOCK);
    for (const one of [surface, bob]) await says(one, "plan", "locked");
    assert.deepEqual(await offered(surface, "plan"), [STOP]);
    await surface.saved((blocks) => { assert.deepEqual([blocks.get("one")?.keep?.what, blocks.get("plan")?.keep?.what], ["words", "value"]); });

    assert.ok((await surface.exo.act({ do: "keep", ref: "exos", keep: "words" })).ok);
    for (const one of [surface, bob]) await says(one, "exos", "kept by Exo");
    await hers.press("exos");
    await hers.choose(STOP);
    for (const one of [surface, bob]) await says(one, "exos", "");
    await surface.saved((blocks) => { assert.equal(blocks.get("exos")?.keep, null); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-keep-value, -keep-heading, -keep-person: a new time from Exo, its change under a kept heading and a person's words leave the block kept", { skip }, async () => {
  const surface = await openSurface([line("day", "Monday", heading), line("under", "Pack bags"), line("plan", "Dinner", time)]);
  try {
    const hers = handleOn(surface.browser);
    for (const ref of ["day", "plan"]) {
      await hers.press(ref);
      await hers.choose(KEEP);
      await says(surface, ref, "kept");
    }
    await surface.saved((blocks) => { for (const ref of ["day", "plan"]) assert.equal(blocks.get(ref)?.keep?.what, "words"); });
    assert.ok((await surface.exo.act({ do: "value", ref: "plan", field: "value", value: "15:00" }, { do: "text", ref: "under", old: "bags", new: "lunch" })).ok);
    await surface.values({ plan: "15:00" });
    await surface.says("under", "Pack lunch");
    await surface.says("plan", "Dinner");
    await surface.putCaret("plan");
    await surface.typeEach(" at six");
    await surface.saved((blocks) => {
      assert.deepEqual(["day", "under", "plan"].map((ref) => [blocks.get(ref)?.words[""], blocks.get(ref)?.keep?.what]), [["Monday", "words"], ["Pack lunch", undefined], ["Dinner at six", "words"]]);
    });
    await surface.upToDate();
    for (const [ref, said] of [["day", "kept"], ["under", ""], ["plan", "kept"]] as const) await says(surface, ref, said);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-keep-no-delete: Backspace at the start of any kept line leaves it and says why, and sends nothing", { skip }, async () => {
  const kinds: readonly (readonly [string, string, BlockBody])[] = [["first", "Pack bags", plain], ["day", "Monday", heading], ["tick", "Lock the door", todo], ["empty", "", plain], ["last", "Go", plain]];
  const surface = await openSurface(kinds.map(([ref, words, body]) => line(ref, words, body)));
  try {
    assert.ok((await surface.exo.act(...kinds.map(([ref]) => ({ do: "keep", ref, keep: "words" }) as const))).ok);
    await surface.upToDate();
    const before = await surface.exo.read();
    for (const [ref] of kinds) {
      await says(surface, ref, "kept by Exo");
      await surface.putCaret(ref, 0);
      await surface.press("Backspace");
      await surface.shows("Kept blocks can't be removed. Choose “Stop keeping” first.");
    }
    assert.deepEqual(await surface.exo.read(), before);
    assert.deepEqual((await surface.lines()).map(({ words }) => words), kinds.map(([, words]) => words));
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a card that is kept shows it, beside what it holds, and its value can be locked", { skip }, async () => {
  const surface = await openSurface([insert("card", card, { "": "Hotel" }), insert("in", plain, { "": "Two nights" }, "card")]);
  try {
    const hers = handleOn(surface.browser);
    await hers.press("card");
    await hers.choose(KEEP);
    await says(surface, "card", "kept");
    assert.deepEqual(await offered(surface, "card"), [LOCK, STOP]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("a line that Exo kept inside a card has no menu of its own: Stop keeping in the card's ends it, and it can be removed", { skip }, async () => {
  const surface = await openSurface([insert("card", card, { "": "Hotel" }), insert("in", plain, { "": "Two nights" }, "card"), line("last", "Go")]);
  try {
    const hers = handleOn(surface.browser);
    assert.ok((await surface.exo.act({ do: "keep", ref: "in", keep: "words" })).ok);
    await says(surface, "in", "kept by Exo");
    assert.deepEqual([await offered(surface, "card"), await offered(surface, "last")], [[KEEP, STOP], [KEEP]]);
    await hers.press("card");
    await hers.choose(STOP);
    await says(surface, "in", "");
    await surface.saved((blocks) => { assert.equal(blocks.get("in")?.keep, null); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-clear: Clear all but kept leaves the kept blocks and what holds or stands in one; the others come back where they were, in one press", { skip }, async () => {
  const surface = await openSurface([
    line("day", "Monday", heading), line("museum", "Museum"), insert("both", { type: "group", text: false, value: { as: "columns" } }, {}),
    insert("left", stack, { "": "" }, "both"), insert("lunch", plain, { "": "Lunch" }, "left"), insert("bus", plain, { "": "Bus at nine" }, "left"),
    insert("right", stack, { "": "" }, "both"), insert("train", plain, { "": "Train at ten" }, "right"),
    insert("card", card, { "": "Hotel" }), insert("in", plain, { "": "Two nights" }, "card"), line("last", "Go"),
  ]);
  try {
    const bob = await surface.another("Bob");
    assert.ok((await surface.exo.act(...["day", "lunch", "card"].map((ref) => ({ do: "keep", ref, keep: "words" }) as const))).ok);
    await surface.upToDate();
    const before = (await surface.exo.read()).blocks;
    // Typed and not saved yet: it comes back too.
    await surface.putCaret("museum");
    await surface.typeEach(" first");
    await keepingOn(surface.browser).bar("Clear all but kept");
    await surface.saved((blocks) => { assert.deepEqual([...blocks.keys()], ["day", "lunch", "card", "in"]); });
    for (const one of [surface, bob]) await keepingOn(one.browser).shows(["Monday", "Lunch", "Two nights"]);
    await surface.shows("Cleared everything that isn't kept.");

    await keepingOn(surface.browser).bar("Put the others back");
    for (const one of [surface, bob]) await keepingOn(one.browser).shows(["Monday", "Museum first", "Lunch", "Bus at nine", "Train at ten", "Two nights", "Go"]);
    await surface.saved((blocks) => { assert.deepEqual([...blocks.values()].map(({ ref, parent }) => [ref, parent]), before.map(({ ref, parent }) => [ref, parent])); });
    await keepingOn(surface.browser).barHas("Put the others back", false);
    await surface.putCaret("museum");
    await surface.typeEach("!");
    await surface.saved((blocks) => { assert.equal(blocks.get("museum")?.words[""], "Museum first!"); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

const SEVERAL = [
  line("day", "Monday", heading), line("museum", "Museum"), insert("both", { type: "group", text: false, value: { as: "columns" } }, {}),
  insert("left", stack, { "": "" }, "both"), insert("lunch", plain, { "": "Lunch" }, "left"), insert("bus", plain, { "": "Bus at nine" }, "left"),
  insert("right", stack, { "": "" }, "both"), insert("train", plain, { "": "Train at ten" }, "right"), line("last", "Go"),
];
void it("several blocks are chosen by a press with Shift and by Shift and arrows; they stand in one place, and a press elsewhere or Escape ends it", { skip }, async () => {
  const surface = await openSurface(SEVERAL);
  try {
    const [hers, hand] = [keepingOn(surface.browser), handleOn(surface.browser)];
    await surface.putCaret("day");
    await hers.hold("museum", "shift");
    await hers.chosen(["museum"]);
    await hers.hold("last", "shift");
    await hers.chosen(["museum", "both", "last"]);
    await hers.hold("day", "shift");
    await hers.chosen(["day", "museum"]);
    await surface.press("Escape");
    await hers.chosen([]);
    await hand.press("lunch");
    await surface.press("Escape");
    await hers.hold("bus", "shift");
    await hers.chosen(["lunch", "bus"]);
    // The one in the other column counts as its column.
    await hers.hold("train", "shift");
    await hers.chosen(["left", "right"]);
    await surface.putCaret("last");
    await hers.chosen([]);
    await surface.typeEach("!");
    await surface.says("last", "Go!");

    await surface.browser.evaluate(`${hand.handle("day")}.focus()`);
    await hers.shiftArrow("ArrowDown");
    await hers.shiftArrow("ArrowDown");
    await hers.chosen(["day", "museum", "both"]);
    await hers.shiftArrow("ArrowUp");
    await hers.chosen(["day", "museum"]);
    assert.ok((await surface.exo.act({ do: "remove", ref: "museum" })).ok);
    await surface.upToDate();
    await hers.chosen([]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("by taps too, after Select more", { skip }, async () => {
  const phone = await openSurface(SEVERAL, NARROW);
  try {
    const [hers, hand] = [keepingOn(phone.browser), handleOn(phone.browser)];
    await hand.press("day");
    await hand.choose("Select more");
    await hers.chosen(["day"]);
    await hers.hold("museum", "tap");
    await hers.chosen(["day", "museum"]);
    assert.deepEqual(phone.errors(), []);
  } finally {
    await phone.close();
  }
});
