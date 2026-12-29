// Every block with words has its comment button on a surface in Pi Roam, in real browsers: also one that Exo or A2UI draws whole,
// and a drawing inside a card or a toggle.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain, table } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const group = (ref: string, value: object, words: string) => insert(ref, { type: "group", text: true, value } as BlockBody, { "": words });
const under = (ref: string, parent: string, body: BlockBody, words: Record<string, string>) => insert(ref, body, words, parent);
const slider: BlockBody = { type: "input", text: true, value: { holds: "number", value: 3, unit: "nights", slider: { min: 0, max: 10 } } };
const choice: BlockBody = { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } };

void it("a slider, a button, a card, a toggle and the drawings in them have a comment button; a caption in a card is typed", { skip }, async () => {
  const surface = await openSurface([
    insert("stay", slider, { "": "Stay" }), insert("nameless", slider, { "": "" }),
    insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "default" } }, { "": "Book it" }),
    insert("line", { type: "group", text: false, value: { as: "divider" } }, {}),
    group("card", { as: "card" }, "Journey"),
    under("way", "card", { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }),
    under("meal", "card", choice, { "": "Meal" }), under("fish", "meal", { type: "option", text: true, value: { sends: "fish" } }, { "": "Fish" }),
    under("held", "card", slider, { "": "Sure" }),
    group("more", { as: "toggle", open: true }, "More"),
    ...table("costs").map((one) => (one.block.ref === "costs" ? { ...one, parent: "more" } : one)),
    group("sample", { as: "card", example: true }, "Sample"), under("drawn", "sample", plain, { "": "Only drawn" }),
  ]);
  try {
    const { browser } = surface;
    const bob = await surface.another("Bob");
    const mark = (ref: string) => `document.querySelector('.b[data-id="${ref}"]')?.querySelector(":scope > .ln .cm")`;
    for (const [ref, words] of Object.entries({ stay: "Stay", go: "Book it", card: "Journey", way: "The way", meal: "Meal", held: "Sure", more: "More", costs: "Costs", sample: "Sample" }))
      await browser.wait(`${mark(ref)}?.checkVisibility() && ${mark(ref)}.getAttribute("aria-label") === "Comment on ${words}"`);
    for (const ref of ["nameless", "line"]) assert.equal(await browser.evaluate(`${mark(ref)}?.checkVisibility() ?? false`), false, ref);
    assert.equal((await surface.words()).split("Journey").length, 2, "its name is shown once");

    await surface.putCaret("way", 4);
    await surface.typeEach("quick ");
    await bob.says("way", "The quick way");
    await bob.shows("airport");
    await browser.wait(`${mark("way")}.getAttribute("aria-label") === "Comment on The quick way"`);

    await browser.evaluate(`${mark("card")}.click()`);
    await browser.wait(`document.activeElement === document.querySelector(".asking .box:not([hidden]) textarea")`);
    await surface.typeEach("Which one?");
    await surface.press("Enter");
    await bob.browser.wait(`document.querySelector('.b[data-id="card"]').querySelector(":scope > .ln .bub")?.textContent.startsWith("1")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
