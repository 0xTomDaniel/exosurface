// The surface's server methods on Pi Roam's offline test server: the document's rules through the real store, the real
// shared text and a restart.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { person, refused, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceWords } from "../document-contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { StoreObject } from "../surface-store.ts";
import { callout, insert, plain } from "./every-kind.ts";
import { readBack } from "./read-back.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const line = (ref: string, words: string, before: string | null = null) => insert(ref, plain, { "": words }, null, before);
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
async function lines(...words: string[]) {
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.deepEqual(await mine.act(...words.map((text, n) => line(`b${String(n + 1)}`, text))), { ok: true, revision: 1, repeated: false });
  return { surface, mine, exo: await clientOf(server, exoOf(surface), surface) };
}
/** The revision and the order as saved. */
const state = async (client: Client) => {
  const { revision, blocks } = await client.read();
  return { revision, order: blocks.map(({ ref }) => ref) };
};
type Client = Awaited<ReturnType<typeof clientOf>>;
const read = async (client: Client, ...refs: string[]) => Promise.all(refs.map(async (ref) => (await client.text(ref)).words()));

void it("acceptance-two-type: two clients typing in one line at the same moment merge, each batch one revision", async () => {
  const { surface, mine } = await lines("pack bags");
  const bob = await clientOf(server, await personAt(server, "Bob"), surface);
  const [one, two] = [await (await mine.text("b1")).typist(), await (await bob.text("b1")).typist()];
  await Promise.all([one, two].flatMap((typist, n) => Array.from(["first ", "then "][n] ?? "", (key) => typist.type(key))));
  const [words] = await read(mine, "b1");
  assert.ok(words === "first then pack bags" || words === "then first pack bags", words);
  assert.deepEqual(await read(bob, "b1"), [words]);
  assert.equal((await state(mine)).revision, 1 + 11);
  await until(mine.live, ({ revision }) => revision === 12, within("the revision on the page", context));
});

void it("rule: a Keep set between Exo's read and its edit refuses that edit in the same save; the person still types", async () => {
  const { mine, exo } = await lines("Pack bags");
  assert.deepEqual(await read(exo, "b1"), ["Pack bags"]);
  assert.ok((await mine.act({ do: "keep", ref: "b1", keep: "words" })).ok);
  const saved = await mine.read();
  const outcome = await exo.act(change("b1", "Pack", "Fill"));
  assert.ok(!outcome.ok);
  assert.deepEqual([outcome.code, outcome.revision], ["kept", 2]);
  assert.match(outcome.say, /kept/);
  assert.deepEqual([await read(mine, "b1"), await mine.read()], [["Pack bags"], saved]);
  await (await (await mine.text("b1")).typist()).type("Now: ");
  assert.deepEqual([await read(mine, "b1"), (await state(mine)).revision], [["Now: Pack bags"], 3]);
});

void it("rule: Keep and Exo's edits racing over many saves: once a line is kept, no edit of Exo's follows", async () => {
  const { mine, exo } = await lines("0");
  let last = 0;
  const editing = (async () => {
    for (let n = 1; n <= 10_000; n++) {
      if (!(await exo.act(change("b1", String(n - 1), String(n)))).ok) return;
      last = n;
    }
  })();
  while (last < 5) await new Promise((done) => setTimeout(done, 5));
  const kept = await mine.act({ do: "keep", ref: "b1", keep: "words" });
  const [words] = await read(mine, "b1");
  await editing;
  assert.ok(kept.ok);
  assert.deepEqual([await read(mine, "b1"), words, (await state(mine)).revision], [[String(last)], String(last), kept.revision]);
});

void it("rule: the same operation or batch sent again changes nothing, also after a restart, and the version reads as recorded", async () => {
  const { surface, mine, exo } = await lines("Pack bags", "Book taxi");
  const edit = change("b1", "bags", "the bags");
  assert.deepEqual(await exo.operate("once", edit), { ok: true, revision: 2, repeated: false });
  const typist = await (await mine.text("b2")).typist();
  const batch = typist.batch("> ");
  assert.deepEqual([await typist.send(batch), await typist.send(batch)], [{ kind: "applied" }, { kind: "applied" }]);
  const finished = await mine.finish("done");
  assert.ok(finished.ok && finished.version !== null);
  const id = finished.version;
  assert.deepEqual([finished.revision, finished.repeated], [3, false]);
  const version = await mine.version(id);
  assert.deepEqual(readBack(version as { messages: unknown[] }).words, { "b1 ": "Pack the bags", "b2 ": "> Book taxi" });
  await typist.type("really ");
  const live = await mine.read();

  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  assert.deepEqual(await (await clientOf(server, exoOf(surface), surface)).operate("once", edit), { ok: true, revision: 2, repeated: true });
  assert.deepEqual(await again.finish("done"), { ok: true, revision: 3, repeated: true, version: id });
  assert.deepEqual(await again.read(), live);
  assert.deepEqual([live.revision, live.blocks.map(({ ref }) => ref)], [4, ["b1", "b2"]]);
  assert.deepEqual(await read(again, "b1", "b2"), ["Pack the bags", "> really Book taxi"]);
  assert.deepEqual(await again.version(id), version);
});

void it("rule: a text opened first thing after a restart, before its saved log has loaded, opens with its words", async () => {
  const { surface } = await lines("one", "two", "three");
  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  assert.deepEqual(await read(again, "b1", "b2", "b3"), ["one", "two", "three"]);
  await (await (await again.text("b2")).typist()).type("> ");
  assert.deepEqual(await read(again, "b2"), ["> two"]);
});

void it("rule: an operation over several texts is one save: both or neither, and one text may be changed twice", async () => {
  const { mine, exo } = await lines("one", "two");
  assert.deepEqual(await exo.act(change("b1", "one", "ONE"), change("b2", "two", "TWO"), line("b3", "three", "b2")), { ok: true, revision: 2, repeated: false });
  assert.deepEqual([await read(mine, "b1", "b2", "b3"), (await state(mine)).order], [["ONE", "TWO", "three"], ["b1", "b3", "b2"]]);
  for (const edits of [[change("b1", "ONE", "1"), change("b2", "absent", "2")], [change("b2", "absent", "2"), change("b1", "ONE", "1")]]) {
    const outcome = await exo.act(...edits, line("b4", "four"));
    assert.equal(outcome.ok ? "taken" : outcome.code, "changed");
  }
  assert.deepEqual([await read(mine, "b1", "b2"), await state(mine)], [["ONE", "TWO"], { revision: 2, order: ["b1", "b3", "b2"] }]);
  assert.ok((await exo.act(change("b1", "ONE", "first"), change("b2", "TWO", "2"), change("b1", "first", "1"))).ok, "one text twice, in order");
  assert.deepEqual([await read(mine, "b1", "b2"), (await state(mine)).revision], [["1", "2"], 3]);
});

void it("rule: old words that are not in a line, or are there twice, are told as changed; any other refusal of a text fails as the error it is; nothing is saved", async () => {
  const { surface, mine, exo } = await lines("one \u{1F600} one");
  // An author's joining and leaving a text is a row of its log, without words.
  const saved = async () => [await read(mine, "b1"), [...storedRows(server.dataDir, surface)].filter(([key]) => !key.startsWith("words-log "))];
  const before = await saved();
  for (const old of ["absent", "one"]) {
    const outcome = await exo.act(change("b1", old, "two"));
    assert.equal(outcome.ok ? "taken" : outcome.code, "changed");
  }
  for (const who of [mine, exo]) await refused(who.act(change("b1", "\uD83D", "x")), "invalid", "textSplitsCharacter");
  assert.deepEqual(await saved(), before);
});

void it("rule: two texts of one block are changed in one operation, both or neither", async () => {
  const { mine, exo } = await lines("one");
  assert.ok((await mine.act(insert("c", callout, { "": "Bring cash", title: "Mind" }))).ok);
  const both = (title: string) => [{ do: "text", ref: "c", old: "cash", new: "cards" }, { do: "text", ref: "c", slot: "title", old: title, new: "Note" }] as const;
  const words = async () => (await mine.read()).blocks.find(({ ref }) => ref === "c")?.words;
  const refused = await exo.act(...both("absent"));
  assert.equal(refused.ok ? "taken" : refused.code, "changed");
  assert.deepEqual(await words(), { "": "Bring cash", title: "Mind" });
  assert.deepEqual(await exo.act(...both("Mind")), { ok: true, revision: 3, repeated: false });
  assert.deepEqual(await words(), { "": "Bring cards", title: "Note" });
});

void it("rule: joint saves in opposite orders while a person types: nothing lost, nothing waits for ever", async () => {
  const { mine, exo } = await lines("<0>", "<0>");
  const typist = await (await mine.text("b1")).typist();
  const typing = (async () => { for (let n = 0; n < 60; n++) assert.deepEqual(await typist.type("x"), { kind: "applied" }); })();
  for (let n = 1; n <= 15; n++) assert.ok((await exo.act(change("b1", `<${String(n - 1)}>`, `<${String(n)}>`), change("b2", `<${String(n - 1)}>`, `<${String(n)}>`))).ok);
  await typing;
  const both = await Promise.all([
    exo.act(change("b1", "<15>", "<15>p"), change("b2", "<15>", "<15>p")),
    mine.act(change("b2", "<", "q<"), change("b1", "<", "q<")),
  ]);
  assert.deepEqual(both.map(({ ok }) => ok), [true, true]);
  assert.deepEqual([await read(mine, "b1", "b2"), (await state(mine)).revision], [[`${"x".repeat(60)}q<15>p`, "q<15>p"], 1 + 60 + 15 + 2]);
});

void it("rule: the first words of an empty line that someone has open, or had, are taken from an operation, once, and show in the open text", async () => {
  for (const stays of [true, false])
    for (const by of ["exo", "mine"] as const) {
      const clients = await lines("", "Pack bags");
      const bob = await clientOf(server, await personAt(server, "Bob"), clients.surface);
      const open = await bob.text("b1");
      assert.equal(await open.words(), "");
      if (!stays) open.release();
      assert.deepEqual(await clients[by].operate("first", { do: "join", ref: "b2", into: "b1" }), { ok: true, revision: 2, repeated: false }, `${by}, ${stays ? "open" : "left"}`);
      if (stays) assert.equal(await open.words(), "Pack bags");
      assert.deepEqual([await read(clients.mine, "b1"), (await clients.mine.read()).blocks.map(({ words }) => words[""])], [["Pack bags"], ["Pack bags"]]);
    }
});

void it("rule: Exo fills an empty line by an operation, open on a page, left or never opened; sent again, also after a restart, it is taken once; over words it is told changed and saves nothing", async () => {
  for (const how of ["open", "left", "never"]) {
    const { surface, mine, exo } = await lines("");
    const open = how === "never" ? null : await mine.text("b1");
    if (open !== null) assert.equal(await open.words(), "");
    if (how === "left") open?.release();
    assert.deepEqual(await exo.operate("fill", change("b1", "", "Bus at nine")), { ok: true, revision: 2, repeated: false }, how);
    assert.deepEqual(await exo.operate("fill", change("b1", "", "Bus at nine")), { ok: true, revision: 2, repeated: true }, how);
    if (how === "open") assert.equal(await open?.words(), "Bus at nine");
    const plain = async () => [(await mine.read()).revision, (await mine.read()).blocks[0]?.words[""], await (await mine.text("b1")).words()];
    const again = await exo.act(change("b1", "", "Again"), line("b2", "beside"));
    assert.equal(again.ok ? "taken" : again.code, "changed");
    assert.deepEqual(await plain(), [2, "Bus at nine", "Bus at nine"]);
    server = await server.restart(context);
    const [his, exos] = [await clientOf(server, ann, surface), await clientOf(server, exoOf(surface), surface)];
    assert.deepEqual(await exos.operate("fill", change("b1", "", "Bus at nine")), { ok: true, revision: 2, repeated: true }, how);
    assert.deepEqual(await read(his, "b1"), ["Bus at nine"]);
    assert.ok((await his.act(change("b1", "Bus at nine", ""))).ok);
    assert.deepEqual(await exos.act(change("b1", "", "Tram")), { ok: true, revision: 4, repeated: false }, "a line its person emptied is empty");
    assert.deepEqual(await read(his, "b1"), ["Tram"]);
  }
});

void it("rule: a person's first letters and Exo's first words for one line at the same moment: every letter typed is saved, and Exo's words only where they came first", async () => {
  for (let n = 0; n < 24; n++) {
    const { mine, exo } = await lines("");
    const typist = await (await mine.text("b1")).typist();
    const type = () => typist.type("Mine");
    const fill = () => exo.act(change("b1", "", "Exo's"));
    // Told apart by the revision: were Exo second and taken, it would be 3.
    const [typed, filled] = n % 2 === 0 ? await Promise.all([type(), fill()]) : await Promise.all([fill(), type()]).then(([one, two]) => [two, one] as const);
    assert.deepEqual(typed, { kind: "applied" });
    const { revision, blocks } = await mine.read();
    const now = [filled.ok ? "taken" : filled.code, filled.revision, revision, blocks[0]?.words[""], blocks[0]?.changedBy.kind];
    assert.deepEqual(now, filled.ok ? ["taken", 2, 3, "MineExo's", "person"] : ["changed", 2, 2, "Mine", "person"]);
    assert.deepEqual(await read(mine, "b1"), [blocks[0]?.words[""]]);
  }
  // The letters were typed on the empty line, and reach the server after Exo's words.
  const { mine, exo } = await lines("");
  const typist = await (await mine.text("b1")).typist();
  const letters = typist.batch("Mine");
  assert.ok((await exo.act(change("b1", "", "Exo's"))).ok);
  assert.deepEqual(await typist.send(letters), { kind: "applied" });
  assert.deepEqual(await read(mine, "b1"), ["MineExo's"]);
});

void it("rule: a removed block takes no typing and starts no text again", async () => {
  const { mine, exo } = await lines("one");
  const typist = await (await mine.text("b1")).typist();
  assert.ok((await exo.act({ do: "remove", ref: "b1" })).ok);
  await refused(typist.type("x"), "invalid", "gone");
  await refused((await mine.text("never")).words(), "invalid", "gone");
  assert.equal((await state(mine)).revision, 2);
});

void it("rule: a person undoes Exo's act by its id: its removed line is back with its words and takes typing, its move is back in place", async () => {
  const { surface, mine, exo } = await lines("one", "two", "three");
  assert.ok((await exo.operate("tidy", { do: "remove", ref: "b1" }, { do: "move", ref: "b3", parent: null, before: "b2" })).ok);
  assert.deepEqual((await state(mine)).order, ["b3", "b2"]);
  assert.ok((await (await (await mine.text("b2")).typist()).type("> ")).kind === "applied");
  assert.deepEqual(await mine.operate("back", { do: "undo", operation: "tidy" }), { ok: true, revision: 4, repeated: false });
  assert.deepEqual([(await state(mine)).order, await read(mine, "b1", "b2", "b3")], [["b1", "b2", "b3"], ["one", "> two", "three"]]);
  assert.ok(![...storedRows(server.dataDir, surface).keys()].some((key) => key.startsWith("removed")));
  await (await (await mine.text("b1")).typist()).type("again ");
  assert.deepEqual(await read(exo, "b1"), ["again one"]);
  const none = await exo.act({ do: "undo", operation: "never" });
  assert.equal(none.ok ? "taken" : none.code, "gone");
});

void it("rule: an emptied column with a title stays and one without goes: the title is read in the save itself", async () => {
  const { mine, exo } = await lines("top");
  const stack: BlockBody = { type: "group", text: true, value: { as: "stack" } };
  assert.deepEqual(await mine.act(insert("cols", { type: "group", text: false, value: { as: "columns" } }, {}), insert("c1", stack, { "": "Costs" }, "cols"), insert("c2", stack, { "": "" }, "cols"),
    insert("x", plain, { "": "x" }, "c1"), insert("y", plain, { "": "y" }, "c2")), { ok: true, revision: 2, repeated: false });
  assert.ok((await exo.act({ do: "move", ref: "x", parent: null, before: null })).ok);
  assert.deepEqual((await state(mine)).order, ["b1", "cols", "c1", "c2", "y", "x"]);
  assert.ok((await exo.act({ do: "move", ref: "y", parent: null, before: null })).ok);
  // The bare one went, and the other, alone now, took the columns' place whole.
  assert.deepEqual((await state(mine)).order, ["b1", "c1", "x", "y"]);
  assert.deepEqual(await read(mine, "c1"), ["Costs"]);
});

void it("rule: only those who may read a surface read its words, and only those who may write type", async () => {
  const { surface, mine } = await lines("one");
  const things = await thingsStore(server.host, context);
  const viewer = await person(server, { name: "Vic", in: [things.pi], role: "viewer" }, context);
  const stranger = await person(server, { name: "Sam" }, context);
  const client = async (who: typeof viewer) => (await server.client(who, context)).get(SurfaceWords, { session: surface, ref: "b1", slot: "", page: "a page" }, context);
  await assert.rejects(client(stranger), /access/);
  const held = await client(viewer);
  const { client: number, snapshot } = await held.wordsOpen({}, context);
  assert.equal(snapshot.text, "one");
  await refused(held.wordsEdit({ lineage: snapshot.lineage, client: number, seq: 1, mutations: [[2, null, 0, `${number.toString(36)}.0`, 0, "x"]] }, context), "invalid", "mayNotWrite");
  assert.equal((await state(mine)).revision, 1);
});

void it("rule: a forgotten surface leaves none of its texts, versions or work behind", async () => {
  const { surface, mine } = await lines("private words");
  assert.ok((await mine.finish("done")).ok);
  assert.ok(storedRows(server.dataDir, surface).size >= 7);
  await server.host.root(async (ctx) => (await ctx.get(StoreObject, {})).forget({ session: surface }, ctx), context);
  assert.deepEqual([...storedRows(server.dataDir, surface).keys()], []);
});

void it("rule: a round of Exo's is read back whole after a restart: each block it changed as it was, words included", async () => {
  const { surface, mine, exo } = await lines("Pack bags", "Book taxi", "Old line");
  assert.ok((await mine.act({ do: "value", ref: "b2", field: "as", value: "bullet" })).ok);
  await until(exo.live, ({ revision }) => revision === 2, within("the revision Exo has seen", context));
  assert.ok((await exo.operate("round", change("b1", "Pack", "Fill"), change("b1", "Fill", "Find"), { do: "value", ref: "b2", field: "as", value: "caption" },
    { do: "remove", ref: "b3" }, line("b4", "New", "b2"))).ok);
  assert.deepEqual(await read(mine, "b1", "b4"), ["Find bags", "New"]);
  server = await server.restart(context);
  const rows = storedRows(server.dataDir, surface);
  const saved = (table: string, end: string) => JSON.parse([...rows].find(([key]) => key.startsWith(table) && key.endsWith(end))?.[1] ?? "null") as Record<string, unknown>;
  const by = { kind: "person", person: ann.person, name: "Ann" };
  const was = (words: object, value: object, before: string | null, at: number) =>
    ({ type: "text", value, slots: [""], words, keep: null, priority: null, parent: null, before, author: by, changedBy: by, at, changedBefore: null, moves: [] });
  const only = { place: null, how: null, slots: [], fields: [], keep: false, priority: false };
  const { changed, author, revision, seen, round, cause } = saved("operations", " round");
  assert.deepEqual([author, revision, seen, round, cause], [{ kind: "exo", session: surface }, 3, 2, 7, "asked"]);
  assert.deepEqual(changed, [
    { ref: "b1", was: was({ "": "Pack bags" }, { as: "plain" }, "b2", 1), ...only, slots: [""], left: { "": "Find bags" } },
    { ref: "b2", was: was({}, { as: "bullet" }, "b3", 2), ...only, fields: ["as"] },
    { ref: "b3", was: was({ "": "Old line" }, { as: "plain" }, null, 1), ...only, place: "removed", how: "removed" },
    { ref: "b4", was: null, ...only, place: "made", left: { "": "New" } },
  ]);
  const gone = saved("removed", " b3");
  assert.deepEqual([gone["how"], gone["was"], gone["by"], gone["operation"], gone["root"]], ["removed", was({ "": "Old line" }, { as: "plain" }, null, 1), { kind: "exo", session: surface }, "round", "b3"]);
});

for (const [what, before, size] of [["one of 70,000 letters", 0, 70_000], ["one of 17,000 after sixty of 800", 60, 17_000]] as const) {
  const long = "long ".repeat(size / 5);
  const typedBefore = "word ".repeat(160);
  /** One short line, `before` batches typed into it, and the typist who goes on. */
  const typedLine = async () => {
    const { surface, mine } = await lines("end");
    const bob = await clientOf(server, await personAt(server, "Bob"), surface);
    const typist = await (await bob.text("b1")).typist();
    for (let n = 0; n < before; n++) assert.deepEqual(await typist.type(typedBefore), { kind: "applied" });
    return { surface, mine, typist, words: `${typedBefore.repeat(before)}end` };
  };
  void it(`rule: a pasted batch is saved with its revision and who changed the line, however long: ${what}`, async () => {
    const { mine, typist } = await typedLine();
    assert.deepEqual(await typist.type(long), { kind: "applied" });
    assert.deepEqual(await read(mine, "b1"), [`${typedBefore.repeat(before)}${long}end`]);
    const { revision, blocks } = await mine.read();
    assert.deepEqual([revision, blocks[0]?.at, blocks[0]?.changedBy.kind === "person" ? blocks[0].changedBy.name : "Exo"], [2 + before, 2 + before, "Bob"]);
  });
  void it(`rule: someone who may only read cannot save a batch, however long: ${what}`, async () => {
    const { surface, mine, words } = await typedLine();
    const viewer = await person(server, { name: "Vic", in: [(await thingsStore(server.host, context)).pi], role: "viewer" }, context);
    const typist = await (await (await clientOf(server, viewer, surface)).text("b1")).typist();
    const saved = await mine.read();
    await refused(typist.type(long), "invalid", "mayNotWrite");
    assert.deepEqual([await read(mine, "b1"), await mine.read()], [[words], saved]);
  });
  void it(`rule: an operation of Exo's writes a text once, however long: ${what}`, async () => {
    const { surface, mine, words } = await typedLine();
    const exo = await clientOf(server, exoOf(surface), surface);
    assert.deepEqual(await exo.act(change("b1", "end", long)), { ok: true, revision: 2 + before, repeated: false });
    assert.deepEqual(await read(mine, "b1"), [words.replace("end", long)]);
  });
}
