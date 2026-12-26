// shared-page#acceptance-too-large, the part Exo's catalog decides: a Roam surface has no limit on sizes, BB keeps its own.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { drawnWhole, exoAt, LETTERS, LONG_PAGE, openRoam, refusedByBB, tablePage } from "../demo/long-page.ts";
import { newSurface, personAt, startServer } from "./support.ts";

void it("takes a table, a cell, steps and names of any size, and still checks what is no size; BB refuses as before", async () => {
  const server = await startServer();
  try {
    const ann = await personAt(server, "Ann");
    const empty = async () => exoAt(server, await newSurface(server, ann));
    const exo = await empty();
    assert.equal((await exo.draw(LONG_PAGE)).revision, 1);
    const kept = await exo.kept();
    const cell = await empty();
    await cell.draw(tablePage(14, "word", LETTERS));
    const no = (why: string) => `Page message 1 is not valid A2UI 1.0 for Exo's catalog: ${why}. Nothing was changed.`;
    assert.deepEqual(["rows", "steps", "bars"].map((ref) => refusedByBB(kept.get(ref))), [
      no("Table rows/rows must NOT have more than 14 items"),
      no("Timeline steps/items must NOT have more than 12 items"),
      no("Chart bars/points/1/label must NOT have fewer than 1 characters"),
    ]);
    assert.equal(refusedByBB((await cell.kept()).get("rows")), no("Table rows/rows/13/cells/2 must NOT have more than 200 characters"));

    const page = (block: string) => `- region "Page" [ref=page]:\n${block}`;
    for (const [block, why] of [
      ['  - table [ref=t]:\n    - row [header]: A | B\n    - row: 1 | 2 | 3', /Table rows must match columns/],
      ['  - table [ref=t] [highlight=2]:\n    - row [header]: A | B\n    - row: 1 | 2', /Table highlight outside columns/],
      ['  - figure [ref=c] [chart=bar] [max=1]:\n    - row: A | 2', /Chart value exceeds declared max/],
    ] as const)
      await assert.rejects((await empty()).draw(page(block)), why);
  } finally {
    await server.close(context);
  }
});

void it("draws all of it in Pi Roam, as one table", { skip: BROWSER_SKIP }, async () => {
  const roam = await openRoam();
  try {
    await drawnWhole(roam);
  } finally {
    await roam.close();
  }
});
