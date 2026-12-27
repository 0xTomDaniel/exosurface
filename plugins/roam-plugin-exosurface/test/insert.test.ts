// Inserting blocks with their words, and values that add texts, through the surface's server methods on Pi Roam's offline
// test server. What fits which kind is the document module's, tested at its own interface; here it meets the real save.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import type { BlockBody } from "../editor/blocks.ts";
import { callout, everyKind, insert, type Insert, plain, table } from "./every-kind.ts";
import { inOrder, readBack } from "./read-back.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

type Client = Awaited<ReturnType<typeof clientOf>>;
async function surfaceFor() {
  const surface = await newSurface(server, ann);
  return { surface, mine: await clientOf(server, ann, surface), exo: await clientOf(server, exoOf(surface), surface) };
}
/** Every block as `client` reads it: what it is, where, whose, and the words of each text it has. */
async function whole(client: Client) {
  const { blocks } = await client.read();
  return Promise.all(blocks.map(async ({ ref, type, value, parent, author, slots }) => {
    const words = await Promise.all(slots.map(async (slot) => [slot, await (await client.text(ref, slot)).words()] as const));
    return { ref, type, value, parent, author, words: Object.fromEntries(words) };
  }));
}
/** The same, from what was asked for. */
const asked = (author: object, edits: readonly Insert[]) => edits.map(({ block: { ref, type, value }, words, parent }) => ({ ref, type, value, parent, author, words }));

void it("rule: Exo and a person insert one of every kind with its words by the same call, and both read it back after a restart", async () => {
  const { surface, mine, exo } = await surfaceFor();
  assert.deepEqual(await exo.act(...everyKind("exo")), { ok: true, revision: 1, repeated: false });
  assert.deepEqual(await mine.act(...everyKind("ann")), { ok: true, revision: 2, repeated: false });
  server = await server.restart(context);
  const all = [...asked({ kind: "exo", session: surface }, everyKind("exo")), ...asked({ kind: "person", person: ann.person, name: "Ann" }, everyKind("ann"))];
  for (const who of [ann, exoOf(surface)]) assert.deepEqual(await whole(await clientOf(server, who, surface)), all);
});

void it("rule: a table with three rows is one operation at one revision, taken once; a bad last row leaves nothing of it", async () => {
  const { surface, mine, exo } = await surfaceFor();
  const before = storedRows(server.dataDir, surface);
  const bad = await exo.act(...table("costs", { cost: { time: "9:00" } }));
  assert.deepEqual([bad.ok ? "taken" : bad.code, bad.revision], ["invalid", 0]);
  assert.match(bad.ok ? "" : bad.say, /costs-3/);
  assert.deepEqual(storedRows(server.dataDir, surface), before);
  assert.deepEqual(await exo.operate("costs", ...table("costs")), { ok: true, revision: 1, repeated: false });
  const saved = storedRows(server.dataDir, surface);
  assert.deepEqual(await exo.operate("costs", ...table("costs")), { ok: true, revision: 1, repeated: true });
  assert.deepEqual(storedRows(server.dataDir, surface), saved);
  assert.deepEqual((await whole(mine)).map(({ ref, words }) => [ref, words]), table("costs").map(({ block, words }) => [block.ref, words]));
});

void it("rule: a refused insert names its block and changes nothing, words included, for Exo and a person alike", async () => {
  const { surface, mine, exo } = await surfaceFor();
  assert.ok((await mine.act(insert("a", plain, { "": "one" }), insert("gone", plain, { "": "old" }), insert("cols", { type: "group", text: false, value: { as: "columns" } }, {}),
    insert("c1", { type: "group", text: true, value: { as: "stack" } }, { "": "Left" }, "cols"), insert("c2", { type: "group", text: true, value: { as: "stack" } }, { "": "Right" }, "cols"))).ok);
  assert.ok((await mine.act({ do: "remove", ref: "gone" })).ok);
  const saved = storedRows(server.dataDir, surface);
  const reserved = (type: string) => ({ type, text: true, value: {} }) as unknown as BlockBody;
  const names: BlockBody = { type: "items", text: true, value: { show: "table", fields: [{ id: "names", holds: "words" }] } };
  const cases: readonly (readonly [string, Insert])[] = [
    ["invalid", insert("n", { type: "text", text: true, value: { as: "heading", level: 9 as 1 } }, { "": "x" })],
    ["invalid", insert("n", callout, { "": "no title" })],
    ["invalid", insert("n", plain, { "": "x", title: "no such place" })],
    ["invalid", insert("n", plain, { "": "half a character \ud83d" })],
    ["place", insert("n", plain, { "": "x" }, "cols")],
    ["gone", insert("n", { type: "button", text: true, value: { action: "go", sends: ["nowhere"], look: "default" } }, { "": "Go" })],
    ["invalid", insert("a", plain, { "": "a ref in use" })],
    ["invalid", insert("gone", plain, { "": "a ref used before" })],
    ["invalid", insert("n", reserved("media"), { "": "x" })],
    ["invalid", insert("n", reserved("link"), { "": "x" })],
    ["invalid", insert("n", names, { "": "x", names: "y", "field:names": "z" })],
  ];
  for (const [code, edit] of cases)
    for (const client of [mine, exo]) {
      const outcome = await client.act(insert("fine", callout, { "": "lost", title: "too" }), { do: "text", ref: "a", old: "one", new: "two" }, edit);
      const { ref } = edit.block;
      assert.deepEqual([outcome.ok ? "taken" : outcome.code, outcome.revision], [code, 2], JSON.stringify(edit));
      assert.match(outcome.ok ? "" : outcome.say, new RegExp(`\\b${ref}\\b`));
    }
  assert.deepEqual(storedRows(server.dataDir, surface), saved);
});

void it("rule: Exo may not insert inside a kept block, however deep, and may under a kept heading; a person may do both", async () => {
  const { mine, exo } = await surfaceFor();
  const bullet: BlockBody = { type: "text", text: true, value: { as: "bullet" } };
  assert.ok((await mine.act(insert("h", { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Plan" }), insert("k", bullet, { "": "kept" }), insert("k1", bullet, { "": "in it" }, "k"),
    { do: "keep", ref: "h", keep: "words" }, { do: "keep", ref: "k", keep: "words" })).ok);
  for (const parent of ["k", "k1"]) {
    const outcome = await exo.act(insert("n", plain, { "": "x" }, parent));
    assert.equal(outcome.ok ? "taken" : outcome.code, "kept");
    assert.match(outcome.ok ? "" : outcome.say, /\bk\b/);
  }
  assert.ok((await exo.act(insert("under", plain, { "": "under the heading" }, null, "k"))).ok);
  assert.ok((await mine.act(insert("n", plain, { "": "mine" }, "k1"))).ok);
  assert.deepEqual((await whole(mine)).map(({ ref, words }) => [ref, words[""]]), [["h", "Plan"], ["under", "under the heading"], ["k", "kept"], ["k1", "in it"], ["n", "mine"]]);
});

void it("rule: Exo names its round with every operation and a person never does", async () => {
  const { surface } = await surfaceFor();
  for (const [who, by] of [[exoOf(surface), {}], [ann, { round: 1, page: "a page" }]] as const) {
    const { operate } = await (await server.client(who, context)).get(SurfaceDocument, { session: surface }, context);
    const outcome = await operate({ id: "one", seen: 0, ...by, edits: [insert("a", plain, { "": "x" })] }, context);
    assert.equal(outcome.ok ? "taken" : outcome.code, "invalid");
    assert.match(outcome.ok ? "" : outcome.say, /round/);
  }
});

void it("rule: a change of a value saves the words of the texts it adds with it, over any left there, and a retry changes nothing", async () => {
  const { surface, mine, exo } = await surfaceFor();
  assert.ok((await exo.act(insert("c", { type: "text", text: true, value: { as: "callout" } }, { "": "Bring cash" }), ...table("t"))).ok);
  const title = async () => (await mine.text("c", "title")).words();
  const titled = (text?: string) => ({ do: "value", ref: "c", field: "titled", value: true, ...(text === undefined ? {} : { words: [{ slot: "title", text }] }) }) as const;
  const untitled = { do: "value", ref: "c", field: "titled" } as const;
  assert.deepEqual(await mine.operate("title", titled("Mind")), { ok: true, revision: 2, repeated: false });
  assert.deepEqual(await mine.operate("title", titled("Mind")), { ok: true, revision: 2, repeated: true });
  assert.equal(await title(), "Mind");
  for (const [text, want] of [["Careful", "Careful"], ["Careful", "Careful"], [undefined, ""], ["", ""], ["Again", "Again"]] as const) {
    const taken = await mine.act(untitled);
    assert.ok(taken.ok);
    // Exo's change says what it saw last.
    await until(exo.live, ({ revision }) => revision >= taken.revision, within("the revision Exo has seen", context));
    const outcome = await exo.act(titled(text));
    assert.ok(outcome.ok, outcome.ok ? "" : outcome.say);
    assert.equal(await title(), want);
  }
  const fields = [{ id: "who", holds: "words" }, { id: "cost", holds: "number" }, { id: "when", holds: "words" }];
  const column = { do: "value" as const, ref: "t", field: "fields", value: fields, words: [{ slot: "field:when", text: "When" }, { ref: "t-2", slot: "cell:when", text: "Monday" }] };
  assert.ok((await mine.act(column)).ok);
  server = await server.restart(context);
  const words = (await whole(await clientOf(server, ann, surface))).map(({ words: { "field:when": head, "cell:when": cell } }) => head ?? cell);
  assert.deepEqual(words, [undefined, "When", "", "Monday", ""]);
});

void it("rule: a person watching the surface never sees a new block without its words", async () => {
  const { mine, exo } = await surfaceFor();
  const last = 25;
  const inserting = (async () => { for (let n = 1; n <= last; n++) assert.ok((await exo.act(insert(`c${String(n)}`, callout, { "": `words ${String(n)}`, title: `title ${String(n)}` }))).ok); })();
  const seen = new Set<string>();
  while (seen.size < last) {
    for (const { ref, slots } of (await mine.read()).blocks) {
      if (seen.has(ref)) continue;
      seen.add(ref);
      assert.deepEqual(slots, ["", "title"]);
      assert.deepEqual([await (await mine.text(ref)).words(), await (await mine.text(ref, "title")).words()], [`words ${ref.slice(1)}`, `title ${ref.slice(1)}`]);
    }
  }
  await inserting;
});

const PARAGRAPH = "word ".repeat(100);

void it("rule: a surface far past the older page's limits is inserted, changed, finished and read back whole, one call of Exo's", async () => {
  const { surface, exo } = await surfaceFor();
  const bullet: BlockBody = { type: "text", text: true, value: { as: "bullet" } };
  const rows = Array.from({ length: 400 }, (_, n) => insert(`r${String(n)}`, { type: "item", text: true, value: { fields: {} } }, { "": `row ${String(n)}`, "cell:who": PARAGRAPH }, "t"));
  const nested = Array.from({ length: 30 }, (_, n) => insert(`n${String(n)}`, bullet, { "": `level ${String(n)}` }, n === 0 ? null : `n${String(n - 1)}`));
  const long = insert("long", plain, { "": "word ".repeat(40_000) });
  const edits = [...table("t"), ...rows, ...nested, long];
  assert.deepEqual(await exo.act(...edits), { ok: true, revision: 1, repeated: false });
  assert.deepEqual(await exo.act({ do: "text", ref: "n29", old: "level 29", new: "the deepest" }, { do: "move", ref: "long", parent: "n29", before: null }), { ok: true, revision: 2, repeated: false });
  const finished = await exo.finish("done");
  assert.ok(finished.ok && finished.version !== null);
  server = await server.restart(context);
  const want = edits.map((edit) => (edit.block.ref === "n29" ? { ...edit, words: { "": "the deepest" } } : edit === long ? { ...edit, parent: "n29" } : edit));
  const mine = await clientOf(server, ann, surface);
  assert.deepEqual(await whole(mine), asked({ kind: "exo", session: surface }, want));
  assert.deepEqual(readBack((await mine.version(finished.version)) as { messages: unknown[] }), inOrder((await mine.read()).blocks));
});

void it("rule: plain lines past the older page's size, count and letters in one call also get their version, whole", async () => {
  const { surface, exo } = await surfaceFor();
  const lines = Array.from({ length: 300 }, (_, n) => insert(`l${String(n)}`, plain, { "": `${String(n)} ${PARAGRAPH}` }));
  assert.ok((await exo.act(...lines)).ok);
  const finished = await exo.finish("done");
  assert.ok(finished.ok && finished.version !== null);
  server = await server.restart(context);
  const mine = await clientOf(server, ann, surface);
  assert.deepEqual(readBack((await mine.version(finished.version)) as { messages: unknown[] }), inOrder((await mine.read()).blocks));
  assert.deepEqual((await mine.read()).blocks.map(({ ref, words }) => [ref, words[""]]), lines.map(({ block, words }) => [block.ref, words[""]]));
});
