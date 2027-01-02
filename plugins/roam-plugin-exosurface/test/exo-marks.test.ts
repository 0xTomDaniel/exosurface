// Which marks a round of Exo's leaves on a surface: from the document's record of the round and the blocks as they stand now.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody, Ref } from "../editor/blocks.ts";
import { marksOf, type RoundBlock, type State } from "../editor/exo-marks.ts";
import { plain, table } from "./every-kind.ts";

const state = ({ type, value }: BlockBody, words: Record<string, string>, parent: Ref | null = null): State => ({ type, value, words, parent });
const line = (words: string, parent: Ref | null = null) => state(plain, { "": words }, parent);
const heading = (words: string, level: 1 | 2 = 2) => state({ type: "text", text: true, value: { as: "heading", level } }, { "": words });
const time = (value: string, words: string) => state({ type: "input", text: true, value: { holds: "time", value } }, { "": words });
const added = (ref: Ref, after: State): RoundBlock => ({ ref, before: null, after, moved: false, place: null });
const changed = (ref: Ref, before: State, after: State): RoundBlock => ({ ref, before, after, moved: false, place: null });
const moved = (ref: Ref, before: State, after = before): RoundBlock => ({ ref, before, after, moved: true, place: null });
const removed = (ref: Ref, before: State, before_: Ref | null, parent: Ref | null = null): RoundBlock => ({ ref, before, after: null, moved: false, place: { parent, before: before_ } });
/** The marks of a round on the blocks of `now`, in reading order, as plain data. */
const marked = (round: readonly RoundBlock[], now: Record<Ref, State>) => {
  const { on, lit, gone, summary } = marksOf(round, Object.entries(now).map(([ref, one]) => ({ ref, ...one })));
  return { on: Object.fromEntries(on), lit: [...lit], gone, summary };
};

void it("an added, a changed, a moved and a removed line, with one summary above the first", () => {
  const now = { museum: line("Museum at 10"), tram: line("Tram 28"), fado: line("Fado"), hotel: line("Hotel") };
  const round = [changed("museum", line("Museum at 9"), now.museum), added("tram", now.tram), moved("fado", now.fado), removed("taxi", line("Taxi"), "hotel")];
  assert.deepEqual(marked(round, now), {
    on: {
      museum: { what: "changed", moved: false, was: "Museum at 9", covers: ["museum"] },
      tram: { what: "added", moved: false, was: null, covers: ["tram"] },
      fado: { what: "moved", moved: true, was: null, covers: ["fado"] },
    },
    lit: ["museum", "tram", "fado"],
    gone: [{ ref: "taxi", words: "Taxi", at: { before: "hotel" } }],
    summary: { words: "added 1, changed 1, moved 1 and removed 1 blocks", at: { before: "museum" } },
  });
});

void it("one change alone has no summary, and nothing done has no mark", () => {
  const now = { tram: line("Tram 28") };
  assert.equal(marked([added("tram", now.tram)], now).summary, null);
  assert.deepEqual(marked([], now), { on: {}, lit: [], gone: [], summary: null });
});

void it("a line whose contents a person changed since is theirs, one they moved or that was taken back shows what is still so", () => {
  const was = line("Museum at 9");
  const left = line("Museum at 10");
  assert.deepEqual(marked([changed("a", was, left)], { a: line("Museum at 11") }).on, {}, "typed in since");
  assert.deepEqual(marked([changed("a", was, left)], { a: was }).on, {}, "changed back");
  assert.deepEqual(marked([added("a", left)], { a: line("My museum") }).on, {});
  assert.deepEqual(marked([added("a", left)], {}).on, {}, "removed again");
  assert.deepEqual(marked([removed("a", was, null)], { a: was }).gone, [], "put back");
  assert.equal(marked([added("a", left)], { col: state({ type: "group", text: true, value: { as: "stack" } }, { "": "" }), a: line("Museum at 10", "col") }).on["a"]?.what, "added");
  assert.deepEqual(marked([moved("a", was)], { a: line("Museum at noon") }).on["a"], { what: "moved", moved: true, was: null, covers: ["a"] });
});

void it("a priority or a Keep of Exo's is told also where someone changed the contents since Exo did, with nothing of those: not what they were, nor why Exo had changed them", () => {
  const set = { ...changed("a", line("Museum at 9"), { ...line("Museum at 10"), priority: "high", keep: "words" }), why: "Doors open at ten" } as const;
  const marks = ["set its priority to high", "kept it"];
  assert.deepEqual(marked([set], { a: line("My museum") }).on, { a: { what: "marked", moved: false, was: null, marks, covers: ["a"] } });
  assert.deepEqual(marked([{ ...set, moved: true, whyMoved: "Nearer to dinner" }], { a: line("My museum") }).on, { a: { what: "moved", moved: true, was: null, marks, why: "Nearer to dinner", covers: ["a"] } });
  assert.deepEqual(marked([set], { a: line("Museum at 10") }).on, { a: { what: "changed", moved: false, was: "Museum at 9", marks, why: "Doors open at ten", covers: ["a"] } }, "as Exo left it");
});

void it("what it said before has its time, amount, tick and title", () => {
  const input = (value: Extract<BlockBody, { type: "input" }>["value"]) => state({ type: "input", text: true, value }, { "": "Lunch" });
  const was = (before: State, after: State) => marked([changed("a", before, after)], { a: after }).on["a"]?.was;
  assert.equal(was(time("12:00", "Lunch"), time("13:00", "Lunch")), "12:00 Lunch");
  assert.equal(was(input({ holds: "number", value: 20, unit: "$" }), input({ holds: "number", value: 30, unit: "$" })), "Lunch $20");
  assert.equal(was(input({ holds: "number", value: 1200, unit: "$", as: "$1,200" }), input({ holds: "number", value: 30, unit: "$" })), "Lunch $1,200");
  assert.equal(was(input({ holds: "check", value: false }), input({ holds: "check", value: true })), "Lunch (to do)");
  assert.equal(was(state({ type: "text", text: true, value: { as: "callout", titled: true } }, { "": "Bring cash", title: "Mind" }), line("Bring cash")), "Mind: Bring cash");
  assert.equal(was(line(""), line("Lunch")), "Empty block");
});

void it("a moved heading carries the mark for its section, which moves back with it", () => {
  const now = { top: heading("Top"), day: heading("Day 2"), a: line("Museum"), b: line("Fado"), next: heading("Day 3"), c: line("Home") };
  const { on, lit, summary } = marked([moved("day", now.day), moved("a", now.a), moved("b", now.b)], now);
  assert.deepEqual(on, { day: { what: "moved", moved: true, was: null, covers: ["day", "a", "b"] } });
  assert.deepEqual(lit, ["day", "a", "b"]);
  assert.equal(summary, null);
});

void it("a table shows what changed in its rows, and an added one is one block", () => {
  const rows = Object.fromEntries(table("t").map(({ block: { ref, type, value }, words, parent }) => [ref, { type, value, words, parent }]));
  const taxi = rows["t-2"];
  assert.ok(taxi);
  const cheaper = { ...taxi, words: { ...taxi.words, "": "Tram" } };
  assert.deepEqual(marked([changed("t-2", taxi, cheaper)], { ...rows, "t-2": cheaper }).on, { t: { what: "changed", moved: false, was: "Taxi $80", covers: ["t-2"] } });
  assert.deepEqual(marked([added("t-2", taxi)], rows).on, { t: { what: "changed", moved: false, was: null, covers: ["t-2"] } });
  assert.deepEqual(marked(Object.entries(rows).map(([ref, one]) => added(ref, one)), rows).on, { t: { what: "added", moved: false, was: null, covers: ["t"] } });
});

void it("a choice Exo added stays added once someone picked in it, and nothing takes back its options alone", () => {
  const choice = (picked: readonly Ref[]) => state({ type: "input", text: true, value: { holds: "choice", many: false, picked } }, { "": "Meal" });
  const option = (words: string) => state({ type: "option", text: true, value: { sends: words } }, { "": words }, "meal");
  const now = { meal: choice(["fish"]), fish: option("Fish"), soup: option("Soup"), tram: line("Tram 28") };
  const round = [added("meal", choice([])), added("fish", now.fish), added("soup", now.soup), added("tram", now.tram)];
  assert.deepEqual(marked(round, now), {
    on: { meal: { what: "added", moved: false, was: null, covers: [] }, tram: { what: "added", moved: false, was: null, covers: ["tram"] } },
    lit: ["meal", "tram"], gone: [], summary: { words: "added 2 blocks", at: { before: "meal" } },
  });
  assert.deepEqual(marked(round, { ...now, meal: choice([]) }).on["meal"]?.covers, ["meal"], "nobody picked: it goes back whole");
});

void it("a column's title is marked as Exo's where Exo added or changed it; a column without one is no line and has no mark", () => {
  const column = (title: string) => state({ type: "group", text: true, value: { as: "stack" } }, { "": title }, "cols");
  const cols = state({ type: "group", text: false, value: { as: "columns" } }, {});
  const now = { cols, left: column("Morning"), a: line("A", "left"), right: column(""), b: line("B", "right") };
  const { on, summary } = marked(Object.entries(now).map(([ref, one]) => added(ref, one)), now);
  assert.deepEqual(Object.keys(on), ["left", "a", "b"]);
  assert.equal(summary?.words, "added 3 blocks");
  assert.deepEqual(marked([changed("left", column("Early"), column("Morning"))], now).on["left"], { what: "changed", moved: false, was: "Early", covers: ["left"] });
});

void it("what holds something the round did not add, or that someone changed since, is mixed, at any depth; a table with such a row is not, but what holds the table is", () => {
  const group = (as: "card" | "stack", title: string, parent: Ref | null = null) => state({ type: "group", text: true, value: { as } }, { "": title }, parent);
  const row = (words: string) => state({ type: "item", text: true, value: { fields: {} } }, { "": words }, "costs");
  const now = { trip: group("card", "Trip"), day: group("stack", "", "trip"), a: line("A", "day"), costs: state({ type: "items", text: true, value: { show: "table", fields: [] } }, { "": "Costs" }, "trip"), taxi: row("Taxi"), end: line("End") };
  const round = Object.entries(now).filter(([ref]) => ref !== "end").map(([ref, one]) => added(ref, one));
  const mixed = (blocks: Record<Ref, State>, by = round) => [...marksOf(by, Object.entries(blocks).map(([ref, one]) => ({ ref, ...one }))).mixed].toSorted();
  assert.deepEqual(mixed(now), []);
  assert.deepEqual(mixed({ ...now, mine: line("Mine", "day") }), ["day", "trip"], "written by a person");
  assert.deepEqual(mixed({ ...now, a: line("A!", "day") }), ["day", "trip"], "changed by a person");
  assert.deepEqual(mixed({ ...now, old: line("Old", "day") }, [...round, moved("old", line("Old"), line("Old", "day"))]), ["day", "trip"], "moved in by Exo");
  assert.deepEqual(mixed({ ...now, taxi: row("Tram") }), ["trip"], "a row");
});

void it("the faint line stands where the block was, in its column, at the end or on an empty surface", () => {
  const stack = state({ type: "group", text: true, value: { as: "stack" } }, { "": "" }, "cols");
  const now = { cols: state({ type: "group", text: false, value: { as: "columns" } }, {}), left: stack, a: line("A", "left"), right: stack, end: line("End") };
  const at = (round: RoundBlock, blocks: Record<Ref, State> = now) => marked([round], blocks).gone.map((one) => one.at);
  assert.deepEqual(at(removed("x", line("X"), "a", "left")), [{ before: "a" }]);
  assert.deepEqual(at(removed("x", line("X"), null, "left")), [{ after: "a" }]);
  assert.deepEqual(at(removed("x", line("X"), null, "right")), [{ in: "right" }]);
  assert.deepEqual(at(removed("x", line("X"), null)), [{ after: "end" }]);
  assert.deepEqual(at(removed("x", line("X"), null), {}), [{ in: null }]);
  assert.deepEqual(at(removed("x", line(""), null)), [], "a blank line leaves nothing to read");
  assert.deepEqual(at(removed("cols", now.cols, "end"), { end: now.end }), [], "nor do columns that closed");
  // The summary stands above the whole row of columns.
  assert.deepEqual(marked([removed("x", line("X"), "a", "left"), added("end", now.end)], now).summary, { words: "added 1 and removed 1 blocks", at: { before: "cols" } });
  assert.deepEqual(marked([removed("x", line("X"), null), removed("y", line("Y"), null)], now).summary, { words: "removed 2 blocks", at: { after: "end" } });
});
