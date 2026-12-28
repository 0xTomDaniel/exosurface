// shared-page#acceptance-round-trip, #acceptance-keep-after-read and #acceptance-item-refs: Exo reads a surface and writes it
// back as a whole with its own tools, in a turn a person asked for. On Pi Roam's offline test server; only the model is
// scripted. Which edits any change comes to is the document module's, tested at its own interface (live-write.test.ts).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { TOOLS } from "../demo/estimate.ts";
import { LETTERS } from "../exo-form.ts";
import { insert, plain } from "./every-kind.ts";
import { exoTurns, type Part, READ, reads, readsOne, withBlocks, writes } from "./exo-turns.ts";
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
/** All there is to see of a surface: it at its revision, which every saved change makes one more of, the comments, what Exo did and the version of that. */
const seen = async ({ page, comments, version }: Surface) => [await page.read(), await comments(), await page.round(), await version()];

void it("acceptance-round-trip: Exo writes back the same it read of a surface with columns, a timeline, a kept group and comments: all is as before, revision and versions too", async () => {
  const surface = await turns.surface("Ann", ...EVERY);
  const { page } = surface;
  assert.ok((await page.act(...KEPT)).ok);
  for (const ref of SAID) await surface.comment(ref);
  assert.equal((await surface.comments()).length, SAID.length);
  const drawn = await page.finish("drawn");
  const before = await seen(surface);
  const told = await rewritten(surface, "the same");
  assert.deepEqual(told, { revision: 2 });
  assert.deepEqual(await seen(surface), before);
  const again = await page.finish("again");
  assert.ok(drawn.ok && again.ok && drawn.version !== null && again.version === drawn.version, "no newer version than the one it was drawn with");
});

void it("acceptance-keep-after-read: a person keeps a line after Exo read it; Exo's other words for it are refused with all else, the words stand and there is no version; what is not kept Exo may still write", async () => {
  const surface = await turns.surface("Ben", insert("day", heading, { "": "Monday" }), line("museum", "Museum"), line("lunch", "Lunch"), line("walk", "Walk"), line("fado", "Fado"));
  const { page } = surface;
  const change = (words: Record<string, string>) => (parts: readonly Part[]) => withBlocks(parts, (blocks) => blocks.filter(({ ref }) => ref !== "fado").map((block) => ({ ...block, words: { "": words[block.ref] ?? block.words[""] ?? "" } })));
  let before: unknown;
  const told = await rewritten(surface, "other words", change({ museum: "Castle", lunch: "Late lunch" }), async () => {
    assert.ok((await page.act({ do: "keep", ref: "museum", keep: "words" })).ok);
    assert.deepEqual(await (await (await page.text("walk")).typist()).type("Long "), { kind: "applied" });
    before = await seen(surface);
  });
  assert.match(told.refused ?? "", /The block museum is kept: only a person may.*Nothing was changed/s);
  assert.deepEqual(await seen(surface), before);
  assert.equal(await surface.version(), null);

  let revision = 0;
  const taken = await rewritten(surface, "one line", change({ lunch: "Late lunch" }), async () => {
    assert.deepEqual(await (await (await page.text("walk")).typist()).type("A "), { kind: "applied" });
    ({ revision } = await page.read());
  });
  assert.equal(taken.refused, undefined);
  assert.deepEqual((await page.read()).blocks.map(({ ref, words }) => [ref, words[""]]), [["day", "Monday"], ["museum", "Museum"], ["lunch", "Late lunch"], ["walk", "A Long Walk"]]);
  const now = await page.read();
  assert.equal(now.revision, revision + 1, "a change and a removal, saved as one");
  assert.notEqual(await surface.version(), null);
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
  const before = await seen(surface);
  const emptied = one.slice(-1).map((part) => ({ ...part, section: { ...part.section, blocks: [] } }));
  assert.equal(emptied[0]?.next, null, "the last piece of the essay says that nothing is left");
  const told = await ask("in part", writes(many.slice(0, 1)), writes(many.slice(1)), writes(one), writes(emptied));
  for (const [n, why] of [/The section many was read only in part: read on with its `next`/, /The block many of that section is not written, and nothing shows that you read it/, /The block essay was read only in part/, /You read only a piece of a block in the section one/].entries())
    assert.match(told[n]?.refused ?? "", new RegExp(`${why.source}.*Nothing was changed`, "s"));
  assert.deepEqual(await seen(surface), before);

  const [taken] = await ask("whole", writes(withBlocks(many, (blocks) => blocks.filter(({ ref }) => ref !== "m44").map((block) => (block.ref === "m3" ? { ...block, words: { "": "Three" } } : block)))));
  assert.equal(taken?.refused, undefined);
  assert.deepEqual((await page.round()).blocks.map(({ ref, after }) => [ref, after?.words[""] ?? null]), [["m3", "Three"], ["m44", null]]);
});

void it("rule: a part with `asRead` keeps to the letters one answer has, also with the longest refs and many texts being typed in just then; and it can be written back while they type on", async () => {
  const name = (n: number) => `${String(n)}-`.padEnd(80, "x");
  const { page, ask } = await turns.surface("Emil", insert(name(200), heading, { "": "Lines" }), ...Array.from({ length: 120 }, (_, n) => line(name(n), `Line ${String(n)}`)));
  const typists = await Promise.all(Array.from({ length: 10 }, async (_, n) => (await page.text(name(n))).typist()));
  const type = () => Promise.all(typists.map(async (typist) => { assert.deepEqual(await typist.type("a"), { kind: "applied" }); }));
  let told: string | undefined = "never tried", parts: readonly Part[] = [];
  // On a slow machine someone may pause between the read and the write; a few tries, and then it is an error.
  for (let left = 3; left > 0 && told !== undefined; left--) {
    const answers = await ask(`try ${String(left)}`, async () => { await type(); return reads(name(200)); }, async (read) => {
      parts = read.parts ?? [];
      await type();
      return writes(withBlocks(parts, (blocks) => blocks.map((block) => (block.ref === name(119) ? { ...block, words: { "": `Try ${String(left)}` } } : block))));
    });
    told = answers.at(-1)?.refused;
  }
  assert.equal(told, undefined);
  const letters = parts.map((part) => JSON.stringify(part).length);
  assert.ok(letters.length > 1 && letters.every((length) => length <= LETTERS), letters.join(", "));
  const { blocks } = await page.read();
  assert.match(blocks.at(-1)?.words[""] ?? "", /^Try \d$/);
  assert.match(blocks[1]?.words[""] ?? "", /^aa+Line 0$/, "and no letter typed meanwhile is lost");
});

void it("rule: what Exo read in an old version says nothing for writing back, and is refused in words as it came, with the mark of a read of today and without its version; the words of today stand", async () => {
  const { page, ask } = await turns.surface("Hana", insert("day", heading, { "": "Monday" }), line("museum", "Museum"));
  const old = await page.finish("old");
  assert.ok(old.ok && old.version !== null);
  assert.ok((await page.act({ do: "text", ref: "museum", old: "Museum", new: "Castle" })).ok);
  const before = await page.read();
  const [told] = await ask("the old one", `const [old, now] = [await tools.${TOOLS}__read({ version: "${old.version}", ref: "day" }), await tools.${TOOLS}__read({ ref: "day" })];
const { version, ...unnamed } = old;
const tried = [];
for (const part of [old, { ...old, revision: now.revision, asRead: now.asRead }, unnamed]) tried.push(await tools.${TOOLS}__write({ parts: [part] }).then(() => "written", (error) => error.message));
return { refused: JSON.stringify([old.section.blocks[1].words[""], "asRead" in old, "asRead" in now, ...tried]) };`);
  const [words, isOldMarked, isNowMarked, ...tried] = JSON.parse(told?.refused ?? "[]") as unknown[];
  assert.deepEqual([words, isOldMarked, isNowMarked, tried.length], ["Museum", false, true, 3]);
  const ofVersion = new RegExp(`read in the version ${old.version}, so it cannot be written back.*Nothing was changed`);
  for (const [n, why] of [ofVersion, ofVersion, /without its `asRead`.*Nothing was changed/].entries()) assert.match(String(tried[n]), why);
  assert.deepEqual(await page.read(), before);
});

void it("rule: a line someone put between those Exo read stays, whatever revision Exo gives its read as; Exo is told to read again", async () => {
  const surface = await turns.surface("Finn", insert("day", heading, { "": "Monday" }), line("museum", "Museum"), line("lunch", "Lunch"));
  const { page, ask } = surface;
  const [{ parts = [] } = {}] = await ask("read", reads("day"));
  assert.ok((await page.act(insert("hers", plain, { "": "Hers" }, null, "lunch"))).ok);
  const before = await seen(surface);
  const [told] = await ask("a newer revision", writes(parts.map((part) => ({ ...part, revision: 2 }))));
  assert.match(told?.refused ?? "", /`asRead` given for the section day is of another read.*read it again\. Nothing was changed/);
  assert.deepEqual(await seen(surface), before);
});

void it("rule, roam-page-turns#acceptance-stale: where a read went on over a changed surface, what someone changed meanwhile stands, and a part with a block that came in between is refused until Exo reads again", async () => {
  const lines = Array.from({ length: 45 }, (_, n) => line(`m${String(n)}`, `${String(n)} ${"word ".repeat(100)}`));
  const surface = await turns.surface("Gus", insert("many", heading, { "": "Many" }), ...lines);
  const { page, ask } = surface;
  const reworded = (parts: readonly Part[], ref: string, words: string) => withBlocks(parts, (blocks) => blocks.map((block) => (block.ref === ref ? { ...block, words: { "": words } } : block)));
  /** Exo reads the first part, `meanwhile` happens, and it reads on to the end. */
  const readOver = async (cause: string, meanwhile: () => Promise<unknown>) => {
    const parts: Part[] = [];
    const takes = ({ parts: more = [] }: { readonly parts?: Part[] | undefined }) => { parts.push(...more); return parts.at(-1)?.next; };
    const [last = {}] = (await ask(cause, readsOne("many"), async (first) => { const next = takes(first); assert.ok(next); await meanwhile(); return readsOne("many", next); })).slice(-1);
    assert.equal(takes(last), null, "two parts");
    assert.deepEqual(new Set(parts.map(({ revision }) => revision)).size, 1, "both have the first one's revision");
    assert.equal(parts[1]?.["changed"], true);
    return parts;
  };
  const words = async () => Object.fromEntries((await page.read()).blocks.map((block) => [block.ref, block.words[""]]));

  const over = await readOver("read over new words", async () => { assert.ok((await page.act({ do: "text", ref: "m44", old: "44 ", new: "Hers 44 " })).ok); });
  const before = await seen(surface);
  const [same, hers] = await ask("write what was read", writes(over), writes(reworded(over, "m44", "Mine")));
  assert.equal(same?.refused, undefined);
  assert.match(hers?.refused ?? "", /m44 was changed by someone else since\. Nothing was changed/);
  assert.deepEqual(await seen(surface), before);
  const [other] = await ask("write another line", writes(reworded(over, "m3", "Three")));
  assert.equal(other?.refused, undefined);
  assert.deepEqual([(await words())["m3"], (await words())["m44"]?.slice(0, 7)], ["Three", "Hers 44"]);

  const between = await readOver("read over a new line", async () => { assert.ok((await page.act(insert("hers", plain, { "": "Hers" }, null, "m44"))).ok); });
  assert.ok(between[1]?.section.blocks.some(({ ref }) => ref === "hers"));
  const without = (parts: readonly Part[]) => withBlocks(parts, (blocks) => blocks.filter(({ ref }) => ref !== "hers" && ref !== "m43"));
  const [refused, { parts: anew = [] } = {}] = await ask("without it", writes(without(between)), reads("many"));
  assert.match(refused?.refused ?? "", /What you read of the section many is not as it was at revision \d+: read it again\. Nothing was changed/);
  assert.ok("hers" in await words());
  const [taken] = await ask("once it was read", writes(without(anew)));
  assert.equal(taken?.refused, undefined);
  const now = await words();
  assert.deepEqual(["hers" in now, "m43" in now, "m44" in now], [false, false, true]);
});
