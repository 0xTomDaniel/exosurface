// The step `presence` of demo/surface: two people see where Exo is on a long surface while it reads, writes and rests, and find it, and
// the live line above its circle or its field says what it is doing.
// Exo works in a real turn with its own tools; only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { afterLong, asks, COMMAND, cursorIs, findExo, isInView, lineIs, MADE_UP, presence as onSurface, PURPOSE, SHORTENS } from "../test/exo-presence.ts";
import { NARROW } from "./surface-page.ts";

type Trip = Awaited<ReturnType<typeof onSurface>>;
/** Waits for the line on both pages; pictures of pages, each at its own width, in light and in dark. */
const looksAt = ({ ann, bob }: Pick<Trip, "ann" | "bob">, pictures: string) => ({
  line: async (words: string | null) => {
    for (const one of [ann, bob]) await lineIs(one, words, words === null ? "Exo is at rest" : "Exo is working");
    console.log(words === null ? "The line, on both pages: gone" : `The line, on both pages: ${words}`);
  },
  picture: async (name: string, on: readonly (typeof ann)[]) => {
    for (const one of on) {
      const width = await one.browser.evaluate<number>("innerWidth");
      assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
      for (const colors of ["light", "dark"] as const) {
        await one.browser.colorScheme(colors);
        await one.browser.screenshot(join(pictures, `presence-${name}-${String(width)}-${colors}.png`));
      }
    }
  },
});

export async function presence(pictures: string): Promise<void> {
  const trip = await onSurface();
  try {
    const { ann, bob, goOn } = trip;
    const both = async (cursor: string, isFindOffered: boolean) => { for (const one of [ann, bob]) await cursorIs(one, cursor, isFindOffered); };
    const { line, picture } = looksAt(trip, pictures);
    for (const one of [ann, bob]) await cursorIs(one, null, false);
    console.log("Exo never worked here: no cursor, no Find Exo");
    await asks(ann);
    await both("l2: Exo is reading", false);
    await line("Working");
    await picture("reads", [ann, bob]);
    console.log("ok shared-page#acceptance-cursor-reads: Ann commented on a line; on both pages Exo's cursor is there and says it is reading");
    /** What the circle says, the line Ann's cursor is in with the letter before it, and where that line stands. */
    const hers = () => ann.browser.evaluate<readonly unknown[]>(`[document.querySelector(".exo-circle [role=img]").ariaLabel, document.activeElement.closest(".b")?.dataset.id, getSelection().focusOffset, document.activeElement.getBoundingClientRect().top]`);
    assert.deepEqual(await ann.browser.evaluate(`[document.activeElement.textContent, document.querySelector(".exo-circle [role=img]").ariaLabel]`), ["Reply", "Exo is working"], "her cursor is in the thread she wrote");
    await ann.clickLine("l5");
    await ann.shows();
    await ann.browser.evaluate("getSelection().collapse(document.activeElement.firstChild, 2)");
    await cursorIs(ann, "l2: Exo is reading", false);
    const before = await hers();
    assert.deepEqual(before.slice(0, 3), ["Exo is working", "l5", 2]);
    goOn("reads");
    await both("sunday: Exo is reading", true);
    assert.deepEqual(await hers(), before);
    await line("Reading “Sunday”");
    await picture("section", [ann, bob]);
    goOn("runs");
    await line("Running a command");
    await picture("command", [ann, bob]);
    console.log(`Exo runs, with a made-up key and path: ${COMMAND}`);
    goOn("slips");
    await line("Thinking");
    for (const one of [ann, bob]) for (const secret of [MADE_UP.key, MADE_UP.path, COMMAND]) assert.equal(await one.browser.evaluate(`document.documentElement.outerHTML.includes(${JSON.stringify(secret)})`), false);
    console.log("ok shared-page#acceptance-live-line-private: Exo ran that command and then thought under a headline with the path and the key; neither is anywhere on the two pages");
    goOn("says");
    await line(PURPOSE);
    await picture("headline", [ann, bob]);
    assert.deepEqual(await hers(), before);
    goOn("writes");
    await both("note: Exo", true);
    assert.deepEqual(await hers(), before);
    console.log("ok roam-page-turns#acceptance-working: the circle says Exo is working, its cursor is where it reads and writes, and Ann's cursor stays before the same letter of her line, which stands still");
    console.log("Exo reads the last section and writes a line there, out of view on both pages");
    await picture("find", [ann, bob]);
    for (const one of [ann, bob]) {
      await findExo(one);
      await cursorIs(one, "note: Exo", false);
      assert.ok(await isInView(one.browser));
    }
    await picture("found", [ann, bob]);
    console.log("ok shared-page#acceptance-find-exo: each presses Find Exo, and the line Exo is on is in view");
    const typed = "And how do we get there?";
    /** Where the field is and what is in it. */
    const field = (one: typeof ann) => one.browser.evaluate(`(() => { const { left, top, width, height } = document.querySelector(".asking .box").getBoundingClientRect(), words = document.querySelector(".asking textarea"); return [left, top, width, height, words.value, words.selectionStart, document.activeElement === words]; })()`);
    for (const one of [ann, bob]) {
      await one.click("Ask Exo");
      await one.type(typed);
      await one.wait(`document.querySelector(".asking .box").getAnimations().length === 0`);
      assert.ok(await one.browser.evaluate(`document.querySelector(".asking .doing p").getBoundingClientRect().bottom <= document.querySelector(".asking .box").getBoundingClientRect().top`), "the line is above the field");
    }
    await line("Writing on the surface");
    await picture("field", [ann, bob]);
    const open = [await field(ann), await field(bob)];
    goOn("ends");
    await line(null);
    assert.deepEqual([await field(ann), await field(bob)], open);
    await picture("idle", [ann, bob]);
    console.log("ok shared-page#acceptance-live-line, acceptance-live-line-typing: the line said what Exo did until it was done, above the open field too, and the field, its words and the cursor stay as it goes");
    const later = [await trip.anHourLater(), await trip.anHourLater(NARROW)];
    for (const one of later) {
      await cursorIs(one, "note, faded: Exo", true);
      await findExo(one);
      await cursorIs(one, "note, faded: Exo", false);
    }
    await picture("rests", later);
    console.log("ok shared-page#acceptance-cursor-rests: opened an hour later, Exo's cursor is there, faded, at the line it wrote last");
    assert.ok((await trip.page.act({ do: "remove", ref: "note" })).ok);
    for (const one of later) await cursorIs(one, null, false);
    console.log("That line is removed: no cursor");
    assert.deepEqual(trip.errors(), []);
  } finally {
    await trip.close();
  }
  await compaction(pictures);
  console.log(`pictures: ${pictures}`);
  console.log("ok: both people see where Exo is and what it does there");
}

/** Exo's conversation, by now a long one, is compacted in the middle of a turn. */
async function compaction(pictures: string): Promise<void> {
  const { trip, sums: [ends], close } = await afterLong();
  try {
    const { line, picture } = looksAt(trip, pictures);
    const done = trip.compacts();
    await line(SHORTENS);
    await picture("compaction", [trip.ann, trip.bob]);
    ends.resolve({ say: "Summary: a trip is being planned." });
    assert.equal(await done, undefined);
    await line(PURPOSE);
    trip.goOn("over");
    await line(null);
    assert.deepEqual(trip.errors(), []);
    console.log("ok shared-page#acceptance-live-line: while Exo's conversation is compacted the line says so, then what Exo does again");
  } finally {
    await close();
  }
}
