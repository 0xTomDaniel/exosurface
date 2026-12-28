// Bold, italics, code and links in the lines of a surface, in a real browser: drawn from the marks in the words where the cursor is
// not, plain letters where it is, and a press reaches the letter that was seen.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { looksOn } from "./looks-hands.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const LONG = "We meet **right behind the old station** at nine, then take the *slow train along the river* to the harbour and **walk up to the castle** before it rains";

for (const viewport of [WIDE, NARROW]) {
  const by = viewport.phone ? "tap" : "press";
  void it(`rule: at ${String(viewport.width)} a line shows its look, and a ${by} puts the cursor at the letter that is seen there`, { skip }, async () => {
    const surface = await openSurface([line("top", "Pack *all* of it"), line("b1", LONG), line("end", "Go **now**")], viewport);
    try {
      const looks = looksOn(surface, viewport);
      assert.equal(await looks.reads("b1"), LONG.replaceAll("*", ""));
      await surface.says("b1", LONG);
      assert.deepEqual(await looks.styles("b1"), ["bold: right behind the old station", "italic: slow train along the river", "bold: walk up to the castle"]);
      if (viewport.phone) assert.ok(await looks.rows("b1") > 2, "it wraps");
      const caret = (at: number) => `b1: ${LONG.slice(0, at)}|${LONG.slice(at)}`;
      const at = (words: string, more = 0) => LONG.indexOf(words) + more;
      // Before, in and after bold and italics, in each row.
      for (const letter of [at("meet"), at("right", 2), at("station", 3), at("at nine"), at("then"), at("slow", 1), at("river", 4), at("harbour", 3), at("castle", 5), at("rains", 2)]) {
        await surface.press("Escape");
        await looks.leave();
        await looks.pressAt("b1", letter);
        assert.equal(await surface.caret(), caret(letter), `the letter ${LONG.slice(letter, letter + 8)}`);
        assert.equal(await looks.reads("b1"), LONG, "with the cursor it shows its letters");
      }
      // Right after one on another line: for a phone the second of two.
      await looks.pressAfter("top");
      await looks.pressAt("b1", at("right", -3));
      assert.equal(await surface.caret(), caret(at("right", -3)));
      await looks.leave();
      await looks.pressAt("b1", at("station", 3));
      await surface.typeEach("xy");
      await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], LONG.replace("station", "staxytion")); });
      // Beyond the last letter is behind its marks.
      await looks.pressAfter("end");
      await surface.typeEach("!");
      await surface.says("end", "Go **now**!");
      await looks.until("b1", LONG.replace("station", "staxytion").replaceAll("*", ""));
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

  void it(`rule: at ${String(viewport.width)} two presses pick the word that is seen there, also where the line before got shorter`, { skip }, async () => {
    const surface = await openSurface([line("b0", LONG), line("b1", LONG), line("b2", LONG)], viewport);
    try {
      const looks = looksOn(surface, viewport);
      for (const [ref, atOnce] of [["b2", true], ["b1", false]] as const) {
        await surface.putCaret("b0", 0);
        await looks.pressAt(ref, LONG.indexOf("castle") + 2, 2, { atOnce });
        assert.deepEqual([await looks.selected(), (await surface.caret()).slice(0, 2)], ["castle", ref]);
      }
      await surface.type("tower");
      await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], LONG.replace("castle", "tower")); });
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
}

void it("rule: a drag over a drawn line selects what it goes over, and arrows go into one from above and below", { skip }, async () => {
  const surface = await openSurface([line("a", "Pack all the bags"), line("b", "Take **both** keys"), line("c", "Go home now")]);
  try {
    const looks = looksOn(surface, WIDE);
    await looks.drag("b", 9, "b", 16); // From the t of both to the y of keys.
    assert.equal(await looks.selected(), "th** ke");
    await surface.press("Backspace");
    await surface.saved((blocks) => { assert.equal(blocks.get("b")?.words[""], "Take **boys"); });
    await surface.exo.act({ do: "text", ref: "b", old: "**boys", new: "**both** keys" });
    await surface.says("b", "Take **both** keys");
    await surface.putCaret("a", 6);
    await surface.press("ArrowDown");
    assert.equal(await surface.caret(), "b: Take **|both** keys", "beside the two stars, not between them");
    assert.equal(await looks.reads("b"), "Take **both** keys");
    await surface.putCaret("c", 9);
    await looks.until("b", "Take both keys");
    await surface.press("ArrowUp");
    assert.equal(await surface.caret(), "b: Take **bo|th** keys");
    await looks.shiftArrow("ArrowRight");
    await looks.shiftArrow("ArrowRight");
    assert.equal(await looks.selected(), "th");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
