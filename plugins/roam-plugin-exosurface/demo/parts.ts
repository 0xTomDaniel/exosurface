// The demo behind demo/section large, context, search and denied: Exo in scripted turns on a surface whose index and one section are each
// larger than the model's window. Each call of its tools with its size, and whether the parts make the whole.
import assert from "node:assert/strict";
import { type Large, openLarge, REFUSED, type Searched, WINDOW } from "./large.ts";

const say = (step: string, what: unknown) => { console.log(`${step}: ${typeof what === "string" ? what : JSON.stringify(what)}`); };
const printed = (calls: Searched["calls"]) => {
  for (const { tool, asked, letters, more, revision } of calls) say(`  ${tool} ${JSON.stringify(asked)}`, `${String(letters)} letters at revision ${String(revision)}, ${more ? "goes on" : "the end"}`);
  return calls.reduce((sum, { letters }) => sum + letters, 0);
};

async function context(large: Large): Promise<void> {
  const { words, start } = await large.commented();
  const { sections, index, next } = start as { sections: { path: string[]; next: string | null; blocks: { ref: string }[] }[]; index: object[]; next: string | null };
  say("Tom comments on the cost of the flights; the message Exo got", `${String(words.length)} letters`);
  for (const { path, blocks, next } of sections) say(`  ${path.join(" > ")}, ${next === null ? "whole" : "its first part"}`, blocks.map(({ ref }) => ref));
  say("  rows of the index", `${String(index.length)}, ${next === null ? "all" : "and where to go on"}`);
  assert.deepEqual(sections.map(({ path, next }) => [path, next]), [[["Budget"], null]]);
  assert.match(words, /Too much\?/);
  assert.doesNotMatch(words, /Belem|14 May/);
  const far = await large.commented("day-150");
  const [days] = (far.start as { sections: { path: string[]; from?: string; blocks: { ref: string }[] }[] }).sections;
  say("Tom comments on day 150; its section starts at", [days?.path, days?.from, days?.blocks.map(({ ref }) => ref)]);
  assert.deepEqual([days?.from, days?.blocks[0]?.ref], ["day-150", "day-150"]);
  say("ok", "the turn starts with the comment, all of Budget and the index; nothing of Itinerary's body");
}

async function search(large: Large): Promise<void> {
  const { blocks } = await large.saved();
  const looked = await large.searched();
  say("Exo follows the index, looks for 14 may and reads from there", "");
  say("  letters in all", printed(looked.calls));
  assert.deepEqual(looked.index, blocks.filter(({ value }) => value["as"] === "heading").map(({ ref }) => ref));
  say("  the parts of the index are every heading, once and in order", looked.index.length);
  say("  found", looked.matches);
  say("  read there", looked.range.map(({ ref, words }) => [ref, `${(words[""] ?? "").slice(0, 40)}...`]));
  for (const { ref, words } of looked.range) assert.deepEqual(words, blocks.find((block) => block.ref === ref)?.words);
  say("ok", "each answer fits the budget, and words and refs are the saved ones");
}

async function whole(large: Large): Promise<void> {
  const { blocks } = await large.saved();
  const read = await large.readWhole();
  say("Exo reads all of Itinerary", "");
  const letters = printed(read.calls);
  assert.ok(letters > WINDOW, `${String(letters)} letters, the window holds ${String(WINDOW)}`);
  const days = blocks.filter(({ ref, parent }) => ref === "days" || ref === "trips" || parent === "trips");
  assert.deepEqual([read.refs, read.letters], [days.map(({ ref }) => ref), days.reduce((sum, { words }) => sum + (words[""] ?? "").length, 0)]);
  say("ok", `${String(read.calls.length)} parts, ${String(letters)} letters, are the whole section: ${String(read.refs.length)} blocks, once and in order`);
}

async function overtaken(large: Large): Promise<void> {
  const { first, on, refused, again, gone } = await large.overtaken();
  say("Tom changes day 2 between two parts Exo reads; the first part's revision, and what the second says", [first, on]);
  say("  Exo removes day 2 with it", refused);
  say("  reads it anew and removes it", `revision ${String(again)}, ${gone ? "removed" : "refused"}`);
  assert.deepEqual([on, gone], [{ revision: first, changed: true }, true]);
  say("ok", "words Exo has not read are not lost, and it is not stuck");
}

async function denied(large: Large): Promise<void> {
  const { had, told, direct } = await large.denied();
  say("Exo has a part of Itinerary", `${had}...`);
  say("its right is taken away; it reads on, reads from a match, reads the index, reads on in an old version and searches twice; then the calls under its tools", "");
  for (const one of [...told, ...direct]) {
    say("  told", one);
    assert.match(one, REFUSED);
  }
  say("ok", "no content, heading or match, whichever way it asks");
}

const steps = { context: [context], search: [search], denied: [denied], large: [context, search, whole, overtaken, denied] }[process.argv[2] ?? ""] ?? [];
const large = await openLarge();
try {
  for (const step of steps) await step(large);
  assert.deepEqual(large.server.errors, []);
} finally {
  await large.close();
}
