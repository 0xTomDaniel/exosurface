// The colours BB gives a table's row, its marked column and a bar, on a page that was imported, in a real browser: read from what is
// drawn, on a light and a dark page, wide and narrow.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { translated } from "../import-bb/blocks.ts";
import { oneServer, skip } from "./one-server.ts";

const openSurface = await oneServer();
type Colour = readonly [number, number, number];
/** As BB's theme has them. */
const TONES = { risk: [194, 65, 79], good: [28, 140, 128], caution: [185, 119, 14] } as const satisfies Record<string, Colour>;
const { inserts } = translated({ from: "Home/colours", name: "Colours", data: {}, nodes: [
  { id: "root", component: "Column", children: ["table", "bars"] },
  { id: "table", component: "Table", columns: ["Item", "Cost"], highlightColumn: 1, rows: [
    { cells: ["risk", "420"], tone: "risk" }, { cells: ["good", "7"], tone: "good" }, { cells: ["caution", "8"], tone: "caution" }, { cells: ["neutral", "8"], tone: "neutral" }, { cells: ["accent", "9"], tone: "accent" }, { cells: ["none", "10"] },
  ] },
  { id: "bars", component: "Chart", kind: "bar", points: [{ label: "risk", value: 9, tone: "risk" }, { label: "good", value: 9, tone: "good" }, { label: "caution", value: 9, tone: "caution" }, { label: "neutral", value: 9, tone: "neutral" }, { label: "accent", value: 9, tone: "accent" }, { label: "none", value: 9 }] },
] });

for (const width of [1100, 390])
  for (const [scheme, page, marked, neutral, accentBar, plainBar] of [
    // The marked column: 7 parts of BB's accent in 100, on the page's ground. The neutral tone and a bar without a tone have the page's own
    // colours, an accent bar that of an accent row's edge, light and dark.
    ["light", [255, 255, 255], [240, 244, 254], [99, 99, 107], [62, 95, 216], [31, 111, 235]],
    ["dark", [22, 22, 24], [25, 27, 36], [165, 165, 175], [62, 95, 216], [108, 168, 255]],
  ] as const satisfies readonly (readonly [string, Colour, Colour, Colour, Colour, Colour])[])
    void it(`a table's row, its marked column and a bar are drawn in their colours, ${scheme}, ${String(width)} wide`, { skip }, async (t) => {
      // So high that all of it stands clear of Exo's circle at the foot, whose shadow would darken what it lies on.
      const viewport: Viewport = { width, height: 1400, phone: width === 390 };
      const ann = await openSurface(inserts, viewport);
      t.after(() => ann.close());
      const { browser } = ann;
      await browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: scheme }] });
      const part = (kind: string, name: string, inside: string) => `[...document.querySelectorAll('.b[data-type=${kind}]')].find((one) => one.querySelector(".txt").textContent === "${name}")?.${inside}`;
      await browser.wait(`${part("bar", "none", `querySelector(".track i")`)}?.getBoundingClientRect().width > 9 && ${part("row", "none", "cells[1]")}`);
      const clear = await browser.evaluate<number>(`document.querySelector(".exo-circle").getBoundingClientRect().top - ${part("bar", "none", `querySelector(".track i")`)}.getBoundingClientRect().bottom`);
      assert.ok(clear > 100, `the last bar is ${String(clear)} pixels above Exo's circle, in its shadow`);
      /** The colour on the screen, so far into the part from its left and halfway down, or above its lower edge. */
      const drawn = async (element: string, right: number, up?: number): Promise<Colour> => {
        const at = await browser.evaluate<{ readonly x: number; readonly y: number }>(`(() => { const { left, top, bottom } = (${element}).getBoundingClientRect(); return { x: Math.floor(left) + ${String(right)}, y: Math.floor(${up === undefined ? "(top + bottom) / 2" : `bottom - ${String(up)}`}) }; })()`);
        const { data } = (await browser.call("Page.captureScreenshot", { format: "png", clip: { ...at, width: 1, height: 1, scale: 1 } })) as { readonly data: string };
        return browser.evaluate(`(async () => { const image = await createImageBitmap(new Blob([Uint8Array.from(atob("${data}"), (one) => one.charCodeAt(0))])); const on = new OffscreenCanvas(1, 1).getContext("2d"); on.drawImage(image, 0, 0); return [...on.getImageData(0, 0, 1, 1).data].slice(0, 3); })()`);
      };
      const seen: Record<string, Colour> = {};
      const wanted: Record<string, Colour> = {};
      const look = async (what: string, want: Colour, element: string, right: number, up?: number) => {
        [seen[what], wanted[what]] = [await drawn(element, right, up), want];
      };
      for (const [name, edge] of Object.entries({ ...TONES, neutral, accent: [62, 95, 216], none: page } as const)) {
        await look(`the edge of the row ${name}`, edge, part("row", name, "cells[0]"), 1);
        await look(`the marked column in the row ${name}`, marked, part("row", name, "cells[1]"), 3, 4);
        await look(`beside the marked column in the row ${name}`, page, part("row", name, "cells[0]"), 6, 4);
      }
      await look("the marked column's name", marked, `document.querySelector(".sheet thead").rows[0].cells[1]`, 3, 4);
      for (const [name, bar] of Object.entries({ ...TONES, neutral, accent: accentBar, none: plainBar } as const)) await look(`the bar ${name}`, bar, part("bar", name, `querySelector(".track i")`), 9);
      const off = Object.keys(wanted).filter((what) => wanted[what]?.some((one, at) => Math.abs(one - (seen[what]?.[at] ?? -9)) > 2));
      assert.deepEqual(off.map((what) => `${what}: ${String(seen[what])}, not ${String(wanted[what])}`), []);
      assert.deepEqual(ann.errors(), []);
    });
