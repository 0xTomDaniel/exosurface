// The demo behind demo/long-table: it prints what it saw and checks it, and any failed check exits non-zero.
import assert from "node:assert/strict";
import { drawnWhole, LONG_PAGE, openRoam, refusedByBB, tablePage, type Took } from "./long-page.ts";

const SAMPLES = 5;
const middle = (values: readonly number[]) => Math.round([...values].sort((one, two) => one - two)[Math.floor(values.length / 2)] ?? NaN);
const said = (took: readonly Took[]) =>
  `${String(middle(took.map(({ shown }) => shown)))} ms, of which the page worked ${String(middle(took.map(({ worked }) => worked)))} ms`;

async function demo(): Promise<void> {
  const roam = await openRoam();
  try {
    const { tables, rows, longCell, steps, bars } = await drawnWhole(roam);
    console.log(`Pi Roam draws: ${String(tables)} table, ${String(rows.length)} rows, a cell of ${String(longCell.length)} letters`);
    console.log(`Pi Roam draws: ${String(steps.length)} steps, the 30th as "${steps[29] ?? ""}" (time|name|detail), and the bars ${bars.join(", ")}`);
    const { exo } = await roam.emptySurface();
    await exo.draw(LONG_PAGE);
    const kept = await exo.kept();
    for (const ref of ["rows", "steps", "bars"]) {
      const refusal = refusedByBB(kept.get(ref));
      console.log(`BB's check of the same ${ref}: ${refusal ?? "taken"}`);
      assert.ok(refusal !== null, "BB keeps its limits");
    }
    for (const rowCount of [14, 200]) {
      const first: Took[] = [];
      const letter: Took[] = [];
      for (let n = 0; n < SAMPLES; n += 1) {
        const surface = await roam.emptySurface();
        first.push(await surface.draw(tablePage(rowCount)));
        letter.push(await surface.change(tablePage(rowCount, "words"), "words"));
      }
      console.log(`${String(rowCount)} rows, first draw: ${said(first)}`);
      console.log(`${String(rowCount)} rows, one letter more: ${said(letter)}`);
    }
  } finally {
    await roam.close();
  }
  console.log(`ok: all of it drawn, as one table; times are the middle of ${String(SAMPLES)}, each in a new document, from Exo's change to its painting`);
}

if (process.env["CHROMIUM_BIN"]) await demo();
else {
  console.error("long-table: no headless Chromium shell in PLAYWRIGHT_BROWSERS_PATH");
  process.exitCode = 77;
}
