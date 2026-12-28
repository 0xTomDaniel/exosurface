// Exo's words appear as if typed, on the page of a real Pi Roam server: Exo's client writes, and a person watches.
import assert from "node:assert/strict";
import { it } from "node:test";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";
import { calm, seenUntil, watch } from "./words-seen.ts";

const openSurface = await oneServer();
const PARAGRAPH = "The tram goes up the hill to the castle every ten minutes, and the view is best in the evening. ".repeat(9).trim();
const line = (ref: string, words: string) => insert(ref, plain, { "": words });

void it("shared-page#acceptance-words-play: a new paragraph comes as if typed, within two seconds, is there whole for all but the eye, and has Exo's cursor at its last letter", { skip }, async () => {
  const page = await openSurface([line("sat", "Saturday"), line("end", "Home")]);
  try {
    await watch(page.browser, "tram");
    assert.ok((await page.exo.act(insert("tram", plain, { "": PARAGRAPH }, null, "end"))).ok);
    const seen = await seenUntil(page.browser, PARAGRAPH);
    assert.ok(seen.length > 5, `it came in ${String(seen.length)} steps`);
    assert.ok(seen.every(({ eye }, n) => PARAGRAPH.startsWith(eye) && eye.length > (seen[n - 1]?.eye.length ?? -1)), "letter after letter");
    assert.ok(seen.every(({ all }) => all === PARAGRAPH), "whole at once");
    assert.ok((seen.at(-1)?.at ?? Infinity) - (seen[0]?.at ?? 0) < 2000);
    const coming = seen.filter(({ eye }) => eye !== "" && eye !== PARAGRAPH);
    const astray = coming.filter(({ off }) => off === null || off[0] < 0 || off[0] > 2 || Math.abs(off[1]) > 1);
    assert.deepEqual(astray.map(({ eye, off }) => [eye.length, off]), [], "Exo's cursor stands at the last letter shown");
    // Nothing here says where Exo is but its words: once they are all there, so is no cursor.
    await page.browser.wait(`!document.querySelector(".exo-cursor").checkVisibility()`);
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

void it("a line that is open is written on from the first letter that differs, never shown whole first, and going into it shows all of it", { skip }, async () => {
  const page = await openSurface([line("castle", "The castle opens at nine"), line("end", "Home")]);
  try {
    await page.browser.wait(`document.querySelector('.b[data-id="castle"] .txt').contentEditable === "plaintext-only"`);
    await watch(page.browser, "castle");
    const now = `The castle opens at ten. ${PARAGRAPH}`;
    assert.ok((await page.exo.act({ do: "text", ref: "castle", old: "nine", new: now.slice(20) })).ok);
    await page.browser.wait("window.seen.length > 3");
    await page.putCaret("castle");
    const seen = await seenUntil(page.browser, now);
    const first = seen[1]?.eye ?? "";
    assert.ok(first.startsWith("The castle opens at ") && first.length < 200, `at first it showed: ${first}`);
    assert.ok((seen.at(-1)?.eye.length ?? 0) - (seen.at(-2)?.eye.length ?? 0) > 200, "all the rest at once");
    assert.equal(await page.browser.evaluate(`document.querySelector('.b[data-id="castle"] .txt').childNodes.length`), 1);
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

for (const when of ["held back until the page knows whose they are", "still coming"] as const)
  void it(`letters typed in a line while Exo's words there are ${when} stand beside all of Exo's, on both pages`, { skip }, async () => {
    const page = await openSurface([line("castle", "The castle opens at nine"), line("end", "Home")]);
    try {
      const bob = await page.another("Bob");
      const castle = page.part("castle", ".txt");
      await page.browser.wait(`${castle}.contentEditable === "plaintext-only"`);
      await watch(page.browser, "castle");
      const isHeld = when !== "still coming";
      // What the page asks about the change stays on its way.
      if (isHeld) await page.browser.evaluate(`{ const { send } = WebSocket.prototype; window.late = []; WebSocket.prototype.send = function (data) { if (/"since"/.test(new TextDecoder().decode(data))) window.late.push(() => { send.call(this, data); }); else send.call(this, data); }; }`);
      assert.ok((await page.exo.act({ do: "text", ref: "castle", old: "nine", new: `ten. ${PARAGRAPH}` })).ok);
      const now = `The castle opens at ten. ${PARAGRAPH}`;
      await page.browser.wait(isHeld ? `window.late.length > 0 && ${castle}.textContent.length > 0` : "window.seen.length > 3");
      const { eye } = (await page.browser.evaluate<readonly { eye: string }[]>("window.seen")).at(-1) ?? { eye: "" };
      assert.ok(eye.length < now.length, "not all is shown yet");
      await page.click(castle);
      await page.browser.wait(`document.activeElement === ${castle} && ${castle}.textContent === ${JSON.stringify(now)}`);
      await page.typeEach("abc");
      if (isHeld) await page.browser.evaluate("for (const go of window.late) go()");
      const all = (await page.caret()).slice("castle: ".length).replace("|", "");
      assert.equal(all.replace("abc", ""), now);
      for (const one of [page, bob]) await one.says("castle", all);
      await page.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], all); });
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });

void it("shared-page#acceptance-motion: with reduced motion the whole paragraph is there at once", { skip }, async () => {
  const page = await openSurface([line("end", "Home")]);
  try {
    await calm(page.browser);
    await watch(page.browser, "tram");
    assert.ok((await page.exo.act(line("tram", PARAGRAPH))).ok);
    assert.deepEqual((await seenUntil(page.browser, PARAGRAPH)).map(({ eye }) => eye), [PARAGRAPH]);
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});
