// How versions are stored: every one reads back as it was recorded, letter by letter, though each part of them is kept once.
// Through the surface on Pi Roam's offline test server, and for what no surface can hold today through the versions' own two
// calls in a store of Pi Roam's. What a version holds: live-version.test.ts; when there is one: versions.test.ts.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, it } from "node:test";
import { brotliDecompressSync } from "node:zlib";
import { BACKGROUND_CONTEXT as context, bool, createHost, defineFacet, method, nullable, obj, openStore, type PersonId, Server, type SessionId, sqliteBackend, str, unknown } from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { finish, type Surface } from "../../roam-page-code/built/live-document.js";
import { surfacesPlugin } from "../plugin.ts";
import { versionsOf } from "../versions-store.ts";
import { anySurface, randomOf } from "./any-surface.ts";
import { everyKind, insert, plain, table } from "./every-kind.ts";
import { damageVersions, versionRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, personAt, startServer } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(() => server.close(context));

const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);
type Client = Awaited<ReturnType<typeof clientOf>>;
async function surfaceOf(...blocks: Parameters<Client["act"]>) {
  const surface = await newSurface(server, ann);
  const mine = await clientOf(server, ann, surface);
  assert.ok((await mine.act(...blocks)).ok);
  return { surface, mine };
}
const named = (told: { readonly ok: boolean; readonly version?: string | null }): string => {
  assert.ok(told.ok && typeof told.version === "string", JSON.stringify(told));
  return told.version;
};
/** The messages a version of the surface must have now, as the live document makes them of what is read of it. */
async function messagesNow(client: Client, surface: SessionId): Promise<string> {
  const { revision, blocks } = await client.read();
  const now: Surface = { revision, ordered: 0, order: blocks.map(({ ref }) => ref), blocks: new Map(blocks.map((block) => [block.ref, block])) as Surface["blocks"] };
  const texts = new Map(blocks.map(({ ref, words }) => [ref, words]));
  const made = finish(now, { id: "now", author: { kind: "person", person: "p", name: "P" }, time: "now", surface }, { before: null, at: [] }, (ref, slot) => texts.get(ref)?.[slot] ?? "");
  assert.ok(made.ok && made.save?.version);
  return JSON.stringify(made.save.version.messages);
}
const messagesOf = async (client: Client, id: string) => JSON.stringify((await client.version(id))?.messages);

void it("rule: any surface reads back from its versions letter by letter, each as it was at its finish", async () => {
  const kept: { client: Client; id: string; messages: string }[] = [];
  for (const seed of [1, 2, 3]) {
    const random = randomOf(seed);
    const { surface, mine } = await surfaceOf(...anySurface(random, 25));
    kept.push({ client: mine, id: named(await mine.finish("one")), messages: await messagesNow(mine, surface) });
    const { blocks } = await mine.read();
    const gone = blocks[random(blocks.length)]?.ref ?? "";
    assert.ok((await mine.act(line("new", "A new line"), ...table("t"), { do: "remove", ref: gone })).ok);
    kept.push({ client: mine, id: named(await mine.finish("two")), messages: await messagesNow(mine, surface) });
  }
  for (const { client, id, messages } of kept) assert.equal(await messagesOf(client, id), messages);
});

void it("rule: with every piece of a journal finished by itself the versions take a small part of what whole copies would, and the first, a middle and the last are exact after a restart", async () => {
  const note = (day: number, n: number) => line(`note-${String(day)}-${String(n)}`, `Day ${String(day)}, note ${String(n)}: ${"we walked along the river and talked. ".repeat(13)}`);
  const day = (n: number) => [insert(`day-${String(n)}`, { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": `Day ${String(n)}` }), ...[1, 2, 3, 4, 5, 6].map((at) => note(n, at))];
  const { surface, mine } = await surfaceOf(...everyKind("a"), ...[1, 2, 3, 4, 5, 6].flatMap(day));
  const stored = () => versionRows(server.dataDir, surface).reduce((sum, { body }) => sum + body.length, 0);
  const kept = [{ id: named(await mine.finish("first")), messages: await messagesNow(mine, surface), stored: stored() }];
  const pieces: Parameters<Client["act"]>[] = [
    ...[7].flatMap((n) => day(n).map((block): Parameters<Client["act"]> => [block])),
    [{ do: "text", ref: "note-1-1", old: "Day 1,", new: "Day one," }], [{ do: "value", ref: "a-seats", field: "value", value: 5 }],
    [line("in", "In the tab", "a-tab")], [{ do: "remove", ref: "a-table-2" }], [{ do: "move", ref: "note-3-3", parent: null, before: "a-heading" }],
  ];
  for (const [n, piece] of pieces.entries()) {
    assert.ok((await mine.act(...piece)).ok);
    kept.push({ id: named(await mine.finish(`piece ${String(n)}`)), messages: await messagesNow(mine, surface), stored: stored() });
  }
  const [first] = kept;
  assert.ok(first);
  // Measured: 1,000 letters more for a version at most, 36,000 in all; as whole copies 28,000 more for each, 400,000 in all.
  for (const [n, { id, stored }] of kept.entries()) if (n > 0) assert.ok(stored - (kept[n - 1]?.stored ?? 0) < 2_000, `${id} took ${String(stored - (kept[n - 1]?.stored ?? 0))}`);
  const copies = kept.reduce((sum, { messages }) => sum + messages.length, 0);
  assert.ok(stored() < 60_000 && copies > 300_000, `${String(stored())} letters for ${String(copies)}`);
  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  for (const { id, messages } of [first, kept[6], kept.at(-1)].filter((one) => one !== undefined)) assert.equal(await messagesOf(again, id), messages);
});

void it("rule: a part that is damaged or missing, or a damaged row, makes the versions with it unreadable, by their id and what is wrong; others, the surface and its next version are whole", async () => {
  const { surface, mine } = await surfaceOf(line("b1", "Pack bags"), line("b2", "Book taxi"));
  const first = named(await mine.finish("one"));
  assert.ok((await mine.act({ do: "text", ref: "b1", old: "bags", new: "boxes" })).ok);
  const second = named(await mine.finish("two"));
  assert.ok((await mine.act({ do: "text", ref: "b1", old: "boxes", new: "crates" })).ok);
  const third = named(await mine.finish("three"));
  const messages = await messagesOf(mine, third);
  assert.ok((await mine.act(line("b3", "Lock the door"))).ok);
  const fourth = named(await mine.finish("four"));
  const numberOf = (words: string) => Number(versionRows(server.dataDir, surface).find(({ body }) => body.startsWith('"') && body.includes(words))?.name);
  const [bags, boxes, door] = [numberOf("Pack bags"), numberOf("Pack boxes"), numberOf("Lock the door")];
  damageVersions(server.dataDir, surface, bags, "damaged");
  damageVersions(server.dataDir, surface, boxes, null);
  damageVersions(server.dataDir, surface, door, null);
  // On another surface the newest version's own row: it names something that is no number.
  const other = await surfaceOf(line("b1", "Pack bags"));
  const row = named(await other.mine.finish("one"));
  damageVersions(server.dataDir, other.surface, row, JSON.stringify({ messages: ["one"] }));
  server = await server.restart(context);
  const again = await clientOf(server, ann, surface);
  await assert.rejects(again.version(first), new RegExp(`version ${first} .*part ${String(bags)} is damaged`));
  await assert.rejects(again.version(second), new RegExp(`version ${second} .*part ${String(boxes)} is missing`));
  await assert.rejects(again.version(fourth), new RegExp(`version ${fourth} .*part ${String(door)} is missing`));
  assert.equal(await messagesOf(again, third), messages);
  assert.deepEqual((await again.read()).blocks.map(({ words }) => words[""]), ["Pack crates", "Book taxi", "Lock the door"]);
  // A part of the newest version is gone, so the next one keeps it anew.
  assert.ok((await again.act(line("b4", "Feed the cat"))).ok);
  assert.equal(await messagesOf(again, named(await again.finish("five"))), await messagesNow(again, surface));
  const beside = await clientOf(server, ann, other.surface);
  await assert.rejects(beside.version(row), new RegExp(`version ${row} .*its row is damaged`));
  assert.ok((await beside.act(line("b2", "Book taxi"))).ok);
  assert.equal(await messagesOf(beside, named(await beside.finish("two"))), await messagesNow(beside, other.surface));
});

void it("rule: two who finish at one moment get a version each, both whole", async () => {
  const { surface, mine } = await surfaceOf(...everyKind("a"));
  const exo = await clientOf(server, exoOf(surface), surface);
  assert.ok((await exo.act(line("b1", "From Exo"))).ok);
  const ids = (await Promise.all([mine.finish("mine"), exo.endRound(7)])).map(named);
  assert.deepEqual(ids.toSorted(), ["v2", "v2-2"]);
  for (const id of ids) assert.equal(await messagesOf(mine, id), await messagesNow(mine, surface));
});

void it("rule: a store made before versions had parts opens; its versions read back as they were, and so do those made after", async () => {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "exosurface-before-"));
  const dataDir = join(folder, "data");
  await mkdir(join(dataDir, "server"), { recursive: true });
  const file = join(dataDir, "server", "store.sqlite");
  // Made by the plugin as it was at 457cc878: everyKind("a") and a finish, a line more and a finish, by Ann.
  await writeFile(file, brotliDecompressSync(await readFile(join(import.meta.dirname, "fixtures", "before-version-parts.sqlite.br"))));
  const database = new DatabaseSync(file, { readOnly: true });
  const rows = database.prepare('SELECT session, id, body FROM "exosurface.surfaces.surface-store:exosurface.surfaces.versions" ORDER BY id').all().map(({ session, id, body }) => ({ session: session as SessionId, id: String(id), body: String(body) }));
  database.close();
  assert.deepEqual(rows.map(({ id }) => id), ["v1", "v2"]);
  const old = await startServer({ dataDir });
  try {
    const { session, body } = rows[0] ?? { session: "" as SessionId, body: "{}" };
    const { author } = JSON.parse(body) as { author: { person: PersonId } };
    const client = await clientOf(old, { ...ann, person: author.person }, session);
    assert.ok((await client.act(line("c", "After the update"))).ok);
    const made = named(await client.finish("after"));
    assert.equal(await messagesOf(client, made), await messagesNow(client, session));
    for (const { id, body } of rows) assert.equal(JSON.stringify(await client.version(id)), body);
  } finally {
    await old.close(context);
    await rm(folder, { recursive: true, force: true });
  }
});

/** The versions' own two calls in a store of Pi Roam's. `fails`: the save goes wrong after the version was put. */
const Kept = surfacesPlugin.local("test-versions", { version: 1, params: {}, members: { put: method(obj({ session: str<SessionId>(), version: unknown(), fails: bool() })), read: method(obj({ session: str<SessionId>(), id: str() }), nullable(str())) } });
const keeping = defineFacet((host) => {
  host.serve(Kept, (_params, self) => {
    const versions = versionsOf(self);
    return {
      put: ({ session, version, fails }, ctx) => self.tx(async (tx) => {
        await versions.put(tx, session, version as Parameters<typeof versions.put>[2]);
        if (fails) throw new Error("the save failed");
        return null;
      }, ctx),
      read: ({ session, id }, ctx) => self.tx(async (tx) => {
        const told = await versions.read(tx, session, id);
        return told.ok && told.version !== null ? JSON.stringify(told.version) : null;
      }, ctx),
    };
  });
});

void it("rule: a version whose root does not hold what no other component does, or whose words look like data, comes back exact; saves at one moment and one that failed use no number twice", async () => {
  const folder = await mkdtemp(join(await realpath(tmpdir()), "exosurface-versions-"));
  const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(join(folder, "store.db"))), context);
  const host = createHost<{ kind: "server" }>({ address: Server(), principal: { kind: "server" }, principalKey: callerKey, store, onError: () => undefined });
  try {
    // Cast: Pi Roam's own principal fails its Principal bound here (server-host.ts), and this facet asks for none.
    await host.load([{ name: "versions", facet: keeping as never }], context);
    const { put, read } = await host.get(Kept, {}, context);
    const session = "s" as SessionId;
    const text = (id: string, words: string) => ({ id: `block_${id}`, component: "Text", text: { "@path": `/${id}/text` }, words });
    const version = (id: string, children: string[], texts: Record<string, string>, more: object = {}) => ({
      id, revision: 1, author: { kind: "person", person: "p", name: "Ann" }, time: "now",
      messages: [
        { version: "1.0", createSurface: { surfaceId: "s" } },
        { version: "1.0", updateComponents: { surfaceId: "s", components: [...Object.entries(texts).map(([ref, words]) => text(ref, words)), { id: "root", component: "Column", children, ...more }] } },
        { version: "1.0", updateDataModel: { surfaceId: "s", path: "/", value: Object.fromEntries(Object.entries(texts).map(([ref, words]) => [ref, { text: words }])) } },
      ],
    });
    const two = { a: "one", b: "two" };
    const all = [
      version("plain", ["block_a", "block_b"], two), version("turned", ["block_b", "block_a"], two), version("short", ["block_a"], two),
      version("more", ["block_a", "block_b"], two, { weight: 1 }), version("empty", [], {}), version("data", ["block_a"], { a: '{"value":{}} "/b/' }),
    ];
    for (const one of all) await put({ session, version: one, fails: false }, context);
    await assert.rejects(put({ session, version: version("failed", ["block_x"], { x: "never saved" }), fails: true }, context));
    const beside = ["c", "d", "e", "f"].map((ref) => version(`beside-${ref}`, [`block_${ref}`], { [ref]: `words of ${ref}` }));
    await Promise.all(beside.map((one) => put({ session, version: one, fails: false }, context)));
    for (const one of [...all, ...beside]) assert.equal(await read({ session, id: one.id }, context), JSON.stringify(one), one.id);
    assert.equal(await read({ session, id: "failed" }, context), null);
    assert.equal(await read({ session: "another" as SessionId, id: "plain" }, context), null);
  } finally {
    await host.close(context);
    await store.close(context);
    await rm(folder, { recursive: true, force: true });
  }
});
