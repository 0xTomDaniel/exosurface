// The step `presence` of demo/surface: two people see where Exo is on a long surface while it reads, writes and rests, and find it.
// Exo works in a real turn with its own tools; only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { cursorIs, findExo, isInView, presence as onSurface } from "../test/exo-presence.ts";
import { NARROW } from "./surface-page.ts";

export async function presence(pictures: string): Promise<void> {
  const trip = await onSurface();
  try {
    const { ann, bob, goOn } = trip;
    const both = async (cursor: string, isFindOffered: boolean) => { for (const one of [ann, bob]) await cursorIs(one, cursor, isFindOffered); };
    const picture = async (name: string, on: readonly (typeof ann)[]) => {
      for (const one of on) {
        const width = await one.browser.evaluate<number>("innerWidth");
        assert.ok((await one.browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
        for (const colors of ["light", "dark"] as const) {
          await one.browser.colorScheme(colors);
          await one.browser.screenshot(join(pictures, `presence-${name}-${String(width)}-${colors}.png`));
        }
      }
    };
    for (const one of [ann, bob]) await cursorIs(one, null, false);
    console.log("Exo never worked here: no cursor, no Find Exo");
    await ann.click("Comment on Stop 2");
    await ann.type("Exo, when does the castle open?");
    await ann.enter();
    await both("l2: Exo is reading", false);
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
    goOn("ends");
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
  console.log(`pictures: ${pictures}`);
  console.log("ok: both people see where Exo is and what it does there");
}
