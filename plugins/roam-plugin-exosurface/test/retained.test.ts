// Exo reads old versions of a surface edited daily for four weeks (demo/retained.ts), through its own tool in scripted turns,
// after a restart and after Pi Roam compacted its history. Its right taken away meanwhile: parts.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { inOne, openRetained, type Retained } from "../demo/retained.ts";

/** The most letters one answer to Exo has. */
const BUDGET = 18_000;
let journal: Retained;
before(async () => {
  journal = await openRetained();
  await journal.restart();
});
after(() => journal.close());

void it("shared-page#acceptance-retained: after a restart and a compacted history Exo reads the first version in parts while Ann edits what is in it: the whole snapshot kept then, once and in order, under one name", async () => {
  const [first] = journal.kept;
  assert.ok(first && journal.kept.length === 28);
  assert.equal(await journal.compact(), first.version);
  const { parts, lines, history } = await journal.first();
  assert.equal(history, false, "the message that named the version is out of Exo's history");
  assert.ok(parts.length > 3 && parts.every(({ letters }) => letters <= BUDGET), JSON.stringify(parts));
  assert.deepEqual(new Set(parts.map(({ version, revision, changed }) => `${String(version)} ${String(revision)} ${String(changed)}`)), new Set([`${first.version} ${String(first.revision)} undefined`]));
  assert.deepEqual(lines, first.lines);
});

void it("rule: no version is pruned or changed by a later edit: each of the 28 reads as the surface was when it was made", async () => {
  const read = await journal.each(journal.kept.map(({ version }) => version));
  assert.deepEqual(read, journal.kept.map(({ version, revision, lines }) => ({ version, revision, lines: inOne(lines) })));
  assert.equal(new Set(read.map(({ lines }) => lines)).size, 28);
});

void it("rule: a version that is not there or another surface's, and a place to go on in another read, are refused with why and nothing else", async () => {
  const { told, section, theirs } = await journal.refused();
  const other = "This `after` belongs to another read. Read again without `after`.";
  assert.deepEqual(told, [
    `This surface has no version "${theirs}".`, 'This surface has no version "nowhere".', other, "The block day-2 is not in this version.", other, other, other, other,
  ]);
  assert.deepEqual([section[0], section.length], ["day-2", 10]);
  assert.deepEqual(journal.errors(), []);
});
