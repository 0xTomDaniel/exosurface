// The step `looks` of demo/surface: a person types a bold word, leaves the line, presses into the middle of the word and types on,
// by mouse at 1100 and by finger at 390. Pictures of the line without the cursor and with it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { looksOn } from "../test/looks-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const TEXTS = [
  insert("plan", plain, { "": "We meet **right behind the old station** at nine, then take the *slow train along the river* to the harbour" }),
  insert("bags", plain, { "": "Pack" }),
  insert("code", plain, { "": "The gate opens with `4711#`, see [the plan of the house](https://plans.example/house)" }),
  insert("sums", plain, { "": "2*3 boxes, 4*5 bottles, file_a_b, and ** a mark alone" }),
];

export async function looks(pictures: string): Promise<void> {
  for (const viewport of [WIDE, NARROW]) {
    const surface = await openSurface(TEXTS, viewport);
    try {
      const { pressAt, leave, reads } = looksOn(surface, viewport);
      const width = String(viewport.width);
      const picture = (what: string) => surface.browser.screenshot(join(pictures, `looks-${what}-${width}.png`));
      await surface.putCaret("bags");
      await surface.typeEach(" **warm** socks");
      await leave();
      assert.equal(await reads("bags"), "Pack warm socks");
      console.log(`${width} pixels wide: she types "Pack **warm** socks" and leaves the line; it shows "${await reads("bags")}"`);
      await picture("text");
      await pressAt("bags", "Pack **wa".length);
      assert.equal(await surface.caret(), "bags: Pack **wa|rm** socks");
      await picture("text-pressed");
      await surface.typeEach("te");
      await leave();
      assert.equal(await reads("bags"), "Pack waterm socks");
      await surface.saved((blocks) => { assert.equal(blocks.get("bags")?.words[""], "Pack **waterm** socks"); });
      console.log(`  a ${viewport.phone ? "tap" : "press"} into the middle of the word puts the cursor there: "${await reads("bags")}", saved with its marks`);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: the marks stay in the words, and the lines show their look");
}
