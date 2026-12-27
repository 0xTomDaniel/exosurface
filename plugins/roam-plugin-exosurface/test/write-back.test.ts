// shared-page#acceptance-round-trip and #acceptance-item-refs: Exo reads a surface and writes it
// back as a whole with its own tools, in a turn a person asked for. On Pi Roam's offline test server; only the model is
// scripted. Which edits any change comes to is the document module's, tested at its own interface (live-write.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { exoTurns, type Part, READ, withBlocks, writes } from "./exo-turns.ts";
import { actsOn, EQUAL, EVERY, KEPT, orders, PAIRS, SAID } from "./write-back-surfaces.ts";

let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => { turns = await exoTurns(); });
after(() => turns.close());

type Surface = Awaited<ReturnType<typeof turns.surface>>;
/** Exo reads, and writes what `change` makes of it. */
async function rewritten({ ask }: Surface, cause: string, change: (parts: readonly Part[]) => Part[] = (parts) => [...parts]) {
  const [read] = await ask(`${cause}, read`, READ);
  const parts = read?.parts;
  assert.ok(parts);
  const [told] = await ask(cause, writes(change(parts)));
  assert.ok(told);
  return told;
}
const saved = ({ stored }: Surface) => ["operations", "versions"].map((table) => stored(table).length);

void it("acceptance-round-trip: Exo writes back the same it read of a surface with columns, a timeline, a kept group and comments: all is as before, revision and versions too", async () => {
  const surface = await turns.surface("Ann", ...EVERY);
  const { page } = surface;
  assert.ok((await page.act(...KEPT)).ok);
  for (const ref of SAID) await surface.comment(ref);
  assert.equal((await surface.comments()).length, SAID.length);
  assert.ok((await page.finish("drawn")).ok);
  const before = [await page.read(), await surface.comments(), saved(surface)];
  const told = await rewritten(surface, "the same");
  assert.deepEqual(told, { revision: 2 });
  assert.deepEqual([await page.read(), await surface.comments(), saved(surface)], before);
});

void it("acceptance-item-refs: of two equal bullets, timeline steps and table rows each keeps its own ref and comments, through a person's insert, move, removal and Put back and Exo's writing back", async () => {
  const surface = await turns.surface("Cleo", ...EQUAL);
  const { page } = surface;
  for (const { by } of PAIRS) for (const n of [1, 2]) await surface.comment(`${by}${String(n)}`);
  const said = await surface.comments();
  assert.equal(said.length, 6);
  for (const pair of PAIRS) for (const act of actsOn(pair)) assert.ok((await page.act(act)).ok);
  const before = await page.read();
  assert.deepEqual(orders(before.blocks), ["2013", "2013", "2013"]);
  assert.deepEqual(await rewritten(surface, "the same"), { revision: before.revision });
  assert.deepEqual([await page.read(), await surface.comments()], [before, said]);

  // And where Exo puts the first of each pair last, it is that one that goes.
  const told = await rewritten(surface, "the first last", (parts) => withBlocks(parts, (blocks) => PAIRS.reduce((now, { by }) => {
    const [its, rest] = [now.filter(({ ref }) => ref === `${by}1`), now.filter(({ ref }) => ref !== `${by}1`)];
    const end = rest.findIndex(({ ref }) => ref === `${by}3`) + 1;
    return [...rest.slice(0, end), ...its, ...rest.slice(end)];
  }, blocks)));
  assert.equal(told.refused, undefined);
  assert.deepEqual([orders((await page.read()).blocks), await surface.comments()], [["2031", "2031", "2031"], said]);
  assert.deepEqual((await page.round()).blocks.map(({ ref, moved }) => [ref, moved]).sort(), PAIRS.map(({ by }) => [`${by}1`, true]).sort());
});
