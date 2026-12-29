// Headings of every level and small print look like what they are, wherever they stand on a surface: by what the browser draws.
import assert from "node:assert/strict";
import { it } from "node:test";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { looksOn } from "./looks-hands.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
const LEVELS = [1, 2, 3, 4, 5] as const;
const group = (ref: string, as: "columns" | "stack" | "card" | "tabs" | "tab", parent: string | null = null) =>
  insert(ref, { type: "group", text: as !== "columns" && as !== "tabs", value: { as } } as BlockBody, as === "columns" || as === "tabs" ? {} : { "": as === "stack" ? "" : "Day" }, parent);
/** One of each in that place. */
const each = (at: string, parent: string | null): Insert[] => [
  ...LEVELS.map((level) => insert(`${at}-${String(level)}`, { type: "text", text: true, value: { as: "heading", level } }, { "": `Part ${String(level)}` }, parent)),
  insert(`${at}-text`, plain, { "": "Pack **warm** socks" }, parent),
  insert(`${at}-small`, { type: "text", text: true, value: { as: "caption" } }, { "": "Prices **of May**" }, parent),
];
const PLACES: readonly Insert[] = [
  ...each("page", null),
  group("cols", "columns"), group("left", "stack", "cols"), group("right", "stack", "cols"), insert("near", plain, { "": "Beside" }, "right"), ...each("column", "left"),
  group("card", "card"), ...each("card", "card"),
  group("tabs", "tabs"), group("tab", "tab", "tabs"), ...each("tab", "tab"),
  insert("fold", { type: "group", text: true, value: { as: "toggle", open: true } }, { "": "More" }), ...each("fold", "fold"),
];

for (const viewport of [WIDE, NARROW])
  void it(`rule: at ${String(viewport.width)} each level of a heading is smaller than the one above and no body text, and small print is small and quiet, on the page, in a column, a card, a tab and a fold`, { skip }, async () => {
    const surface = await openSurface(PLACES, viewport);
    try {
      const { browser } = surface;
      for (const scheme of ["light", "dark"] as const) {
        await browser.colorScheme(scheme);
        for (const at of ["page", "column", "card", "tab", "fold"]) {
          const drawn = await browser.evaluate<Readonly<Record<string, { readonly size: number; readonly weight: number; readonly color: string }>>>(`Object.fromEntries(${JSON.stringify([...LEVELS, "text"])}.map((one) => {
            const { fontSize, fontWeight, color } = getComputedStyle(document.querySelector('.b[data-id="${at}-' + one + '"] .txt'));
            return [one, { size: parseFloat(fontSize), weight: Number(fontWeight), color }];
          }))`);
          const small = await browser.evaluate<{ readonly size: number; readonly color: string }>(`(() => {
            const texts = document.createTreeWalker(document.querySelector(${JSON.stringify(at === "page" ? ".sheet" : at === "column" ? '[data-id="left"]' : `.b[data-id="${at === "tab" ? "tabs" : at}"]`)}), NodeFilter.SHOW_TEXT, (one) => one.data === "Prices " && one.parentElement.checkVisibility() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP);
            const { fontSize, color } = getComputedStyle(texts.nextNode().parentElement);
            return { size: parseFloat(fontSize), color };
          })()`);
          const where = `${at}, ${scheme}: ${JSON.stringify({ ...drawn, small })}`;
          const [text, ...levels] = [drawn["text"], ...LEVELS.map((level) => drawn[level])];
          assert.ok(text?.weight === 400, where);
          assert.ok(levels.every((one, n) => one && one.weight >= 600 && one.size < (levels[n - 1]?.size ?? Infinity)), where);
          assert.ok(small.size < text.size && small.color !== text.color, where);
        }
      }
      const names = await surface.browser.evaluate<readonly string[]>(`${JSON.stringify(LEVELS)}.map((level) => document.querySelector('.b[data-id="page-' + level + '"] .txt').ariaLabel)`);
      assert.deepEqual(names, ["Big heading", "Heading", "Heading", "Heading", "Heading"], "as a screen reader is told");
      const looks = looksOn(surface, viewport);
      assert.deepEqual([await looks.styles("page-small"), await looks.reads("page-small")], [["bold: of May"], "Prices of May"]);
      await surface.putCaret("page-small", 6);
      await surface.typeEach(" all");
      await surface.saved((blocks) => { assert.deepEqual([blocks.get("page-small")?.words[""], blocks.get("page-small")?.value], ["Prices all **of May**", { as: "caption" }]); });
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  });
