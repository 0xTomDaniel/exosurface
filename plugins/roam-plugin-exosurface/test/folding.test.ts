// What the outline lists of a surface and what a folded heading hides: the blocks in order in, headings and refs out.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { Folding, type OutlineEntry, outlineOf } from "../editor/folding.ts";
import type { SurfaceBlock } from "../editor/surface-page.ts";

const text = (value: Extract<BlockBody, { type: "text" }>["value"]): BlockBody => ({ type: "text", text: true, value });
const group = (as: "card" | "stack", example?: true) => ({ type: "group", text: true, value: { as, ...(example && { example }) } }) as BlockBody;
const KINDS: Readonly<Record<string, BlockBody>> = {
  line: text({ as: "plain" }), h1: text({ as: "heading", level: 1 }), h2: text({ as: "heading", level: 2 }), h3: text({ as: "heading", level: 3 }),
  card: group("card"), example: group("card", true), column: group("stack"),
  columns: { type: "group", text: false, value: { as: "columns" } }, divider: { type: "group", text: false, value: { as: "divider" } },
};
/** `ref` or `ref kind` a line, two spaces for each level. */
function blocksOf(outline: string): readonly SurfaceBlock[] {
  const above: Ref[] = [];
  return outline.split("\n").filter((one) => one.trim() !== "").map((row) => {
    const [ref = "", kind = "line"] = row.trim().split(" ");
    above.length = row.search(/\S/) / 2;
    const parent = above.at(-1) ?? null;
    above.push(ref);
    return { ...KINDS[kind], ref, parent } as SurfaceBlock;
  });
}
/** `travel(flights budget)`: "-" behind a folded one, and how many replies are new. */
const said = (entries: readonly OutlineEntry[]): string =>
  entries.map(({ words, isFolded, fresh, under }) => `${words}${isFolded ? "-" : ""}${fresh > 0 ? String(fresh) : ""}${under.length > 0 ? `(${said(under)})` : ""}`).join(" ");

const TRIP = blocksOf(`
before
travel h1
flights h2
out
budget h2
hotel
itinerary h1
stops card
  museum
  castle
rule divider
to-pack h1`);

void it("a folded heading hides all up to the next one of its level or higher, with what that holds, and nothing else", () => {
  const folding = new Folding(TRIP);
  const hides = (...folded: Ref[]) => [...folding.hidden(new Set(folded))];
  assert.deepEqual(hides("travel"), ["flights", "out", "budget", "hotel"]);
  assert.deepEqual(hides("flights"), ["out"]);
  assert.deepEqual(hides("itinerary"), ["stops", "museum", "castle", "rule"]);
  assert.deepEqual(hides("to-pack", "out", "gone"), [], "nothing under it, no heading, and no block");
  assert.deepEqual(["travel", "itinerary", "to-pack"].map((ref) => folding.lines(ref)), [4, 3, 0], "a divider is no line");
  assert.deepEqual(["travel", "to-pack", "out"].map((ref) => folding.holds(ref)), [true, false, false]);
  assert.equal(new Folding(blocksOf("trip h1\nrule divider\nlast h1")).holds("trip"), true, "a divider is something to hide");
  assert.deepEqual(["hotel", "budget", "travel", "castle", "before"].map((ref) => folding.around(ref)), [["budget", "travel"], ["travel"], [], ["itinerary"], []]);
});

void it("the outline has every heading under its parent in reading order, folded or not, with the new replies of its own lines", () => {
  const folding = new Folding(TRIP);
  const words = (ref: Ref) => ref;
  assert.equal(said(outlineOf(folding, { words, folded: new Set(["travel"]), fresh: new Map([["hotel", 2], ["budget", 1], ["castle", 1], ["before", 5]]) })), "travel-(flights budget3) itinerary1 to-pack");
});

void it("a level that is left out nests all the same, a column has sections of its own, and an example has none", () => {
  const folding = new Folding(blocksOf(`
plan h1
detail h3
set columns
  left column
    day h1
    train
  right column
    bags
sample example
  shown h2
  line
next h2`));
  assert.equal(said(outlineOf(folding, { words: (ref) => ref, folded: new Set(), fresh: new Map() })), "plan(detail(day) next)");
  assert.deepEqual([...folding.hidden(new Set(["day"]))], ["train"]);
  assert.equal(folding.lines("detail"), 6, "neither the columns nor a column is a line");
});
