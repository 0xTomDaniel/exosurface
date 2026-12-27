// A surface opened in Pi Roam, in a real browser: its live document in today's look, and every size of it drawn whole.
import assert from "node:assert/strict";
import { it } from "node:test";
import { longTable, openSurface } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { everyKind, insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("draws every kind of block of the live document, in today's look, and follows Exo's next change", { skip }, async () => {
  const surface = await openSurface(everyKind("a"));
  try {
    const { browser } = surface.page;
    const lines = new Map((await surface.lines()).map((line) => [line.ref, line]));
    assert.deepEqual(
      ["a-heading", "a-callout", "a-line", "a-bullet", "a-divider", "a-table", "a-seats"].map((ref) => [lines.get(ref)?.type, lines.get(ref)?.words]),
      [["h1", "Our trip"], ["callout", "Bring cash"], ["text", "Pack bags"], ["bullet", "Lock the door"], ["divider", ""], ["view", "Costs"], ["amount", "Seats"]],
    );
    assert.deepEqual(["a-heading", "a-line", "a-table"].map((ref) => lines.get(ref)?.size), ["30px", "16px", "18px"], "the sizes of today's page");
    await surface.shows("window seat"); // Its editor opens after the page is drawn.
    const words = await surface.words();
    for (const said of ["Flights", "Who pays", "$1,200", "about 40", "Day 1", "More", "Note", "Fish", "Rice", "Book it", "The way", "airport"]) assert.ok(words.includes(said), `${said} in: ${words}`);
    assert.ok((await browser.evaluate<number>(`document.documentElement.scrollWidth - innerWidth`)) <= 0, "nothing wider than the page");

    const { exo } = surface;
    const title = () => browser.evaluate<string>(`(({ offsetHeight, innerText }) => offsetHeight > 0 ? innerText : "not to be seen")(document.querySelector('[data-id="a-callout"] .exo-callout-title') ?? {})`);
    assert.equal(await title(), "Mind", "a callout's title");
    assert.ok((await exo.act({ do: "text", ref: "a-callout", slot: "title", old: "Mind", new: "Mind this" })).ok);
    await surface.shows("Mind this");
    assert.equal(await title(), "Mind this");
    assert.ok((await exo.act({ do: "text", ref: "a-line", old: "bags", new: "lunch" }, { do: "remove", ref: "a-callout" })).ok);
    await surface.upToDate();
    assert.deepEqual((await surface.lines()).filter(({ ref }) => ["a-line", "a-callout"].includes(ref)).map(({ ref, words }) => [ref, words]), [["a-line", "Pack lunch"]]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("draws what a card and an open toggle hold once, a diagram in a card as outside one, and a slider", { skip }, async () => {
  const group = (value: Extract<BlockBody, { type: "group" }>["value"]): BlockBody => ({ type: "group", text: true, value }) as BlockBody;
  const surface = await openSurface([
    insert("card", group({ as: "card" }), { "": "Hotel" }),
    insert("in-card", plain, { "": "Near the river" }, "card"),
    insert("way", { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }, "card"),
    insert("toggle", group({ as: "toggle", open: true }), { "": "Rules" }),
    insert("in-toggle", plain, { "": "Quiet after ten" }, "toggle"),
    insert("slider", { type: "input", text: true, value: { holds: "number", value: 3, unit: "", slider: { min: 0, max: 10 } } }, { "": "Nights" }),
  ]);
  try {
    const words = await surface.words();
    for (const said of ["Hotel", "Near the river", "Rules", "Quiet after ten", "Nights", "The way"]) assert.equal(words.split(said).length, 2, `${said}, once, in: ${words}`);
    assert.equal(await surface.page.browser.evaluate(`document.querySelectorAll(".sheet .sk").length`), 0);
    await surface.shows("airport");
    // Its source stands there until it is drawn.
    await surface.page.browser.wait(`!document.querySelector(".sheet").innerText.includes("graph LR")`);
    await surface.page.browser.wait(`document.querySelector('[data-id="slider"] input[type=range]').matches(":enabled")`);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("draws a table of 200 rows and a cell of 3,000 letters whole", { skip }, async () => {
  const letters = "long ".repeat(600).trim();
  const surface = await openSurface(longTable(200, letters));
  try {
    const rows = await surface.page.browser.evaluate<readonly string[]>(
      `[...document.querySelectorAll('[data-id="long"] table tr')].filter((row) => row.getBoundingClientRect().height > 0).map((row) => row.innerText)`,
    );
    assert.equal(rows.length, 201, "the names and 200 rows");
    assert.ok(rows[200]?.includes(letters), "the last cell to its last letter");
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
