// shared-page#change-why, up to the screen: Exo says in a few words why, with its own tools in a turn a person asked for, and the
// surface's document tells it with what Exo did and with what it added. Only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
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
const added = (ref: string, words: string, before?: string) => ({ ref, type: "text", value: { as: "plain" }, words: { "": words }, ...(before !== undefined && { before }) });

type Page = Awaited<ReturnType<typeof turns.surface>>["page"];
/** Why, by block: of what Exo did last, and of what it added that is still its own. `null`: it gave no reason. */
const saidBy = async (page: Page) => ({
  did: Object.fromEntries((await page.round()).blocks.map(({ ref, why = null }) => [ref, why])),
  added: Object.fromEntries((await page.read()).blocks.flatMap(({ ref, added: its }) => (its === undefined ? [] : [[ref, its.why ?? null]]))),
});

void it("each tool that changes the surface takes a few words of why; without them all is as before, and too many are refused in words Exo can act on", async () => {
  const { page, ask } = await turns.surface("Ann", line("a", "Museum"), line("b", "Tram"), line("c", "Lunch"), insert("t", { type: "input", text: true, value: { holds: "time", value: "09:00" } }, { "": "Start" }));
  const why = "It rains all morning";
  const gave = await ask("all",
    call("insert", { blocks: [added("d", "Umbrella")], why }),
    call("change", { edits: [{ ref: "a", old: "Museum", new: "Castle" }], why: "The museum is closed" }),
    call("move", { moves: [{ ref: "b", before: "a" }], why: "It leaves first" }),
    call("value", { edits: [{ ref: "t", field: "value", value: "10:00" }], why: " Doors open\nat ten " }),
    call("remove", { refs: ["c"], why: "Lunch is on the tram" }),
    call("mark", { marks: [{ ref: "a", priority: "high" }], why: "The day turns on it" }),
    call("insert", { blocks: [added("e", "Coat")] }),
  );
  assert.deepEqual(gave.filter(({ refused }) => refused !== undefined), []);
  assert.deepEqual(await saidBy(page), {
    did: { a: "The museum is closed", b: "It leaves first", t: "Doors open at ten", c: "Lunch is on the tram", d: null, e: null },
    added: { d: why, e: null },
  });
  const { revision } = await page.read();
  const [long] = await ask("long", call("change", { edits: [{ ref: "a", old: "Castle", new: "Park" }], why: "so ".repeat(60) }));
  assert.match(long?.refused ?? "", /why.*179 letters.*at most 100.*Nothing was changed/);
  assert.equal((await page.read()).revision, revision);
});

void it("whole sections written back give their reason to what was changed and to what is new", async () => {
  const { page, ask } = await turns.surface("Ben", line("a", "Museum"), line("b", "Tram"));
  await ask("back", reads("a"), ({ parts = [] }) => {
    const [part] = parts;
    assert.ok(part);
    const blocks = [...part.section.blocks.map((block) => (block.ref === "a" ? { ...block, words: { "": "Castle" } } : block)), { ...added("c", "Lunch"), parent: null }];
    return `return await tools.${TOOLS}__write(${JSON.stringify({ parts: [{ ...part, section: { ...part.section, blocks } }], why: "One plan for rain" })});`;
  });
  assert.deepEqual(await saidBy(page), { did: { a: "One plan for rain", c: null }, added: { c: "One plan for rain" } });
});

void it("a block Exo added says so in later rounds too, with its first reason; a person's Keep leaves it Exo's, their change of its contents makes it theirs for good", async () => {
  const { page, ask, person, session } = await turns.surface("Cleo", line("a", "Museum"));
  await ask("adds", call("insert", { blocks: [added("typed", "Umbrella"), added("ticked", "Coat"), added("kept", "Boots")], why: "It rains" }));
  await ask("later", call("change", { edits: [{ ref: "typed", old: "Umbrella", new: "Big umbrella" }, { ref: "a", old: "Museum", new: "Castle" }], why: "Two share it" }));
  assert.ok((await page.act({ do: "keep", ref: "kept", keep: "words" })).ok);
  const all = { typed: "It rains", ticked: "It rains", kept: "It rains" };
  assert.deepEqual(await saidBy(page), { did: { a: "Two share it", typed: "Two share it" }, added: all });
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
  await ask("two",
    call("change", { edits: [{ ref: "a", old: "Museum", new: "Castle" }], why: "Closed" }),
    call("remove", { refs: ["b"], why: "On strike" }),
    call("remove", { refs: ["c"], why: "The sun is out" }));
  const { rounds } = await page.round();
  assert.deepEqual(await saidBy(page), { did: { a: "Closed", b: "On strike", c: "The sun is out" }, added: {} });
  assert.ok((await page.operate("back", { do: "undo", rounds, refs: ["a"] })).ok);
  assert.ok((await page.act({ do: "putBack", ref: "c" })).ok);
  assert.deepEqual(await saidBy(page), { did: { b: "On strike" }, added: { c: "It rains" } });
  assert.ok((await page.act({ do: "undo", operation: "back" })).ok);
  assert.deepEqual((await saidBy(page)).did, { a: "Closed", b: "On strike" });
  assert.ok((await page.act({ do: "undo", rounds, refs: ["a", "b"] })).ok);
  assert.deepEqual(await saidBy(page), { did: {}, added: { c: "It rains" } });
});
