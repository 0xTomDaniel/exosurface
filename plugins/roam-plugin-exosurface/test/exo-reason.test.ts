// shared-page#change-why, up to the screen: Exo says in a few words why, with its own tools in a turn a person asked for, and the
// surface's document tells it with what Exo did and with what it added. Only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { marksOf } from "../editor/exo-marks.ts";
import { insert, plain } from "./every-kind.ts";
import { exoTurns, reads } from "./exo-turns.ts";
import { clientOf, personAt } from "./support.ts";

let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => {
  turns = await exoTurns();
  const { ask } = await turns.surface("Zoe", line("a", "Museum"));
  await ask("first", call("change", { edits: [{ ref: "a", old: "Museum", new: "Castle" }] })); // starts the worker: in no test's time
});
after(() => turns.close());

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
/** Exo calls `tool` on what it last read, and gives back why not when it is refused. */
const call = (tool: string, asked: object) =>
  `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__${tool}({ revision, ...${JSON.stringify(asked)} }).catch((error) => ({ refused: String(error.message) }));`;
/** Several such calls in one script, none of them refused; gives what the last one answered. */
const calls = (...all: readonly (readonly [tool: string, asked: object])[]) =>
  `let told; ${all.map(([tool, asked]) => `told = await tools.${TOOLS}__${tool}({ revision: (await tools.${TOOLS}__read({})).revision, ...${JSON.stringify(asked)} });`).join("\n")}\nreturn { revision: told.revision };`;
const added = (ref: string, words: string, before?: string) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words }, ...(before !== undefined && { before }) });

type Page = Awaited<ReturnType<typeof turns.surface>>["page"];
/** Why, by block: of what Exo did last, of its moves, and of what it added that is still its own. `null`: it gave no reason. */
const saidBy = async (page: Page) => {
  const { blocks } = await page.round();
  return {
    did: Object.fromEntries(blocks.map(({ ref, why = null }) => [ref, why])),
    moved: Object.fromEntries(blocks.flatMap(({ ref, moved, whyMoved = null }) => (moved ? [[ref, whyMoved]] : []))),
    added: Object.fromEntries((await page.read()).blocks.flatMap(({ ref, added: its }) => (its === undefined ? [] : [[ref, its.why ?? null]]))),
  };
};

void it("each tool that changes the surface takes a few words of why; without them all is as before", async () => {
  const { page, ask } = await turns.surface("Ann", line("a", "Museum"), line("b", "Tram"), line("c", "Lunch"), insert("t", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Start" }));
  await ask("all", calls(
    ["insert", { blocks: [added("d", "Umbrella")], why: "It rains all morning" }],
    ["change", { edits: [{ ref: "a", old: "Museum", new: "Castle" }], why: "The museum is closed" }],
    ["move", { moves: [{ ref: "b", before: "a" }], why: "It leaves first" }],
    ["value", { edits: [{ ref: "t", field: "value", value: "10:00" }], why: " Doors open\nat ten " }],
    ["remove", { refs: ["c"], why: "Lunch is on the tram" }],
    ["mark", { marks: [{ ref: "a", priority: "high" }], why: "The day turns on it" }],
    ["insert", { blocks: [added("e", "Coat")] }],
  ));
  assert.deepEqual(await saidBy(page), {
    did: { a: "The museum is closed", b: null, t: "Doors open at ten", c: "Lunch is on the tram", d: null, e: null },
    moved: { b: "It leaves first" },
    added: { d: "It rains all morning", e: null },
  });
});

void it("too many words of why are refused in words Exo can act on, and nothing is changed", async () => {
  const { page, ask } = await turns.surface("Lea", line("a", "Castle"));
  const { revision } = await page.read();
  const [long] = await ask("long", call("change", { edits: [{ ref: "a", old: "Castle", new: "Park" }], why: "so ".repeat(60) }));
  assert.match(long?.refused ?? "", /why.*179 letters.*at most 100.*Nothing was changed/);
  assert.equal((await page.read()).revision, revision);
});

void it("rule: the words are those of the act a mark speaks of, or none: not of an earlier change that was then removed, moved or changed again", async () => {
  const { page, ask } = await turns.surface("Finn", line("gone", "Museum at 9"), line("moved", "Tram at 9"), line("twice", "Lunch at 9"), line("own", "Taxi"), line("both", "Fado at 9"), line("end", "Hotel"));
  const [nine, ten] = [["gone", "moved", "twice", "both"].map((ref) => ({ ref, old: "9", new: "10" })), "Doors open at ten"];
  await ask("one round", calls(
    ["change", { edits: nine, why: ten }],
    ["remove", { refs: ["gone"] }],
    ["move", { moves: [{ ref: "moved" }] }],
    ["change", { edits: [{ ref: "twice", old: "10", new: "ten" }] }],
    ["change", { edits: [{ ref: "own", old: "Taxi", new: "Red taxi" }], why: "Easier to find" }],
    ["remove", { refs: ["own"], why: "We walk" }],
    ["move", { moves: [{ ref: "both" }], why: "It starts last" }],
  ));
  assert.deepEqual(await saidBy(page), { did: { gone: null, moved: ten, twice: null, own: "We walk", both: ten }, moved: { moved: null, both: "It starts last" }, added: {} });
});

void it("a Keep or a priority alone has its own reason beside its mark, not that of a change Exo took back", async () => {
  const { page, ask } = await turns.surface("Gus", line("kept", "Museum"), line("high", "Tram"), line("back", "Lunch at 9"), line("bare", "Hotel"));
  await ask("marks", calls(
    ["mark", { marks: [{ ref: "kept", keep: "words" }], why: "You chose it" }],
    ["mark", { marks: [{ ref: "high", priority: "high" }], why: "It leaves first" }],
    ["change", { edits: [{ ref: "back", old: "9", new: "10" }], why: "Opens at ten" }],
    ["change", { edits: [{ ref: "back", old: "10", new: "9" }], why: "It was right" }],
    ["mark", { marks: [{ ref: "back", priority: "low" }], why: "Any time will do" }],
    ["mark", { marks: [{ ref: "bare", priority: "low" }] }],
  ));
  const { on } = marksOf((await page.round()).blocks, (await page.read()).blocks.map(({ ref, type, value, words, parent }) => ({ ref, type, value, words, parent })));
  assert.deepEqual([...on].map(([ref, { what, why = null }]) => [ref, what, why]), [
    ["kept", "marked", "You chose it"], ["high", "marked", "It leaves first"], ["back", "marked", "Any time will do"], ["bare", "marked", null],
  ]);
});

void it("a Keep or a priority that still counts as Exo's has its own reason, not that of the other one, which a person or Exo itself set back since", async () => {
  const { page, ask } = await turns.surface("Hal", line("kept", "Museum"), line("high", "Tram"), line("undone", "Lunch"));
  const [chosen, first] = ["You chose it", "It leaves first"];
  await ask("marks", calls(
    ["mark", { marks: [{ ref: "kept", keep: "words" }, { ref: "undone", keep: "words" }], why: chosen }],
    ["mark", { marks: [{ ref: "kept", priority: "high" }, { ref: "undone", priority: "high" }, { ref: "high", priority: "high" }], why: first }],
    ["mark", { marks: [{ ref: "high", keep: "words" }], why: chosen }],
    ["mark", { marks: [{ ref: "undone", priority: null }], why: "It can wait" }],
  ));
  assert.ok((await page.act({ do: "priority", ref: "kept", priority: "low" })).ok);
  assert.ok((await page.act({ do: "keep", ref: "high", keep: null })).ok);
  assert.deepEqual((await saidBy(page)).did, { kept: chosen, high: first, undone: chosen });
});

void it("whole sections written back give their reason to what was changed and to what is new", async () => {
  const { page, ask } = await turns.surface("Ben", line("a", "Museum"), line("b", "Tram"));
  await ask("back", reads("a"), ({ parts = [] }) => {
    const [part] = parts;
    assert.ok(part);
    const blocks = [...part.section.blocks.map((block) => (block.ref === "a" ? { ...block, words: { "": "Castle" } } : block)), { ...added("c", "Lunch"), parent: null }];
    return `return await tools.${TOOLS}__write(${JSON.stringify({ parts: [{ ...part, section: { ...part.section, blocks } }], why: "One plan for rain" })});`;
  });
  assert.deepEqual(await saidBy(page), { did: { a: "One plan for rain", c: null }, moved: {}, added: { c: "One plan for rain" } });
});

void it("a block Exo added says so in later rounds too, with its first reason; a person's Keep leaves it Exo's, their change of its contents makes it theirs for good", async () => {
  const { page, ask, person, session } = await turns.surface("Cleo", line("a", "Museum"));
  await ask("adds", call("insert", { blocks: [added("typed", "Umbrella"), added("ticked", "Coat"), added("kept", "Boots")], why: "It rains" }));
  await ask("later", call("change", { edits: [{ ref: "typed", old: "Umbrella", new: "Big umbrella" }, { ref: "a", old: "Museum", new: "Castle" }], why: "Two share it" }));
  assert.ok((await page.act({ do: "keep", ref: "kept", keep: "words" })).ok);
  const all = { typed: "It rains", ticked: "It rains", kept: "It rains" };
  assert.deepEqual(await saidBy(page), { did: { a: "Two share it", typed: "Two share it" }, moved: {}, added: all });
  await (await (await page.text("typed")).typist()).type("One ");
  assert.ok((await page.act({ do: "text", ref: "ticked", old: "Coat", new: "Warm coat" })).ok);
  assert.deepEqual((await saidBy(page)).added, { kept: "It rains" });
  await ask("again", call("change", { edits: [{ ref: "ticked", old: "Warm", new: "Dry" }], why: "It rains more" }));
  const other = await clientOf(turns.server, await personAt(turns.server, "Dora"), session, context, "her page");
  assert.deepEqual((await saidBy(other)).added, { kept: "It rains" }, `still theirs, and ${person.name}'s page is not the only one that says so`);
});

void it("a reason goes with its change: taken back it is gone, and Undo and Put back bring back the right one or none", async () => {
  const { page, ask } = await turns.surface("Eve", line("a", "Museum"), line("b", "Tram"));
  await ask("one", call("insert", { blocks: [added("c", "Umbrella")], why: "It rains" }));
  await ask("two", calls(
    ["change", { edits: [{ ref: "a", old: "Museum", new: "Castle" }], why: "Closed" }],
    ["remove", { refs: ["b"], why: "On strike" }],
    ["remove", { refs: ["c"], why: "The sun is out" }],
  ));
  const { rounds } = await page.round();
  assert.deepEqual(await saidBy(page), { did: { a: "Closed", b: "On strike", c: "The sun is out" }, moved: {}, added: {} });
  assert.ok((await page.operate("back", { do: "undo", rounds, refs: ["a"] })).ok);
  assert.ok((await page.act({ do: "putBack", ref: "c" })).ok);
  assert.deepEqual(await saidBy(page), { did: { b: "On strike" }, moved: {}, added: { c: "It rains" } });
  assert.ok((await page.act({ do: "undo", operation: "back" })).ok);
  assert.deepEqual((await saidBy(page)).did, { a: "Closed", b: "On strike" });
  assert.ok((await page.act({ do: "undo", rounds, refs: ["a", "b"] })).ok);
  assert.deepEqual(await saidBy(page), { did: {}, moved: {}, added: { c: "It rains" } });
});
