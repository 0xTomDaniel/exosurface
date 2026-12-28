// Letters typed right behind a word that another takes away meanwhile: Pi Roam answers that it has them, and leaves them out
// ("no half words"). They are not lost: the page offers them, once, on a real Pi Roam server.
import assert from "node:assert/strict";
import { it } from "node:test";
import { holdBack, letGo } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const OFFERED = `[...document.querySelectorAll('.refused[role="group"] .said')].map((one) => one.textContent)`;
const LINE = "The castle opens at nine";
const TYPED = "abc and lunch at two";

for (const who of ["Exo", "another person"] as const)
  void it(`a sentence typed right behind a word that ${who} replaces meanwhile is offered whole, once, and all see the same line`, { skip }, async () => {
    const surface = await openSurface([insert("castle", plain, { "": LINE })]);
    try {
      const bob = await surface.another("Bob");
      await surface.putCaret("castle");
      await holdBack(surface.browser);
      if (who === "Exo") assert.ok((await surface.exo.act({ do: "text", ref: "castle", old: "nine", new: "ten" })).ok);
      else {
        await bob.putCaret("castle");
        while ((await bob.caret()) !== "castle: The castle opens at |") await bob.press("Backspace");
        await bob.typeEach("ten");
      }
      const now = "The castle opens at ten";
      await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], now); });
      await surface.typeEach(TYPED);
      await letGo(surface.browser);
      await surface.browser.wait(`${OFFERED}.length > 0`);
      for (const one of [surface, bob]) await one.says("castle", now);
      // What is typed next goes in, and nothing is offered for it.
      await surface.putCaret("castle");
      await surface.typeEach(" sharp");
      for (const one of [surface, bob]) await one.says("castle", `${now} sharp`);
      await surface.saved((blocks) => { assert.equal(blocks.get("castle")?.words[""], `${now} sharp`); });
      assert.deepEqual(await surface.browser.evaluate(OFFERED), [TYPED]);
      assert.deepEqual(await bob.browser.evaluate(OFFERED), []);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });

void it("words typed in a field right behind a word that Exo replaces meanwhile are offered", { skip }, async () => {
  const surface = await openSurface([insert("note", { type: "input", text: true, value: { holds: "words", long: true } }, { "": "Note", value: "window" })]);
  try {
    const field = `document.querySelector('[data-words="note"] textarea')`;
    await surface.browser.wait(`${field}?.disabled === false`);
    await surface.browser.evaluate(`${field}.focus(); ${field}.setSelectionRange(6, 6)`);
    await holdBack(surface.browser);
    assert.ok((await surface.exo.act({ do: "text", ref: "note", slot: "value", old: "window", new: "aisle" })).ok);
    await surface.typeEach(TYPED);
    await letGo(surface.browser);
    await surface.browser.wait(`${OFFERED}.length > 0`);
    assert.deepEqual(await surface.browser.evaluate(OFFERED), [TYPED]);
    await surface.browser.wait(`${field}.value === "aisle"`);
    await surface.saved((blocks) => { assert.equal(blocks.get("note")?.words["value"], "aisle"); });
  } finally {
    await surface.close();
  }
});
