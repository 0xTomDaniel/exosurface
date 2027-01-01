// A kept group on a surface in Pi Roam, in real browsers: shared-page#acceptance-keep-several, -keep-fill and -keep-copy on our own
// page. One server for all; each test has people, browsers and a surface of its own.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, type Insert, plain } from "./every-kind.ts";
import { COPY, inNextRound, KEEP_ALL, keepingOn, STOP } from "./keeping-hands.ts";
import { handleOn } from "./moving-hands.ts";
import { oneServer, skip } from "./one-server.ts";

const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 2 } };
const time: BlockBody = { type: "input", text: true, value: { holds: "time", value: "19:00" } };
const line = (ref: string, words: string, body: BlockBody = plain, parent: string | null = null) => insert(ref, body, { "": words }, parent);
const DAY = [line("day", "Monday", heading), line("bags", "Pack bags"), line("dinner", "", time), line("note", ""), line("last", "Go")];
const keep = { do: "keep", ref: "day", keep: "words", with: ["bags", "dinner", "note"] } as const;

const openSurface = await oneServer();
const open = async (blocks: readonly Insert[]) => {
  const surface = await openSurface(blocks);
  return { ...surface, hers: keepingOn(surface.browser), hand: handleOn(surface.browser) };
};

void it("acceptance-keep-several: four chosen blocks show as one kept group after one press of Keep, for another person too; one press ends it for all", { skip }, async () => {
  const surface = await open(DAY);
  try {
    const { hers, hand } = surface;
    const his = keepingOn((await surface.another("Bob")).browser);
    await surface.putCaret("last");
    await hers.hold("day", "shift");
    await hers.hold("note", "shift");
    await hand.press("bags");
    assert.ok((await hand.items()).includes(KEEP_ALL));
    await hand.choose(KEEP_ALL);
    for (const one of [hers, his]) {
      await one.together(["day", "bags", "dinner", "note"]);
      await one.says("day", "kept together");
      await one.says("bags", "");
    }
    await hers.chosen([]);
    assert.equal((await surface.exo.act({ do: "remove", ref: "bags" })).ok, false);
    await hand.press("bags");
    assert.deepEqual(await hand.items(), ["Comment", "Ask Exo", STOP, COPY, "Priority…", "Turn into…", "Duplicate", "Move down"]);
    await hand.choose(STOP);
    for (const one of [hers, his]) await one.together([]);
    await surface.saved((blocks) => { assert.ok([...blocks.values()].every((block) => block.keep === null)); });
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-keep-fill: Exo's words show in the line that was empty, with Exo's mark, and the group stays kept; a line made in it by Enter is in it, and the person's once they type there", { skip }, async () => {
  const surface = await open([...DAY, keep] as readonly Insert[]);
  try {
    const { hers } = surface;
    await inNextRound(surface, { do: "text", ref: "note", old: "", new: "Bring cash" });
    await surface.says("note", "Bring cash");
    await hers.marked("note");
    await hers.together(["day", "bags", "dinner", "note"]);
    await surface.putCaret("note");
    await surface.press("Enter");
    await surface.saved((blocks) => { assert.equal(blocks.size, 6); });
    const made = (await surface.exo.read()).blocks[4]?.ref ?? "";
    await hers.together(["day", "bags", "dinner", "note", made]);
    assert.ok((await surface.exo.act({ do: "text", ref: made, old: "", new: "Tickets" })).ok);
    await surface.says(made, "Tickets");
    await surface.putCaret(made);
    await surface.typeEach("!");
    await surface.saved((blocks) => { assert.deepEqual([blocks.get(made)?.words[""], blocks.get(made)?.keep?.open, blocks.get("note")?.keep?.open], ["Tickets!", undefined, "always"]); });
    assert.equal((await surface.exo.act({ do: "text", ref: made, old: "Tickets", new: "Keys" })).ok, false);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("acceptance-keep-copy: a blank copy stands below the group, with its words, times and columns, its open lines empty, and is kept too; the first is as it was", { skip }, async () => {
  const columns: BlockBody = { type: "group", text: false, value: { as: "columns" } };
  const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
  const surface = await open([
    line("day", "Monday", heading), line("dinner", "Dinner", time), insert("both", columns, {}), line("left", "", stack, "both"), line("must", "Must see", plain, "left"),
    line("right", "", stack, "both"), line("open", "", plain, "right"), line("last", "Go"), { ...keep, with: ["dinner", "both"] },
  ] as readonly Insert[]);
  try {
    const { hand } = surface;
    assert.ok((await surface.exo.act({ do: "text", ref: "open", old: "", new: "The old mill" })).ok);
    await surface.says("open", "The old mill");
    const was = (await surface.exo.read()).blocks;
    await hand.press("day");
    await hand.choose(COPY);
    await keepingOn(surface.browser).shows(["Monday", "Dinner", "Must see", "The old mill", "Monday", "Dinner", "Must see", "", "Go"]);
    await surface.saved((blocks) => { assert.equal(blocks.size, 15); });
    const all = (await surface.exo.read()).blocks;
    assert.deepEqual(all.filter(({ ref }) => was.some((block) => block.ref === ref)), was);
    const copy = all.slice(7, 14);
    assert.deepEqual(copy.map(({ type, value, words }) => ({ type, value, words })), was.slice(0, 7).map(({ ref, type, value, words }) => ({ type, value, words: ref === "open" ? { "": "" } : words })));
    assert.deepEqual(copy.map(({ parent }) => copy.findIndex(({ ref }) => ref === parent)), [-1, -1, -1, 2, 3, 2, 5]);
    assert.deepEqual([new Set(copy.map((block) => block.keep?.group)).size, copy[0]?.keep?.group === was[0]?.keep?.group, copy.at(-1)?.keep?.open], [1, false, "always"]);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});

void it("Enter in the title of a column of a kept group makes a line that is in the group: shown so, open to Exo until the person types there", { skip }, async () => {
  const columns: BlockBody = { type: "group", text: false, value: { as: "columns" } };
  const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
  const surface = await open([
    line("day", "Monday", heading), insert("both", columns, {}), line("am", "Morning", stack, "both"), line("bag", "Pack", plain, "am"),
    line("pm", "Evening", stack, "both"), line("eat", "Dinner", plain, "pm"), line("last", "Go"), { ...keep, with: ["both"] },
  ] as readonly Insert[]);
  try {
    const { hers } = surface;
    await surface.putCaret("am");
    await surface.press("Enter");
    await surface.saved((blocks) => { assert.equal(blocks.size, 8); });
    const { blocks } = await surface.exo.read();
    const made = blocks.find(({ parent }) => parent === "am")?.ref ?? "";
    assert.notEqual(made, "bag");
    assert.equal(await surface.caret(), `${made}: |`);
    await hers.together(["day", "am", made, "bag", "pm", "eat"]);
    await surface.saved((now) => { assert.deepEqual([now.get(made)?.keep?.group, now.get(made)?.keep?.open], [now.get("am")?.keep?.group, "untyped"]); });
    assert.ok((await surface.exo.act({ do: "text", ref: made, old: "", new: "Tickets" })).ok);
    await surface.says(made, "Tickets");
    await surface.putCaret(made);
    await surface.typeEach("!");
    await surface.saved((now) => { assert.deepEqual([now.get(made)?.words[""], now.get(made)?.keep?.open], ["Tickets!", undefined]); });
    assert.equal((await surface.exo.act({ do: "text", ref: made, old: "Tickets", new: "Keys" })).ok, false);
    assert.deepEqual(surface.errors(), []);
  } finally {
    await surface.close();
  }
});
