// `demo/surface ask`: every way to ask Exo on an open surface, and its answer there. On a new surface the circle opens by itself;
// a question about a line, from the circle and by @Exo, is a comment on it; one about the whole surface is a line in view. Only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { commentedServer, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const SAYS = `(() => { const box = document.querySelector(".asking .box"); return !box || box.hidden ? "closed" : box.querySelector(".what").textContent + ' / "' + box.querySelector("textarea").value + '"' + (box.contains(document.activeElement) ? ", the cursor in it" : ""); })()`;

export async function ask(pictures: string): Promise<void> {
  const blank = await openSurface([], WIDE);
  try {
    const { browser } = blank;
    console.log(`a new surface; the circle is there, its input: ${await browser.evaluate<string>(SAYS)}`);
    await browser.wait(`${SAYS} !== "closed"`);
    console.log(`a moment later, by itself: ${await browser.evaluate<string>(SAYS)}`);
    assert.equal(await browser.evaluate(SAYS), 'About the whole surface / "", the cursor in it');
    for (const viewport of [NARROW, WIDE]) {
      await browser.size(viewport);
      await browser.screenshot(join(pictures, `ask-new-${String(viewport.width)}.png`));
    }
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }

  const running = await commentedServer();
  try {
    const { server } = running;
    const ann = await personAt(server, "Ann");
    const session = await running.session(ann);
    const exo = await clientOf(server, exoOf(session), session);
    assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
    const page = await screenOf(server, ann, session, WIDE);
    /** Both widths. */
    const pictured = async (what: string) => {
      for (const viewport of [NARROW, WIDE]) {
        await page.browser.size(viewport);
        await page.browser.screenshot(join(pictures, `ask-${what}-${String(viewport.width)}.png`));
      }
    };
    const says = () => page.browser.evaluate<string>(SAYS);
    try {
      await page.clickLine("lunch");
      await page.click("Ask Exo");
      await page.type("Exo, is that late?");
      console.log(`the circle, from a line: ${await says()}`);
      await pictured("block");
      await page.browser.colorScheme("dark");
      await pictured("block-dark");
      await page.browser.colorScheme("light");
      await page.escape();
      await page.clickLine("tea");
      await page.click("Ask Exo");
      console.log(`Escape, then the circle from another line: ${await says()}`);
      await page.escape();
      await page.clickLine("lunch");
      await page.click("Ask Exo");
      console.log(`and from the first line again: ${await says()}`);
      assert.equal(await says(), 'About: Lunch at one / "Exo, is that late?", the cursor in it');
      await page.enter();
      await page.shows("You: Exo, is that late?", "Exo: Two is better.New");
      console.log(`sent; under the line: ${JSON.stringify(await page.texts())}`);

      await page.clickLine("tea");
      await page.browser.evaluate("getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length)");
      await page.type(" @Exo Exo, with cake?");
      await pictured("line-typed");
      await page.enter();
      await page.shows("You: Exo, with cake?", "Exo: Two is better.New");
      console.log(`"@Exo" at the end of a line, then Enter; under the line: ${JSON.stringify(await page.texts())}`);
      await pictured("line-sent");
      const lines = (await exo.read()).blocks.map(({ words }) => words[""]);
      console.log(`the lines keep their own words: ${lines.join(" | ")}`);
      assert.deepEqual(lines, ["Lunch at one", "Tea at five"]);

      const more = Array.from({ length: 40 }, (_, n) => insert(`more${String(n)}`, plain, { "": `Idea ${String(n + 1)}` }));
      assert.ok((await exo.act(...more)).ok);
      await page.wait(`document.querySelector('[data-id="more39"]') !== null`);
      await page.browser.evaluate("document.activeElement?.blur()");
      await page.click("Ask Exo");
      await page.type("Plan the evening for four");
      console.log(`the circle, from no line: ${await says()}`);
      await pictured("whole");
      await page.enter();
      const LINE = `[...document.querySelectorAll(".sheet .b .txt")].filter((one) => one.textContent === "Plan the evening for four")`;
      await page.wait(`${LINE}.length === 1`);
      const isSeen = await page.browser.evaluate<boolean>(`(() => { const { top, bottom } = ${LINE}[0].getBoundingClientRect(); return top >= 0 && bottom <= document.querySelector(".foot").getBoundingClientRect().top; })()`);
      const after = (await exo.read()).blocks.map(({ words }) => words[""]);
      const at = after.indexOf("Plan the evening for four");
      console.log(`sent; it stands between "${String(after[at - 1])}" and "${String(after[at + 1])}", ${isSeen ? "in view" : "out of view"}`);
      assert.ok(isSeen);
      await page.browser.screenshot(join(pictures, "ask-whole-sent-1100.png"));
      assert.deepEqual([page.errors(), server.errors], [[], []]);
    } finally {
      await page.close();
    }
  } finally {
    await running.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: asked at the circle and by @Exo, and answered on the surface");
}
