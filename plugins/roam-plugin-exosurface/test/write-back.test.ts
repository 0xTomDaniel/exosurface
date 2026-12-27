// shared-page#acceptance-round-trip, #acceptance-keep-after-read and #acceptance-item-refs: Exo reads a surface and writes it
// back as a whole with its own tools, in a turn a person asked for. On Pi Roam's offline test server; only the model is
// scripted. Which edits any change comes to is the document module's, tested at its own interface (live-write.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { LETTERS } from "../exo-form.ts";
import { insert } from "./every-kind.ts";
import { exoTurns, type Part, READ, reads, withBlocks, writes } from "./exo-turns.ts";
import { exoOf } from "./support.ts";
import { actsOn, EQUAL, EVERY, heading, KEPT, line, orders, PAIRS, SAID } from "./write-back-surfaces.ts";

let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => { turns = await exoTurns(); });
after(() => turns.close());

type Surface = Awaited<ReturnType<typeof turns.surface>>;
/** Exo reads, `meanwhile` happens, and Exo writes what `change` makes of it. */
async function rewritten({ ask }: Surface, cause: string, change: (parts: readonly Part[]) => Part[] = (parts) => [...parts], meanwhile: () => Promise<unknown> = () => Promise.resolve()) {
  const [read] = await ask(`${cause}, read`, READ);
  const parts = read?.parts;
  assert.ok(parts);
  await meanwhile();
  const [told] = await ask(cause, writes(change(parts)));
  assert.ok(told);
  return told;
}
/** The operations, then the versions there are once Exo's rounds have ended: that end is an operation too. */
const saved = async ({ stored, versions }: Surface) => ({ operations: stored("operations").length, versions: await versions() });

void it("acceptance-round-trip: Exo writes back the same it read of a surface with columns, a timeline, a kept group and comments: all is as before, revision and versions too", async () => {
  const surface = await turns.surface("Ann", ...EVERY);
  const { page } = surface;
  assert.ok((await page.act(...KEPT)).ok);
  for (const ref of SAID) await surface.comment(ref);
  assert.equal((await surface.comments()).length, SAID.length);
  assert.ok((await page.finish("drawn")).ok);
  const before = [await page.read(), await surface.comments(), await saved(surface)];
  const told = await rewritten(surface, "the same");
  assert.deepEqual(told, { revision: 2 });
  assert.deepEqual([await page.read(), await surface.comments(), await saved(surface)], before);
});

void it("acceptance-keep-after-read: a person keeps a line after Exo read it; Exo's other words for it are refused with all else, the words stand and there is no version; what is not kept Exo may still write", async () => {
  const surface = await turns.surface("Ben", insert("day", heading, { "": "Monday" }), line("museum", "Museum"), line("lunch", "Lunch"), line("walk", "Walk"), line("fado", "Fado"));
  const { page } = surface;
  const change = (words: Record<string, string>) => (parts: readonly Part[]) => withBlocks(parts, (blocks) => blocks.filter(({ ref }) => ref !== "fado").map((block) => ({ ...block, words: { "": words[block.ref] ?? block.words[""] ?? "" } })));
  let before: unknown;
  const told = await rewritten(surface, "other words", change({ museum: "Castle", lunch: "Late lunch" }), async () => {
    assert.ok((await page.act({ do: "keep", ref: "museum", keep: "words" })).ok);
    assert.deepEqual(await (await (await page.text("walk")).typist()).type("Long "), { kind: "applied" });
    before = [await page.read(), await saved(surface)];
  });
  assert.match(told.refused ?? "", /The block museum is kept: only a person may.*Nothing was changed/s);
  assert.deepEqual([await page.read(), await saved(surface)], before);

  const { operations, versions } = await saved(surface);
  const taken = await rewritten(surface, "one line", change({ lunch: "Late lunch" }), async () => {
    assert.deepEqual(await (await (await page.text("walk")).typist()).type("A "), { kind: "applied" });
  });
  assert.equal(taken.refused, undefined);
  assert.deepEqual((await page.read()).blocks.map(({ ref, words }) => [ref, words[""]]), [["day", "Monday"], ["museum", "Museum"], ["lunch", "Late lunch"], ["walk", "A Long Walk"]]);
  assert.deepEqual(await saved(surface), { versions: versions + 1, operations: operations + 1 }, "a change and a removal, in one operation of one round");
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

void it("rule: a section Exo read in parts goes back with every part; with one part of it, or with a block of which each part has a piece, it is refused in words and nothing is changed", async () => {
  const surface = await turns.surface("Dora", insert("many", heading, { "": "Many" }), ...Array.from({ length: 45 }, (_, n) => line(`m${String(n)}`, `${String(n)} ${"word ".repeat(100)}`)),
    insert("one", heading, { "": "One" }), line("essay", "word ".repeat(5_000)));
  const { page, ask } = surface;
  const [{ parts: many = [] } = {}, { parts: one = [] } = {}] = await ask("read", reads("many"), reads("one"));
  assert.ok(many.length > 1 && many[0]?.next !== null && one.some(({ section }) => section.blocks.some(({ cut }) => cut !== undefined)));
  const before = [await page.read(), await saved(surface)];
  const told = await ask("in part", writes(many.slice(0, 1)), writes(many.slice(1)), writes(one));
  for (const [n, why] of [/The section many was read only in part: read on with its `next`/, /The block many of that section is not written, and nothing shows that you read it/, /The block essay was read only in part/].entries())
    assert.match(told[n]?.refused ?? "", new RegExp(`${why.source}.*Nothing was changed`, "s"));
  assert.deepEqual([await page.read(), await saved(surface)], before);

  const [taken] = await ask("whole", writes(withBlocks(many, (blocks) => blocks.filter(({ ref }) => ref !== "m44").map((block) => (block.ref === "m3" ? { ...block, words: { "": "Three" } } : block)))));
  assert.equal(taken?.refused, undefined);
  assert.deepEqual((await page.round()).blocks.map(({ ref, after }) => [ref, after?.words[""] ?? null]), [["m3", "Three"], ["m44", null]]);
});

void it("rule: a part with `asRead` keeps to the letters one answer has, also with the longest refs and many texts being typed in just then", async () => {
  const name = (n: number) => `${String(n)}-`.padEnd(80, "x");
  const { session, page } = await turns.surface("Emil", ...Array.from({ length: 120 }, (_, n) => line(name(n), `Line ${String(n)}`)));
  const typists = await Promise.all(Array.from({ length: 10 }, async (_, n) => (await page.text(name(n))).typist()));
  const acts = await (await turns.server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  let part: Part;
  do {
    await Promise.all(typists.map((typist) => typist.type("a")));
    part = await acts.read({}, context);
    // Read too late on a slow machine, some are no longer being typed in: once more.
  } while ((JSON.parse(part.asRead) as unknown[]).length < 2 + typists.length);
  const { length } = JSON.stringify(part);
  assert.ok(part.next !== null && part.asRead.length > 1_000 && length <= LETTERS && length > LETTERS - 1_500, `${String(length)} letters, ${String(part.asRead.length)} of them asRead`);
});
