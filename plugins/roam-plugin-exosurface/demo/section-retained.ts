// The demo behind demo/section retained: Exo reads old versions of a surface edited on each day of four weeks, after a restart
// of Pi Roam and after it compacted Exo's history, while someone else edits what is in them.
import assert from "node:assert/strict";
import { inOne, openRetained } from "./retained.ts";

const say = (step: string, what: unknown) => { console.log(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}`); };
const journal = await openRetained();
try {
  const { kept } = journal;
  const [first] = kept;
  assert.ok(first);
  say("a version was kept at the end of each of 28 days", kept.map(({ version }) => version).join(" "));
  await journal.restart();
  say("Pi Roam started again and compacted Exo's history; its summary names", await journal.compact());
  const { parts, lines, history } = await journal.first();
  assert.equal(history, false);
  say(`Exo reads ${first.version} by that name; after the first part Ann removes a block of it, moves one and renames its heading`, "");
  for (const { version, revision, letters } of parts) say("  a part", `${String(letters)} letters of ${String(version)}, at revision ${String(revision)}`);
  assert.ok(parts.length > 1 && parts.every((part) => part.version === first.version && part.revision === first.revision && part.changed === undefined));
  assert.deepEqual(lines, first.lines);
  say("ok", `the parts are the whole version: ${String(lines.length)} blocks, once and in order, each as it was on the first day`);
  const read = await journal.each(kept.map(({ version }) => version));
  assert.deepEqual(read, kept.map(({ version, revision, lines }) => ({ version, revision, lines: inOne(lines) })));
  say("ok", `each of the ${String(read.length)} versions reads as the surface was at the end of its day`);
  const { told } = await journal.refused();
  say("a version of another surface, and one that never was", told.slice(0, 2));
  for (const one of told.slice(0, 2)) assert.match(one, /^This surface has no version "[\w-]+"\.$/);
  assert.deepEqual(journal.errors(), []);
} finally {
  await journal.close();
}
