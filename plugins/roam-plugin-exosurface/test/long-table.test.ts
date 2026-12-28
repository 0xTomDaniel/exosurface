// shared-page#acceptance-too-large, the part Exo's tools and the saved surface decide: a Roam surface has no limit on sizes,
// BB keeps its own. That a page draws all of it waits for the editor (#436).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { checkPageMessages } from "../../bb-plugin-exosurface/src/page-schema.ts";
import { SurfaceActs } from "../contract.ts";
import { exoOf, newSurface, personAt, startServer } from "./support.ts";

const LETTERS = "abcdefgh ".repeat(556).slice(0, 5_000);
const count = (length: number) => Array.from({ length }, (_, n) => n + 1);
const items = (ref: string, value: object, words: Record<string, string>) => ({ ref, type: "items", value, parent: null, words: { "": ref, names: "Name", ...words } });
const item = (parent: string, n: number, fields: object, words: Record<string, string>) =>
  ({ ref: `${parent}-${String(n)}`, type: "item", value: { fields }, parent, words });

/** 200 rows, a cell of 5,000 letters, 60 steps, and no name for step 30 nor for the second bar. */
const BLOCKS = [
  items("rows", { show: "table", fields: [{ id: "word", holds: "words" }, { id: "note", holds: "words" }] }, { "field:word": "Word", "field:note": "Note" }),
  ...count(200).map((n) => item("rows", n, {}, { "": `Row ${String(n)}`, "cell:word": "word", "cell:note": n === 200 ? LETTERS : `note ${String(n)}` })),
  items("steps", { show: "timeline", fields: [{ id: "when", holds: "time" }] }, { "field:when": "When" }),
  ...count(60).map((n) => item("steps", n, { when: { time: `Day ${String(n)}` } }, { "": n === 30 ? "" : `Step ${String(n)}` })),
  items("bars", { show: "bars", fields: [{ id: "size", holds: "number" }] }, { "field:size": "Size" }),
  ...count(2).map((n) => item("bars", n, { size: { number: n, unit: "" } }, { "": n === 1 ? "First" : "" })),
];

void it("takes a table, a cell, steps and names of any size from Exo in one change, and gives them back whole after a restart", async () => {
  let server = await startServer();
  try {
    const session = await newSurface(server, await personAt(server, "Ann"));
    const exo = async () => (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    assert.deepEqual(await (await exo()).insert({ id: "long", round: 1, asked: { revision: 0, blocks: BLOCKS } as never }, context), { revision: 1 });
    server = await server.restart(context);
    const { read } = await exo();
    const parts = [await read({}, context)];
    for (let next = parts[0]?.next ?? null; next !== null; next = parts.at(-1)?.next ?? null) parts.push(await read({ after: next }, context));
    assert.deepEqual([parts.map(({ revision }) => revision), parts.flatMap(({ section }) => section.blocks)], [parts.map(() => 1), BLOCKS]);
  } finally {
    await server.close(context);
  }
});

void it("BB refuses each of those sizes as before", () => {
  const table = (rows: number, cell: string) => ({ component: "Table", columns: ["Name"], rows: count(rows).map((n) => ({ cells: [n === rows ? cell : "word"] })) });
  for (const [component, why] of [
    [table(200, "word"), "Table long/rows must NOT have more than 14 items"],
    [table(14, LETTERS), "Table long/rows/13/cells/0 must NOT have more than 200 characters"],
    [{ component: "Timeline", items: count(60).map((n) => ({ label: `Step ${String(n)}` })) }, "Timeline long/items must NOT have more than 12 items"],
    [{ component: "Chart", kind: "bar", points: [{ label: "", value: 2 }] }, "Chart long/points/0/label must NOT have fewer than 1 characters"],
  ] as const)
    assert.throws(
      () => {
        checkPageMessages([{ version: "1.0", updateComponents: { surfaceId: "long", components: [{ id: "long", ...component }] } }]);
      },
      { message: `Page message 1 is not valid A2UI 1.0 for Exo's catalog: ${why}. Nothing was changed.` },
    );
});
