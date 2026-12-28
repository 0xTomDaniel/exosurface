// The step `looks` of demo/surface: bold, italics, code and a link wherever a surface has words, by mouse at 1100 and by finger at
// 390. She types a bold word, leaves the line, presses into the middle of the word and types on. Pictures without the cursor and with it.
import assert from "node:assert/strict";
import { join } from "node:path";
import { callout, insert, type Insert, plain, rowOf } from "../test/every-kind.ts";
import { looksOn } from "../test/looks-hands.ts";
import { inNextRound } from "../test/keeping-hands.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const BLOCKS: readonly Insert[] = [
  insert("day", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "A day at the *harbour*" }),
  insert("plan", plain, { "": "We meet **right behind the old station** at nine, then take the *slow train along the river*. All of it is on [the plan of the town](https://plans.example/town)." }),
  insert("gate", { type: "text", text: true, value: { as: "bullet" } }, { "": "The gate opens with `4711#`" }),
  insert("boat", { type: "text", text: true, value: { as: "bullet" } }, { "": "The boat leaves at **ten sharp**" }),
  insert("bags", { type: "input", text: true, value: { holds: "check", value: false } }, { "": "Pack" }),
  insert("mind", callout, { "": "The kiosk takes **cash only**", title: "Mind the *kiosk*" }),
  insert("costs", { type: "items", text: true, value: { show: "table", fields: [{ id: "who", holds: "words" }, { id: "cost", holds: "number" }] } }, { "": "What it costs, **without lunch**", names: "What", "field:who": "Who *pays*", "field:cost": "Cost" }),
  rowOf("costs", "boats", "Boat, **both ways**", { cost: { number: 24, unit: "$" } }, { "cell:who": "Ann" }),
  rowOf("costs", "tower", "The tower", { cost: { number: 8, unit: "$" } }, { "cell:who": "*each their own*" }),
  insert("way", { type: "items", text: true, value: { show: "timeline", fields: [{ id: "at", holds: "time" }, { id: "how", holds: "words" }] } }, { "": "The day, **hour by hour**", names: "", "field:at": "", "field:how": "" }),
  rowOf("way", "train", "The *slow* train", { at: { time: "09:10" } }, { "cell:how": "from **track four**" }),
  rowOf("way", "tide", "Low tide", { at: { time: "11:30" } }, { "cell:how": "2*3 steps down to the water" }),
];

export async function looks(pictures: string): Promise<void> {
  for (const viewport of [WIDE, NARROW]) {
    const surface = await openSurface(BLOCKS, viewport);
    try {
      const { pressAt, leave, reads, styles } = looksOn(surface, viewport);
      const width = String(viewport.width);
      const picture = async (what: string) => {
        // Whole, however long it is.
        const height = await surface.browser.evaluate<number>(`Math.ceil(document.querySelector(".sheet").getBoundingClientRect().height) + 260`);
        await surface.browser.size({ ...viewport, height });
        await surface.browser.screenshot(join(pictures, `looks-${what}-${width}.png`));
        await surface.browser.size(viewport);
      };
      // Exo's next round is about one line: the others have no marks of what it added.
      await inNextRound(surface, { do: "text", ref: "boat", old: "sharp", new: "sharp " }, { do: "text", ref: "boat", old: "sharp ", new: "sharp" });
      await surface.browser.wait(`[...document.querySelectorAll(".sheet .b")].every((one) => getComputedStyle(one).boxShadow === "none")`);
      await surface.putCaret("bags");
      await surface.typeEach(" **warm** socks");
      await leave();
      assert.equal(await reads("bags"), "Pack warm socks");
      console.log(`${width} pixels wide: she types "Pack **warm** socks" and leaves the line; it shows "${await reads("bags")}", ${(await styles("bags")).join()}`);
      await picture("page");
      await pressAt("bags", "Pack **wa".length);
      assert.equal(await surface.caret(), "bags: Pack **wa|rm** socks");
      await picture("cursor");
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
