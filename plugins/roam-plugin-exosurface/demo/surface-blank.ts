// The step `blank` of demo/surface: a surface with nothing on it, on a real Pi Roam server, in the page's own view, which a stand-in
// for Exo's app opens (test/title-host.tsx). Exo's blocks are put there as Exo, with no model.
import assert from "node:assert/strict";
import { join } from "node:path";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, newSurface } from "../test/support.ts";
import { openTitled } from "../test/title-page.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const FIRST = [
  insert("plan", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "The plan" }),
  insert("pack", plain, { "": "Pack bags" }), insert("leave", plain, { "": "Leave at nine" }),
];

export async function blank(pictures: string): Promise<void> {
  const { surface, title, close } = await openTitled(FIRST, WIDE);
  const { browser } = surface;
  try {
    for (const size of [{ ...WIDE, height: 1300 }, NARROW]) {
      const at = `${String(size.width)} by ${String(size.height)}`;
      const picture = (what: string) => browser.screenshot(join(pictures, `blank-${what}-${String(size.width)}.png`));
      const circle = async () => Math.round(await browser.evaluate<number>(`innerHeight - document.querySelector(".exo-circle span").getBoundingClientRect().bottom`));
      const top = (ref: string) => browser.evaluate<number>(`${surface.part(ref, ".txt")}.getBoundingClientRect().top`);
      /** How far each part of the page's column goes past its own edge, and how high Exo's bar is. */
      const parts = () => browser.evaluate<{ past: readonly string[]; bar: number }>(`(() => {
        const bottom = (one) => one.getBoundingClientRect().bottom;
        const past = [...document.querySelector(".exo-editor").children].filter((part) => [...part.children].some((one) => bottom(one) > bottom(part) + 1)).map((part) => part.className);
        return { past, bar: document.querySelector(".exo-bar").getBoundingClientRect().height };
      })()`);
      await browser.size(size);
      const session = await newSurface(surface.page.server, surface.page.as);
      const exo = await clientOf(surface.page.server, exoOf(session), session);
      // As a row of a sidebar opens it: that has the focus.
      await browser.evaluate(`(() => { const row = document.createElement("button"); row.id = "row"; document.body.append(row); row.focus(); })()`);
      await title.hold({ session, name: "New surface" });
      await title.shows("New surface");
      await browser.wait(`document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]") && document.querySelectorAll(".sheet .b").length === 1`);
      await browser.evaluate(`document.querySelector("#row").remove()`);
      const empty = await circle();
      const whole = await parts();
      assert.deepEqual(whole.past, [], "each part holds what is in it");
      await picture("empty");
      console.log(`${at}: an empty surface opened by a row has the cursor without a click; the circle ends ${String(empty)} px above the bottom`);

      assert.ok((await exo.act(...FIRST)).ok);
      await surface.says("leave", "Leave at nine");
      assert.deepEqual(await title.inFull(), { isInFull: true, scrolled: 0 });
      assert.equal(await browser.evaluate(`document.activeElement.matches(".sheet .txt")`), true);
      await picture("first-lines");
      assert.deepEqual(await parts(), whole, "each part still holds what is in it, and Exo's bar is as high as before");
      console.log(`${at}: Exo writes three blocks; the page stays at its top, the first line in view, and the cursor is still there`);

      await surface.typeEach("Mine");
      const mine = (await surface.caret()).split(":")[0] ?? "";
      assert.equal(await surface.caret(), `${mine}: Mine|`);
      const before = await top(mine);
      assert.ok((await exo.act(insert("above", plain, { "": "From Exo" }, null, "plan"), insert("too", plain, { "": "From Exo too" }, null, "leave"))).ok);
      await surface.says("too", "From Exo too");
      const moved = Math.abs((await top(mine)) - before);
      assert.ok(moved <= 1, `moved by ${String(moved)}`);
      await surface.typeEach("!");
      assert.equal(await surface.caret(), `${mine}: Mine!|`);
      console.log(`ok shared-page#acceptance-typing-still: ${at}: a letter typed then stays, and two lines of Exo's above it do not move the line`);

      assert.ok((await exo.act(...Array.from({ length: 80 }, (_, n) => insert(`n${String(n)}`, plain, { "": `Line ${String(n)}` })))).ok);
      await surface.says("n79", "Line 79");
      const long = await circle();
      assert.equal(long, empty, "the circle's place");
      await picture("long");
      assert.deepEqual(await parts(), whole, "on a long surface too");
      console.log(`${at}: on a long surface the circle ends ${String(long)} px above the bottom too`);
    }
    // The same with a field that the person types in.
    const session = await newSurface(surface.page.server, surface.page.as);
    await browser.evaluate(`(() => { const field = document.createElement("input"); field.id = "field"; document.body.append(field); field.focus(); })()`);
    await title.hold({ session, name: "Another" });
    await title.shows("Another");
    await browser.wait(`document.querySelector(".sheet .b .txt[contenteditable=plaintext-only]")?.textContent === ""`);
    await surface.typeEach("search");
    assert.equal(await browser.evaluate(`document.querySelector("#field").value`), "search");
    console.log("a person who types in a field while an empty surface opens stays in that field");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: a blank surface takes the first letter, and shows Exo's first lines");
}
