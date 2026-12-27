// The demo behind demo/surface. Each step prints what it saw and checks it; any failed check exits non-zero.
//   open   the surface opens on its live document with one of every kind, at 1100 and at 390 pixels wide, and shows Exo's next
//          change by itself. Pictures go to $QC_SCREENSHOTS where it is set, else to a temporary folder it names.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { everyKind } from "../test/every-kind.ts";
import { NARROW, openSurface, WIDE } from "./surface-page.ts";

async function open(): Promise<void> {
  const pictures = process.env["QC_SCREENSHOTS"] ?? mkdtempSync(join(tmpdir(), "exosurface-surface-"));
  for (const viewport of [WIDE, NARROW]) {
    const surface = await openSurface(everyKind("a"), viewport);
    try {
      const { browser } = surface.page;
      const lines = await surface.lines();
      console.log(`${String(viewport.width)} pixels wide, the page shows: ${lines.map(({ type, words }) => (words ? `${type} "${words}"` : type)).join(", ")}`);
      assert.ok((await browser.evaluate<number>("document.documentElement.scrollWidth - innerWidth")) <= 0, "nothing wider than the page");
      // The whole page in one picture.
      await browser.size({ ...viewport, height: 1500 });
      for (const colors of ["light", "dark"] as const) {
        await browser.colorScheme(colors);
        await browser.screenshot(join(pictures, `surface-${String(viewport.width)}-${colors}.png`));
      }
      assert.ok((await surface.exo.act({ do: "text", ref: "a-line", old: "bags", new: "lunch" })).ok);
      await surface.upToDate();
      const line = (await surface.lines()).find(({ ref }) => ref === "a-line");
      console.log(`Exo changes a line; the open page shows: "${line?.words ?? ""}"`);
      assert.equal(line?.words, "Pack lunch");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  }
  console.log(`pictures: ${pictures}`);
  console.log("ok: every kind of the live document, in today's look, at both widths");
}

const STEPS: Readonly<Record<string, () => Promise<void>>> = { open };
const step = STEPS[process.argv[2] ?? ""];
if (step === undefined) {
  console.error(`surface: one of ${Object.keys(STEPS).join(", ")}`);
  process.exitCode = 2;
} else if (process.env["CHROMIUM_BIN"]) await step();
else {
  console.error("surface: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
}
