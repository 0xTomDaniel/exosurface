// Exo's words appear as if typed, on the page of a real Pi Roam server: Exo's client writes, and a person watches.
import assert from "node:assert/strict";
import { it } from "node:test";
import { holdBackAfter, letGo, NARROW, WIDE } from "../demo/surface-page.ts";
import { drawing, insert, plain, rowOf, table } from "./every-kind.ts";
import { inNextRound } from "./keeping-hands.ts";
import { oneServer, skip } from "./one-server.ts";
import { calm, seenOf, seenUntil, watch } from "./words-seen.ts";

const openSurface = await oneServer();
const PARAGRAPH = "The tram goes up the hill to the castle every ten minutes, and the view is best in the evening. ".repeat(9).trim();
const WIDTHS = [["390", NARROW], ["1100", WIDE]] as const;
const line = (ref: string, words: string) => insert(ref, plain, { "": words });

for (const [where, viewport] of WIDTHS)
  void it(`shared-page#acceptance-words-play: a new paragraph comes as if typed, within two seconds, is there whole for all but the eye, and has Exo's cursor at its last letter, ${where} wide`, { skip }, async () => {
    const page = await openSurface([line("sat", "Saturday"), line("end", "Home")], viewport);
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

for (const [where, viewport] of WIDTHS)
  void it(`rule: Exo's words in a new step, a new row of a table and a line with a priority come as if typed too, with its cursor at the last letter, ${where} wide`, { skip }, async () => {
    const tram = line("tram", "Tram");
    const page = await openSurface([tram, drawing("day", "timeline", [{ id: "how", holds: "words" }], "The day"), rowOf("day", "first", "Wake", {}, { "cell:how": "" }), ...table("costs")], viewport);
    try {
      assert.ok((await page.exo.act({ do: "priority", ref: "tram", priority: "high" })).ok);
      await page.browser.wait(`${page.part("tram", ".pri")} !== null`);
      const words = PARAGRAPH.slice(0, 400);
      for (const [ref, from, act] of [
        ["step", "", rowOf("day", "step", words, {}, { "cell:how": "" })],
        ["row", "", rowOf("costs", "row", words, {}, { "cell:who": "" })],
        ["tram", "T", { do: "text", ref: "tram", old: "Tram", new: words }],
      ] as const) {
        await watch(page.browser, ref);
        assert.ok((await page.exo.act(act)).ok);
        const seen = (await seenUntil(page.browser, words)).filter(({ all }) => all === words);
        const coming = seen.filter(({ eye }) => eye !== "" && eye !== words);
        assert.ok(coming.length > 5, `${ref} came in ${String(coming.length)} steps`);
        assert.ok(coming.every(({ eye }) => words.startsWith(eye) && eye.startsWith(from)));
        const astray = coming.filter(({ off }) => off === null || off[0] < 0 || off[0] > 2 || Math.abs(off[1]) > 1);
        assert.deepEqual(astray.map(({ eye, off }) => [eye.length, off]), [], `Exo's cursor in ${ref}`);
      }
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });

for (const [what, ref, old, kept] of [["a column's title that Exo changes comes as if typed from the first letter that differs", "left", "ning", "Mor"], ["a title that Exo gives a column without one comes as if typed", "right", "", ""]] as const)
  void it(`rule: ${what}, and has its mark`, { skip }, async () => {
    const column = (one: string, title: string) => insert(one, { type: "group", text: true, value: { as: "stack" } }, { "": title }, "set");
    const page = await openSurface([insert("set", { type: "group", text: false, value: { as: "columns" } }, {}), column("left", "Morning"), insert("p", plain, { "": "Water the plants" }, "left"), column("right", ""), insert("r", plain, { "": "Take the lamp" }, "right")]);
    try {
      // Words that come just as a text opens are there at once, in any line: so not before the last line's is open.
      await page.browser.wait(`document.querySelector('.b[data-id="r"] .txt').contentEditable === "plaintext-only"`);
      await watch(page.browser, ref);
      const words = `${kept}${PARAGRAPH}`;
      await inNextRound(page, { do: "text", ref, old, new: PARAGRAPH });
      const coming = (await seenUntil(page.browser, words)).filter(({ eye, all }) => all === words && eye !== words);
      assert.ok(coming.length > 5, `it came in ${String(coming.length)} steps`);
      assert.ok(coming.every(({ eye }) => words.startsWith(eye) && eye.startsWith(kept)));
      await page.browser.wait(`document.querySelector('.col > .b[data-id="${ref}"].add [aria-label^="Change back: "]')?.checkVisibility() === true`);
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
    assert.deepEqual(page.errors(), []);
  } finally {
    await page.close();
  }
});

const HELD = "held back, as the page does not know yet whose they are,";
for (const [when, how] of [["still coming", "click"], [HELD, "click"], [HELD, "tap"]] as const)
  void it(`letters typed after a ${how} on a line while Exo's words there are ${when} stand beside all of Exo's, on both pages`, { skip }, async () => {
    const isHeld = when === HELD;
    const page = await openSurface([line("castle", "The castle opens at nine"), line("end", "Home")], ...(how === "tap" ? [NARROW] : []));
    try {
      const bob = await page.another("Bob");
      const castle = page.part("castle", ".txt");
      await page.browser.wait(`${castle}.contentEditable === "plaintext-only"`);
      await watch(page.browser, "castle");
      // A few words: see `holdBackAfter`.
      const words = isHeld ? "ten. The tram is free." : `ten. ${PARAGRAPH}`;
      // Exo's words come to the page, and its question whose they are does not go out.
      if (isHeld) await holdBackAfter(page.browser, "The tram");
      assert.ok((await page.exo.act({ do: "text", ref: "castle", old: "nine", new: words })).ok);
      const now = `The castle opens at ${words}`;
      if (isHeld) {
        await page.browser.wait("window.letGo");
        await bob.says("castle", now);
        assert.equal(await page.browser.evaluate(seenOf("castle")), "The castle opens at nine");
      } else await page.browser.wait("window.seen.length > 3");
      assert.notEqual(await page.browser.evaluate(seenOf("castle")), now, "not all is shown yet");
      await page[how](castle);
      await page.browser.wait(`(${seenOf("castle")}) === ${JSON.stringify(now)}`);
      assert.match(await page.caret(), /^castle: /, "in the line that was pressed");
      const [before = "", after = ""] = (await page.caret()).slice("castle: ".length).split("|");
      assert.equal(before + after, now);
      assert.notEqual(before, "", "where it was pressed, not at its start");
      await page.typeEach("abc");
      if (isHeld) await letGo(page.browser);
      const all = `${before}abc${after}`;
      assert.equal(await page.caret(), `castle: ${before}abc|${after}`);
      for (const one of [page, bob]) await one.says("castle", all);
      await page.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], all); });
      for (const one of [page, bob]) await one.says("castle", all);
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  });

for (const [where, viewport] of WIDTHS)
  void it(`a press just above a line whose words are still coming puts the cursor at the letter below the pointer, ${where} wide`, { skip }, async () => {
    const page = await openSurface([line("castle", "The castle opens at nine"), line("end", "Home")], viewport);
    try {
      const castle = page.part("castle", ".txt");
      await page.browser.wait(`${castle}.contentEditable === "plaintext-only"`);
      await watch(page.browser, "castle");
      assert.ok((await page.exo.act({ do: "text", ref: "castle", old: "nine", new: `ten. ${PARAGRAPH}` })).ok);
      // Its first row is full by then.
      await page.browser.wait("window.seen.at(-1).eye.length > 200");
      const at = await page.browser.evaluate<{ x: number; y: number }>(`(() => { const { left, width, top } = ${castle}.getBoundingClientRect(); return { x: left + width / 2, y: top - 4 }; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await page.browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
      const coming = await page.browser.evaluate<number>("window.seen.filter(({ eye, all }) => eye !== all).at(-1).eye.length");
      const now = `The castle opens at ten. ${PARAGRAPH}`;
      assert.ok(coming < now.length - 100, `they were still coming: ${String(coming)}`);
      await page.browser.wait(`document.activeElement === ${castle} && (${seenOf("castle")}) === ${JSON.stringify(now)}`);
      const caret = await page.browser.evaluate<{ x: number; y: number }>(`(({ left, top }) => ({ x: left, y: top - ${castle}.getBoundingClientRect().top }))(getSelection().getRangeAt(0).getBoundingClientRect())`);
      // On a phone the page scrolls to the line that is typed in.
      assert.ok(Math.abs(caret.x - at.x) < 12 && caret.y >= 0 && caret.y < 12, `pressed at ${JSON.stringify(at)}, the cursor is at ${JSON.stringify(caret)} from the line's top`);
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
