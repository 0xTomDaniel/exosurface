// `demo/surface ask`: every way to ask Exo on an open surface, and its answer there. On a new surface the circle opens by itself;
// a question about a line, from the circle and by @Exo, is a comment on it; one about the whole surface is a line in view. Only the model is scripted.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { commentedServer, screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt } from "../test/support.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

const SAYS = `(() => { const box = document.querySelector(".asking .box"); return !box || box.hidden ? "closed" : box.querySelector(".what").textContent + ' / "' + box.querySelector("textarea").value + '"' + (box.contains(document.activeElement) ? ", the cursor in it" : ""); })()`;

export async function ask(pictures: string): Promise<void> {
  const blank = await openSurface([], WIDE);
  try {
    const { browser } = blank;
    // What the page shows from its start on, each thing as it comes.
    await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const came = window.came = [];
      const look = () => {
        const now = document.querySelector(".exo-circle")?.checkVisibility() ? (${SAYS} === "closed" ? "the circle" : "its input") : undefined;
        if (now !== undefined && came.at(-1) !== now) came.push(now);
        requestAnimationFrame(look);
      };
      look();
    }` });
    await browser.reload();
    await browser.wait(`document.querySelector(".asking .box") !== null`);
    await browser.wait(`${SAYS} !== "closed"`);
    // The page is looked at once a frame: what came last is in the list from the next one on.
    await browser.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null))))");
    console.log(`a moment later, by itself: ${await browser.evaluate<string>(SAYS)}`);
    assert.equal(await browser.evaluate(SAYS), 'About the whole surface / "", the cursor in it');
    const came = await browser.evaluate<readonly string[]>("came");
    console.log(`on a new surface came, in this order: ${came.join(", ")}`);
    assert.deepEqual(came, ["the circle", "its input"]);
    console.log("ok shared-page#acceptance-first-circle: the circle came first, and opened its input about the whole surface without a click");
    for (const viewport of [NARROW, WIDE]) {
      await browser.size(viewport);
      await browser.screenshot(join(pictures, `ask-new-${String(viewport.width)}.png`));
    }
    assert.deepEqual(blank.errors(), []);
  } finally {
    await blank.close();
  }
  await noted();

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
      const nothing = async () => { assert.deepEqual([await page.marks("lunch"), (await page.texts()).length], ["", 0], "nothing is posted"); };
      await nothing();
      await page.clickLine("tea");
      await page.click("Ask Exo");
      console.log(`Escape, then the circle from another line: ${await says()}`);
      await page.escape();
      await page.clickLine("lunch");
      await page.click("Ask Exo");
      console.log(`and from the first line again: ${await says()}`);
      assert.equal(await says(), 'About: Lunch at one / "Exo, is that late?", the cursor in it');
      await nothing();
      console.log("ok shared-page#acceptance-circle-draft: her unsent words are in the input again, and nothing was posted");
      await page.enter();
      await page.shows("You: Exo, is that late?", "Exo: Two is better.New");
      console.log(`sent; under the line: ${JSON.stringify(await page.texts())}`);

      assert.deepEqual([(await page.under()).after, (await exo.read()).blocks.map(({ words }) => words[""])], ["lunch", ["Lunch at one", "Tea at five"]]);
      console.log("ok shared-page#acceptance-ask-on-block: the question is a comment under that line, and no line has a copy of it");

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
      console.log("ok shared-page#acceptance-mention: the line shows its own words only, the request is a comment on it");

      assert.ok((await exo.act(insert("nuts", plain, { "": "Nuts at three" }, null, "tea"))).ok);
      await page.clickLine("nuts");
      await page.browser.evaluate("getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length)");
      await page.type(" @Exo or at four?");
      await page.hold();
      await page.clickLine("tea");
      const top = await page.top("nuts");
      await page.release();
      await page.type("!");
      await page.wait(`document.querySelector('.b[data-id="tea"] .txt').textContent === "Tea at five!"`);
      await page.marked("nuts", "1");
      while ((await exo.read()).blocks[2]?.words[""] !== "Tea at five!") await sleep(20);
      await page.wait(`document.querySelector(".exo-circle [role=img]").ariaLabel === "Exo is at rest"`);
      const left = (await exo.read()).blocks.map(({ words }) => words[""]);
      const moved = Math.round((await page.top("nuts")) - top);
      console.log(`a request in a line, sent by a press on the next: ${left.join(" | ")}; the line shows a count of ${await page.marks("nuts")} and moved by ${String(moved)} pixels`);
      assert.deepEqual([left, await page.box(), moved], [["Lunch at one", "Nuts at three", "Tea at five!"], null, 0]);
      await pictured("line-left");
      await page.click("Comments on Nuts at three");
      await page.shows("You: or at four?");
      console.log("ok shared-page#acceptance-mention: leaving the line sends its request once; no line moves and no comments open, and a press on the count shows it");

      const more = Array.from({ length: 40 }, (_, n) => insert(`more${String(n)}`, plain, { "": `Idea ${String(n + 1)}` }));
      assert.ok((await exo.act(...more)).ok);
      await page.wait(`document.querySelector('[data-id="more39"]') !== null`);
      await page.browser.evaluate("document.activeElement?.blur()");
      await page.click("Ask Exo");
      assert.equal(await says(), 'About the whole surface / "", the cursor in it');
      console.log("ok shared-page#acceptance-ask-opens: with nothing selected the circle opens its input, which says what the words are about");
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
      console.log("ok shared-page#acceptance-ask-on-page: the request is a line on the surface, in the part in view");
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

/** A note typed on a new surface from the moment its circle is there, for longer than the circle waits before it opens. */
async function noted(): Promise<void> {
  const surface = await openSurface([], WIDE);
  try {
    const { browser } = surface;
    await browser.reload();
    await browser.wait(`document.querySelector(".exo-circle")?.checkVisibility() && document.activeElement.matches(".sheet .txt[contenteditable=plaintext-only]")`);
    const note = "Pack the small bags";
    for (const letter of note) {
      await surface.type(letter);
      await sleep(100);
    }
    assert.deepEqual(await browser.evaluate(`[document.activeElement.textContent, getSelection().focusOffset, ${SAYS}]`), [note, note.length, "closed"]);
    console.log(`ok shared-page#acceptance-first-typing: the note has every letter, "${note}", and the cursor is at its end`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
}
