// Keep, split, join, put back, priority and undo through the surface's server methods on Pi Roam's offline test server:
// each one save, with others typing in the same line, and the same after a restart.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { refused, type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain, table } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

type Client = Awaited<ReturnType<typeof clientOf>>;
type Edit = Parameters<Client["act"]>[0];
const line = (ref: string, words: string) => insert(ref, plain, { "": words });
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
const keep = (ref: string, what: "words" | "value" | null = "words") => ({ do: "keep", ref, keep: what }) as const;
const undo = (operation: string) => ({ do: "undo", operation }) as const;
const priority = (ref: string, to: "high" | "low" | null) => ({ do: "priority", ref, priority: to }) as const;
const move = (ref: string, before: string | null) => ({ do: "move", ref, parent: null, before }) as const;
const value = (ref: string, field: string, to: unknown) => ({ do: "value", ref, field, value: to }) as const;
const amount: BlockBody = { type: "input", text: true, value: { holds: "number", value: 20, unit: "$" } };

const all = async (surface: SessionId) => ({ mine: await clientOf(server, ann, surface), his: await clientOf(server, bob, surface), exo: await clientOf(server, exoOf(surface), surface) });
async function surfaceWith(...edits: Edit[]) {
  const surface = await newSurface(server, ann);
  const clients = await all(surface);
  assert.deepEqual(await clients.mine.act(...edits), { ok: true, revision: 1, repeated: false });
  // What Exo sends says what it saw last.
  await until(clients.exo.live, ({ revision }) => revision === 1, within("the revision Exo has seen", context));
  return { surface, ...clients };
}
/** The outline with every block's words, from the saved rows; each is what its own text says. */
const shown = async (client: Client) => {
  const { blocks } = await client.read();
  for (const { ref, words } of blocks) assert.equal(await (await client.text(ref)).words(), words[""], `the plain words of ${ref} are its text's`);
  return blocks.map(({ ref, words }) => `${ref} ${words[""] ?? ""}`);
};
/** Takes `edits` as the operation `id`, which is one revision. */
const taken = async (client: Client, id: string, ...edits: Edit[]) => {
  const { revision } = await client.read();
  assert.deepEqual(await client.operate(id, ...edits), { ok: true, revision: revision + 1, repeated: false });
};
/** Asserts a refusal with `code` that left every saved row as it was, and answers what the author is told. */
const told = async (surface: SessionId, client: Client, code: string, ...edits: Edit[]) => {
  const rows = storedRows(server.dataDir, surface);
  const outcome = await client.act(...edits);
  assert.ok(!outcome.ok, JSON.stringify(edits));
  assert.equal(outcome.code, code, outcome.say);
  assert.deepEqual(storedRows(server.dataDir, surface), rows, "a refusal saves nothing");
  return outcome.say;
};
/** Someone who typed `text` at the start of a line, and Pi Roam's own anchor of each of its letters. */
const typing = async (client: Client, ref: string, text: string) => {
  const typist = await (await client.text(ref)).typist();
  const sent = typist.batch(text);
  assert.deepEqual(await typist.send(sent), { kind: "applied" });
  const id = (n: number): [string, number] => [`${sent.client.toString(36)}.0`, n];
  return { ...typist, at: (letter: string) => ({ lineage: sent.lineage, start: id(text.indexOf(letter)), end: id(text.indexOf(letter)) }) };
};

void it("acceptance-keep-refused, -locked, -exo-lift: Exo is told what Keep holds and the surface stays as it is; a person goes on", async () => {
  const { surface, mine, exo } = await surfaceWith(line("b1", "Pack bags"), line("b2", "Book taxi"), insert("sum", amount, { "": "Taxi" }));
  await taken(mine, "keeps", keep("b1"), keep("sum", "value"));
  for (const edit of [change("b1", "Pack", "Fill"), move("b1", null), { do: "remove", ref: "b1" }, { do: "split", ref: "b1", at: null, made: "b9" }, { do: "join", ref: "b1", into: "b2" }, { do: "join", ref: "b2", into: "b1" }] as const)
    assert.match(await told(surface, exo, "kept", edit), /The block b1 is kept: only a person may change its words, move it or remove it.*You may still comment/);
  assert.match(await told(surface, exo, "kept", value("sum", "value", 25)), /The block sum is kept with its value/);
  await told(surface, exo, "kept", priority("sum", "low"));
  assert.match(await told(surface, exo, "kept", keep("b1", null)), /a person kept it/);
  await taken(exo, "beside", priority("b1", "high"), change("b2", "taxi", "bus"));
  assert.match(await told(surface, mine, "kept", { do: "remove", ref: "b1" }), /stop keeping it before you remove it/);
  await taken(mine, "lift", keep("b1", null), { do: "remove", ref: "b1" });
});

void it("rule: a Keep set while Exo moves a line and changes its value over many saves: once it is kept, neither follows", async () => {
  const { mine, exo } = await surfaceWith(insert("sum", amount, { "": "Taxi" }), line("b1", "one"));
  let [last, ended] = [0, false];
  const editing = (async () => {
    for (let n = 1; n <= 10_000; n++) {
      const outcome = await exo.act(value("sum", "value", n), move("sum", n % 2 === 0 ? "b1" : null));
      ended = !outcome.ok;
      if (!outcome.ok) return outcome.code;
      last = n;
    }
    return "never refused";
  })();
  while (last < 5 && !ended) await new Promise((done) => setTimeout(done, 5));
  const kept = await mine.act(keep("sum", "value"));
  assert.ok(kept.ok);
  const { revision, blocks } = await mine.read();
  assert.equal(await editing, "kept");
  assert.deepEqual([(await mine.read()).revision, blocks.find(({ ref }) => ref === "sum")?.value["value"]], [kept.revision, last]);
  assert.equal(revision, kept.revision);
});

void it("rule: a split at the letter someone marked holds while others type before it; it, its undo and its redo are one save each, also after a restart", async () => {
  const { surface, mine, his } = await surfaceWith(line("b1", ""), line("b2", "next"));
  const typed = await typing(mine, "b1", "Pack bags");
  const other = await typing(his, "b1", "Now: ");
  await taken(mine, "split", { do: "split", ref: "b1", at: typed.at("b"), made: "n1" });
  assert.deepEqual(await shown(mine), ["b1 Now: Pack ", "n1 bags", "b2 next"]);
  await other.type("really ");
  assert.match(await told(surface, mine, "changed", undo("split")), /The block b1 was changed since/);
  await taken(his, "back", change("b1", "really ", ""));
  await taken(mine, "undone", undo("split"));
  assert.deepEqual(await shown(mine), ["b1 Now: Pack bags", "b2 next"]);
  server = await server.restart(context);
  const again = await all(surface);
  await taken(again.mine, "redone", undo("undone"));
  assert.deepEqual(await shown(again.his), ["b1 Now: Pack ", "n1 bags", "b2 next"]);
  assert.match(await told(surface, again.mine, "changed", { do: "split", ref: "b1", at: typed.at("b"), made: "n2" }), /The block b1 was changed/, "that letter is in the other line now");
  await told(surface, again.mine, "changed", { do: "split", ref: "b1", at: { ...typed.at("P"), lineage: "another" }, made: "n2" });
  await taken(again.mine, "end", { do: "split", ref: "b2", at: null, made: "n2" });
  await told(surface, again.mine, "invalid", { do: "split", ref: "b2", at: null, made: "n2" });
  assert.deepEqual(await shown(again.mine), ["b1 Now: Pack ", "n1 bags", "b2 next", "n2 "]);
});

void it("rule: a split at a mark Pi Roam refuses for another reason than that it is gone fails with that reason, not as changed, and saves nothing", async () => {
  const { surface, mine } = await surfaceWith(line("b1", ""));
  const typed = await typing(mine, "b1", "\u{1F600}");
  const rows = storedRows(server.dataDir, surface);
  await refused(mine.act({ do: "split", ref: "b1", at: typed.at("\uDE00"), made: "n1" }), "invalid", "textSplitsCharacter");
  assert.deepEqual(storedRows(server.dataDir, surface), rows);
});

void it("rule: while someone types in a line, it is split and joined again and again, and no letter is lost or doubled", async () => {
  const { mine, his } = await surfaceWith(line("b1", ""));
  const typed = await typing(mine, "b1", "Pack|bags");
  const other = await (await his.text("b1")).typist();
  const bobs = { types: true };
  const going = (async () => {
    let sent = 0;
    for (; bobs.types; sent++) assert.deepEqual(await other.type("x"), { kind: "applied" });
    return sent;
  })();
  const told: string[] = [];
  for (let n = 0; n < 8; n++) {
    const split = await mine.act({ do: "split", ref: "b1", at: n === 0 ? typed.at("k") : null, made: `n${String(n)}` });
    const joined = await mine.act({ do: "join", ref: `n${String(n)}`, into: "b1" });
    for (const outcome of [split, joined]) if (!outcome.ok) told.push(outcome.say);
  }
  bobs.types = false;
  const sent = await going;
  assert.deepEqual(told, []);
  assert.ok(sent > 10, `${String(sent)} batches`);
  assert.deepEqual(await shown(mine), [`b1 ${"x".repeat(sent)}Pack|bags`]);
});

void it("rule: a join and its undo are one save each, through a restart; what the joined line held stays, and it is no removed block", async () => {
  const { surface, mine, his } = await surfaceWith(line("b1", "Pack"), insert("b2", { type: "text", text: true, value: { as: "bullet" } }, { "": " bags" }), insert("c", plain, { "": "red" }, "b2"));
  await typing(his, "b1", "Now: ");
  await taken(mine, "join", { do: "join", ref: "b2", into: "b1" });
  assert.deepEqual(await shown(mine), ["b1 Now: Pack bags", "c red"]);
  assert.match(await told(surface, mine, "gone", { do: "putBack", ref: "b2" }), /joined to another/);
  server = await server.restart(context);
  const again = await all(surface);
  await taken(again.mine, "undone", undo("join"));
  assert.deepEqual(await shown(again.mine), ["b1 Now: Pack", "b2  bags", "c red"]);
  assert.equal((await again.mine.read()).blocks[2]?.parent, "b2");
});

void it("rule: a removed block is put back with what it held after a restart, whoever removed it, and takes typing again", async () => {
  const { surface, exo } = await surfaceWith(line("b1", "one"), insert("b2", { type: "text", text: true, value: { as: "bullet" } }, { "": "two" }), insert("c", plain, { "": "in it" }, "b2"), line("b3", "three"));
  await taken(exo, "tidy", { do: "remove", ref: "b2" }, change("b3", "three", "3"));
  server = await server.restart(context);
  const again = await all(surface);
  assert.match(await told(surface, again.mine, "gone", { do: "putBack", ref: "c" }), /was removed with b2/);
  await taken(again.mine, "back", { do: "putBack", ref: "b2" });
  assert.deepEqual(await shown(again.mine), ["b1 one", "b2 two", "c in it", "b3 3"]);
  assert.ok(![...storedRows(server.dataDir, surface).keys()].some((key) => key.startsWith("removed")));
  await typing(again.his, "c", "still ");
  assert.deepEqual(await shown(again.mine), ["b1 one", "b2 two", "c still in it", "b3 3"]);
  await told(surface, again.mine, "changed", undo("back"));
  await told(surface, again.mine, "gone", { do: "putBack", ref: "never" });
});

void it("rule: undo of a value, a Keep and a priority leaves words typed since; undo of Exo's words waits for those exact words; each is one save", async () => {
  const { surface, mine, his, exo } = await surfaceWith(insert("sum", amount, { "": "Taxi" }), line("b1", "Pack bags"));
  await taken(mine, "values", value("sum", "value", 25), priority("sum", "high"), keep("sum"));
  await typing(his, "sum", "Night ");
  await taken(mine, "undone", undo("values"));
  const [sum] = (await mine.read()).blocks;
  assert.deepEqual([sum?.value["value"], sum?.priority, sum?.keep, sum?.words[""]], [20, null, null, "Night Taxi"]);
  await taken(exo, "words", change("b1", "Pack", "Fill"));
  await typing(his, "b1", "Now: ");
  assert.match(await told(surface, mine, "changed", undo("words")), /The block b1 was changed since/);
  await taken(his, "own", change("b1", "Now: ", ""));
  server = await server.restart(context);
  const again = await all(surface);
  await taken(again.mine, "changed back", undo("words"));
  assert.deepEqual(await shown(again.mine), ["sum Night Taxi", "b1 Pack bags"]);
});

void it("rule: a priority set while someone types in that line is there after a restart, and so are all the typed words", async () => {
  const { surface, mine, his } = await surfaceWith(line("b1", "bags"));
  const typed = await (await his.text("b1")).typist();
  let [sent, isSet] = [0, false];
  const going = (async () => {
    for (let after = 0; after < 3; sent++) {
      assert.deepEqual(await typed.type("x"), { kind: "applied" });
      if (isSet) after++;
    }
  })();
  while (sent < 3) await Promise.race([going, new Promise((done) => setImmediate(done))]);
  const outcome = await mine.act(priority("b1", "high"));
  isSet = true;
  await going;
  assert.ok(outcome.ok);
  server = await server.restart(context);
  const again = await all(surface);
  assert.deepEqual(await shown(again.mine), [`b1 ${"x".repeat(sent)}bags`]);
  assert.equal((await again.mine.read()).blocks[0]?.priority, "high");
});

void it("rule: a person adds a column of words to a table of three rows, someone fills a cell, the column is dropped and that is undone after a restart: the cell's words are back", async () => {
  const { surface, mine, his } = await surfaceWith(...table("t"));
  const { value: before } = (await mine.read()).blocks[0] ?? {};
  const fields = before?.["fields"] as readonly unknown[];
  await taken(mine, "added", { do: "value", ref: "t", field: "fields", value: [...fields, { id: "when", holds: "words" }], words: [{ slot: "field:when", text: "When" }] });
  assert.deepEqual(await (await (await his.text("t-2", "cell:when")).typist()).type("Monday"), { kind: "applied" });
  await taken(mine, "dropped", value("t", "fields", fields));
  const column = async (client: Client) => (await client.read()).blocks.map(({ words }) => words["field:when"] ?? words["cell:when"]);
  assert.deepEqual(await column(mine), [undefined, undefined, undefined, undefined]);
  server = await server.restart(context);
  const again = await all(surface);
  await taken(again.mine, "back", undo("dropped"));
  assert.deepEqual(await column(again.his), ["When", "", "Monday", ""]);
  assert.equal(await (await again.his.text("t-2", "cell:when")).words(), "Monday");
});

void it("rule: a line someone typed in after Exo read it is not removed by Exo, nor its value changed; Exo types nothing, and is told so", async () => {
  const { surface, his, exo } = await surfaceWith(insert("sum", amount, { "": "Taxi" }));
  await typing(his, "sum", "Night ");
  // `act` names what the page saw last; Exo read revision 1.
  const host = await server.client(exoOf(surface), context);
  const held = await host.get(SurfaceDocument, { session: surface }, context);
  for (const [id, edit] of [["r", { do: "remove", ref: "sum" }], ["v", value("sum", "value", 25)]] as const) {
    const outcome = await held.operate({ id, seen: 1, round: 7, edits: [edit] }, context);
    assert.equal(outcome.ok ? "taken" : outcome.code, "changed");
  }
  await refused((await (await exo.text("sum")).typist()).type("x"), "invalid", "mayNotWrite");
});
