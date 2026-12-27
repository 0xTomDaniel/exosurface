// Exo in scripted turns on a surface whose index and one section are each larger than its window (demo/large.ts), reading in
// parts through its own tools. How parts are cut: live-parts.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { type Large, openLarge, REFUSED, WINDOW } from "../demo/large.ts";

/** The most letters one answer to Exo has. */
const BUDGET = 18_000;

interface Start {
  readonly sections: readonly { readonly path: readonly string[]; readonly next: string | null; readonly blocks: readonly { readonly ref: string }[] }[];
  readonly index: readonly { readonly ref: string | null }[];
  readonly next: string | null;
}

let large: Large;
before(async () => { large = await openLarge(); });
after(() => large.close());

void it("shared-page#acceptance-section-context: a comment on a cost in Budget starts a turn with all of Budget and the index, and nothing of Itinerary's body", async () => {
  const { words, start } = await large.commented();
  const { sections, index, next } = start as Start;
  assert.match(words, /Too much\?/);
  assert.deepEqual(sections.map(({ path, blocks, next }) => [path, blocks.map(({ ref }) => ref), next]), [[["Budget"], ["budget", "costs", "costs-1", "costs-2", "costs-3", "limit"], null]]);
  assert.deepEqual(index.slice(0, 2).map(({ ref }) => ref), ["budget", "days"]);
  assert.notEqual(next, null, "the index goes on");
  assert.doesNotMatch(words, /Belem|14 May|Day trips/);
  const data = /<surface-start>(.*)<\/surface-start>/s.exec(words)?.[1] ?? "";
  assert.ok(data.length > 0 && data.length <= BUDGET, `${String(data.length)} letters`);
});

void it("shared-page#acceptance-section-search: Exo follows the index, finds a date in a folded group and reads from there, each answer in the budget and as saved", async () => {
  const saved = await large.saved();
  const looked = await large.searched();
  for (const { letters, revision } of looked.calls) assert.ok(letters <= BUDGET && revision === saved.revision, `${String(letters)} letters, revision ${String(revision)}`);
  const index = looked.calls.filter(({ asked }) => !("words" in asked || "from" in asked)).reduce((sum, { letters }) => sum + letters, 0);
  const itinerary = saved.blocks.filter(({ parent }) => parent === "trips");
  assert.ok(index > WINDOW && JSON.stringify(itinerary.map(({ words }) => words)).length > WINDOW, `an index of ${String(index)} letters`);
  assert.deepEqual(looked.index, saved.blocks.filter(({ value }) => value["as"] === "heading").map(({ ref }) => ref));
  assert.deepEqual(looked.matches.map(({ ref, section }) => [ref, section]), [["day-150", "days"]]);
  assert.match(looked.matches[0]?.excerpt ?? "", /^14 May: Belem/);
  assert.deepEqual(looked.range.map(({ ref, words }) => [ref, words]), itinerary.slice(149, 151).map(({ ref, words }) => [ref, words]));
});

void it("shared-page#acceptance-section-denied: with a `next` in hand and its right taken away, neither reading on nor searching gives Exo content, headings or matches", async () => {
  const { had, told, direct } = await large.denied();
  assert.match(had, /^Day 1: Belem/, "while it had the right");
  assert.deepEqual([told.length, direct.length], [5, 6]);
  for (const one of [...told, ...direct]) assert.match(one, REFUSED);
  assert.deepEqual(large.server.errors, []);
});
