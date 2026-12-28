// A save that another part of the plugin makes in the surface's store, of its own rows and nothing of the surface. The
// caller here is a small object with one table, as such a part would have (own-part.ts). An operation is here too,
// where its caller's context must hold it up on its way.
import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import {
  allow, arr, BACKGROUND_CONTEXT as context, constant, defineFacet, eq, invalid, method, obj, oneOf, queries, query, Server, SessionId, str, until, uuidv7,
} from "@earendil-works/pi-roam/v1";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { type Access, mayLive } from "../access.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerTx } from "../server-host.ts";
import { type RowsSelf, storeObject } from "../surface-store.ts";
import { serveSurfaces, type Surfaces } from "../surfaces.ts";
import { callout, insert, plain } from "./every-kind.ts";
import { heldUpAt, serverOf } from "./own-part.ts";
import { rowsIn } from "./stored.ts";

const Notes = surfacesPlugin.table("test-notes", { version: 1, columns: { session: SessionId, id: str(), note: str() }, key: ["session", "id"] });
/** What others may read of them, live. */
const LIVE = { notes: queries(obj({ note: str() }), { of: obj({ session: SessionId }) }) };
const NotesStore = storeObject(LIVE);
const notesOf = (self: RowsSelf) => {
  const notes = self.table(Notes);
  return {
    live: {
      notes: self.queries(notes, { map: ({ note }) => ({ note }), reads: ["note"] }, { of: ({ session }: { session: SessionId }) => query(Notes).where((row) => eq(row.session, session)) }),
    },
    forget: (tx: ServerTx, session: SessionId) => { tx.deleteWhere(notes, (row) => eq(row.session, session)); },
    put: (tx: ServerTx, session: SessionId, id: string, note: string) => { tx.put(notes, { session, id, note }); },
    all: async (tx: ServerTx, session: SessionId) => {
      const found: string[] = [];
      for await (const { note } of tx.rows(notes, query(Notes).where((row) => eq(row.session, session)))) found.push(note);
      return found;
    },
  };
};
let surfaces: Surfaces<ReturnType<typeof notesOf>>;

/** One caller's page of that part: it keeps a note for whoever has the right it `needs`. */
const Noting = surfacesPlugin.remote("test-noting", {
  version: 1,
  params: { session: SessionId },
  hostAddress: () => Server(),
  admission: obj({}),
  state: { notes: arr(str()) },
  methods: { keep: method(obj({ needs: oneOf("read", "edit"), note: str() }), str()) },
});
const part = defineFacet((host) => {
  surfaces = serveSurfaces(host, notesOf, () => Promise.resolve(true), LIVE);
  host.serve(Noting, ({ session }, principal, _admitted, self) => {
    const may = { read: mayLive(self, session, principal, "read"), edit: mayLive(self, session, principal, "edit") };
    const kept = self.liveQuery(self.get(NotesStore, {}).notes.of, { session }, { first: 10 });
    return {
      notes: self.derive([kept], ([{ rows }]) => rows.map(({ note }) => note)),
      keep: async ({ needs, note }, ctx) => {
        const told = await surfaces.save({ session }, () => may[needs].value, ctx, (tx, rows) => { rows.put(tx, session, note, note); });
        return told.ok ? "kept" : `${told.code}: ${told.say}`;
      },
    };
  }, { admit: () => constant(allow({})) });
});

let its: Awaited<ReturnType<typeof serverOf>>;
before(async () => { its = await serverOf(part); });
after(() => its.close());
const pageOf = async (name: string, session: SessionId, given: readonly string[]) => its.client(await its.person(name), session, { given });

const YES = (): Access => "yes";
let session: SessionId;
let ann: Awaited<ReturnType<typeof pageOf>>;
beforeEach(async () => {
  session = uuidv7() as SessionId;
  ann = await pageOf("Ann", session, ["read", "send"]);
  assert.ok((await ann.act(insert("b1", plain, { "": "one" }), insert("b2", plain, { "": "two" }))).ok);
});
const notes = async () => {
  const read = await surfaces.save({ session }, YES, ann.ctx, (tx, rows) => rows.all(tx, session));
  assert.ok(read.ok);
  return read.value;
};
const codeOf = (told: { ok: true } | { ok: false; code: string }) => (told.ok ? "saved" : told.code);

void it("rule: someone who may only read saves a row that needs no more, and is denied one that needs the right to write", async () => {
  const vic = await pageOf("Vic", session, ["read"]);
  const { keep } = await vic.ctx.get(Noting, { session });
  assert.equal(await keep({ needs: "read", note: "seen" }, vic.ctx), "kept");
  const told = await keep({ needs: "edit", note: "pressed" }, vic.ctx);
  assert.match(told, /^denied: /);
  assert.doesNotMatch(told, /writ/);
  assert.deepEqual([await notes(), (await ann.read()).revision], [["seen"], 1]);
});

void it("rule: a row one caller saves is there live for another, who calls nothing", async () => {
  const bob = await pageOf("Bob", session, ["read"]);
  const [hers, his] = [await ann.ctx.get(Noting, { session }), await bob.ctx.get(Noting, { session })];
  assert.deepEqual(his.notes.value, []);
  assert.equal(await hers.keep({ needs: "edit", note: "open: b1" }, ann.ctx), "kept");
  await until(his.notes, (now) => now.length === 1 && now[0] === "open: b1", within("Ann's note at Bob's", context));
});

void it("rule: a caller whose rows lack a live query that is named does not compile: its readers would wait for ever", () => {
  // @ts-expect-error the rows hold no `live`
  const forgetful = (host: Parameters<typeof serveSurfaces>[0]) => serveSurfaces(host, () => ({ forget: () => undefined }), () => Promise.resolve(true), LIVE);
  assert.equal(typeof forgetful, "function"); // The type check is the test.
});

void it("rule: a caller whose rows offer no removal does not compile: a deleted session would leave them behind", () => {
  // @ts-expect-error the rows hold no `forget`
  const keeping = (host: Parameters<typeof serveSurfaces>[0]) => serveSurfaces(host, () => ({ put: () => undefined }), () => Promise.resolve(true), {});
  assert.equal(typeof keeping, "function"); // The type check is the test.
});

void it("rule: a right that goes, or an answer that stops, between the first check and the last keeps nothing", async () => {
  for (const [last, code] of [["no", "denied"], ["no answer", "busy"]] as const) {
    let may: Access = "yes";
    const told = await surfaces.save({ session }, () => may, ann.ctx, (tx, rows) => { rows.put(tx, session, "n", "lost"); may = last; });
    assert.equal(codeOf(told), code);
    assert.equal(codeOf(await surfaces.save({ session }, () => last, ann.ctx, (tx, rows) => { rows.put(tx, session, "n", "lost"); })), code);
  }
  assert.deepEqual([await notes(), (await ann.read()).revision], [[], 1]);
});

void it("rule: a right to read that goes while a read is on its way gives no words, whatever is read", async () => {
  const kept = await ann.finish("a version to read");
  assert.ok(kept.ok && kept.version !== null);
  const { version } = kept;
  const reads: ((may: () => Access) => Promise<{ readonly ok: boolean }>)[] = [
    (may) => surfaces.read(session, may, ann.ctx),
    (may) => surfaces.context({ session, ref: "b1" }, may, ann.ctx),
    (may) => surfaces.section({ session, ref: null }, may, ann.ctx),
    (may) => surfaces.index({ session }, may, ann.ctx),
    (may) => surfaces.search({ session, words: "one" }, may, ann.ctx),
    (may) => surfaces.changed({ session, blocks: [{ ref: "b1", since: 1 }] }, may, ann.ctx),
    (may) => surfaces.removed(session, may, ann.ctx),
    (may) => surfaces.version({ session, version }, may, ann.ctx),
  ];
  const told = [];
  for (const read of reads) {
    assert.equal((await read(YES)).ok, true, read.toString());
    let asked = 0;
    told.push(await read(() => (asked++ === 0 ? "yes" : "no")));
  }
  assert.deepEqual(told, reads.map(() => ({ ok: false, reason: "You do not have the right to read this surface." })));
});

void it("rule: a save sees the words as they are saved in its place in the order, named ahead or not, and changes nothing of the surface", async () => {
  const typist = await (await ann.text("b1")).typist();
  let typed = "";
  const typing = new AbortController();
  const all = (async () => { while (!typing.signal.aborted) { assert.deepEqual(await typist.type("x"), { kind: "applied" }); typed += "x"; } })();
  for (const reads of [undefined, () => [{ ref: "b1", slot: "" }, { ref: "b2", slot: "" }]])
    for (let n = 0; n < 10; n++) {
      const told = await surfaces.save({ session, ...(reads === undefined ? {} : { reads }) }, YES, ann.ctx, async (_tx, _rows, now) => {
        const words = now.words("b1", "");
        const { revision } = await now.surface();
        return { words, other: now.words("b2", ""), revision };
      });
      assert.ok(told.ok);
      // One batch is one letter and one revision, so the revision says how many this save must see.
      assert.deepEqual(told.value, { words: `${"x".repeat(told.value.revision - 1)}one`, other: "two", revision: told.value.revision });
    }
  typing.abort();
  await all;
  assert.ok(typed.length > 0);
  assert.deepEqual([await (await ann.text("b1")).words(), (await ann.read()).revision], [`${typed}one`, 1 + typed.length]);
});

void it("rule: a save may ask for any number of texts nobody named, and only the rows of its last run are kept", async () => {
  const refs = Array.from({ length: 12 }, (_, n) => `t${String(n)}`);
  assert.ok((await ann.act(...refs.map((ref) => insert(ref, plain, { "": ref })))).ok);
  let runs = 0;
  const told = await surfaces.save({ session }, YES, ann.ctx, (tx, rows, now) => {
    rows.put(tx, session, `run ${String(++runs)}`, `run ${String(runs)}`);
    // Whoever catches the miss still does not save without the words.
    return refs.map((ref) => { try { return now.words(ref, ""); } catch { return "missed"; } });
  });
  assert.deepEqual(told, { ok: true, value: refs });
  assert.deepEqual([await notes(), (await ann.read()).revision], [[`run ${String(runs)}`], 2]);
});

void it("rule: what the caller's function throws reaches its caller as it is, and none of its rows are kept", async () => {
  for (const error of [new Error("no such button"), invalid("args", "not a row")]) {
    await assert.rejects(surfaces.save({ session }, YES, ann.ctx, (tx, rows, now) => { rows.put(tx, session, "n", now.words("b1", "")); throw error; }), (got) => got === error);
    await assert.rejects(surfaces.save({ session, reads: () => { throw error; } }, YES, ann.ctx, () => null), (got) => got === error);
  }
  assert.deepEqual([await notes(), (await ann.read()).revision, await (await ann.text("b1")).words()], [[], 1, "one"]);
});

void it("rule: a save that asks for no surface reads none of its blocks, and one that does is told when they cannot be read", async () => {
  const time = async () => {
    const from = performance.now();
    for (let n = 0; n < 50; n++) assert.ok((await surfaces.save({ session }, YES, ann.ctx, (tx, rows) => { rows.put(tx, session, "n", String(n)); })).ok);
    return ((performance.now() - from) / 50).toFixed(2);
  };
  const small = await time();
  const many = Array.from({ length: 5000 }, (_, n) => insert(`d${String(n)}`, { type: "group", text: false, value: { as: "divider" } }, {}));
  assert.ok((await ann.act(...many)).ok);
  console.log(`ms a save: 2 blocks ${small}, 5002 blocks ${await time()}`);
  // A block's row is damaged on disk: whoever reads the blocks finds out.
  const disk = new DatabaseSync(its.kind.world.path);
  const table = disk.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%surfaces%blocks'").get();
  assert.equal(disk.prepare(`UPDATE "${String(table?.["name"])}" SET body = '{' WHERE session = ? AND ref = 'd7'`).run(session).changes, 1);
  disk.close();
  assert.equal(codeOf(await surfaces.save({ session }, YES, ann.ctx, (_tx, _rows, now) => now.surface())), "unreadable");
  assert.equal(codeOf(await surfaces.save({ session }, YES, ann.ctx, (tx, rows) => { rows.put(tx, session, "n", "still"); })), "saved");
  assert.deepEqual(await notes(), ["still"]);
  assert.equal(codeOf(await surfaces.save({ session }, () => "no", ann.ctx, () => null)), "denied");
});

void it("rule: when a text goes between an operation's first ruling and its save, and the operation gives it back, it starts as that says, never with old words", async () => {
  const untitled = { do: "value", ref: "c", field: "titled" } as const;
  assert.ok((await ann.act(insert("c", callout, { "": "Bring cash", title: "old" }))).ok);
  let gone: unknown;
  const slowly = heldUpAt(ann.ctx, "b1", async () => { gone = await ann.act(untitled); });
  const told = await surfaces.operate({ session, id: "back", page: "a page", seen: 2, edits: [{ ...untitled, value: true }, { do: "text", ref: "b1", old: "one", new: "1" }] }, YES, slowly);
  assert.deepEqual([told, gone], [{ ok: true, revision: 4, repeated: false }, { ok: true, revision: 3, repeated: false }]);
  const { blocks } = await ann.read();
  assert.deepEqual(blocks.find(({ ref }) => ref === "c")?.slots, ["", "title"]);
  assert.deepEqual([await (await ann.text("c", "title")).words(), await (await ann.text("b1")).words()], ["", "1"]);
});

void it("rule: a line that goes between an operation's first ruling and its save is told as gone, removed or deleted with its whole surface", async () => {
  const ways = [
    () => ann.act({ do: "remove", ref: "b1" }),
    () => its.kind.host.root(async (ctx) => (await ctx.get(NotesStore, {})).forget({ session }, ctx), context),
  ];
  for (const [n, goes] of ways.entries()) {
    if (n > 0) assert.ok((await ann.act({ do: "putBack", ref: "b1" })).ok);
    const told = await surfaces.operate({ session, id: `late ${String(n)}`, page: "a page", seen: 1, edits: [{ do: "text", ref: "b1", old: "one", new: "1" }] }, YES, heldUpAt(ann.ctx, "b1", goes));
    assert.equal(codeOf(told), "gone", JSON.stringify(told));
  }
});

void it("rule: an operation that is refused or fails after its first ruling stores nothing of a text that never was", async () => {
  const about = () => [...rowsIn(its.kind.world.path, session)].filter(([key]) => key.includes("new"));
  const act = (id: string, may: () => Access, fails = false) =>
    surfaces.operate({ session, id, page: "a page", seen: 1, edits: [insert("new", plain, { "": "first words" })] }, may, ann.ctx, () => { if (fails) throw new Error("no such act"); });
  assert.equal(codeOf(await act("n1", () => "no")), "denied");
  let asked = 0;
  assert.equal(codeOf(await act("n2", () => (++asked === 1 ? "yes" : "no"))), "denied", "refused at the end of the save");
  await assert.rejects(act("n3", YES, true), /no such act/);
  assert.deepEqual(about(), []);
  assert.equal(codeOf(await act("n4", YES)), "saved");
  assert.ok(about().some(([key]) => key.startsWith("words-log ")), "a stored text is seen here");
});

void it("rule: an operation one of whose texts never comes ends as busy, changes nothing, and the other text is typed in on", async () => {
  const never = heldUpAt(ann.ctx, "b2", () => new Promise(() => undefined));
  const both = { session, page: "a page", seen: 1, edits: [{ do: "text", ref: "b1", old: "one", new: "1" }, { do: "text", ref: "b2", old: "two", new: "2" }] } as const;
  const told = await surfaces.operate({ ...both, id: "never", edits: [...both.edits] }, YES, never);
  assert.deepEqual([told.ok ? "taken" : told.code, told.revision], ["busy", 1]);
  assert.deepEqual(await (await (await ann.text("b1")).typist()).type("> "), { kind: "applied" });
  assert.deepEqual((await ann.read()).blocks.map(({ words }) => words[""]), ["> one", "two"]);
});

void it("rule: a finish saves the caller's rows with it, told the version it names, and only once; that version reads back as recorded after the surface moved on", async () => {
  const told: object[] = [];
  const done = (id: string) => surfaces.finish({ session, id, page: "a page" }, YES, ann.ctx, (tx, rows, made) => { told.push(made); rows.put(tx, session, id, `${id}: ${String(made.version)}`); });
  const first = await done("f1");
  assert.ok(first.ok && first.version !== null);
  const version = await ann.version(first.version);
  assert.deepEqual(await done("f1"), { ...first, repeated: true });
  // Another finish of hers at the same revision names the version there is.
  assert.deepEqual(await done("f2"), first);
  assert.ok((await ann.act({ do: "text", ref: "b1", old: "one", new: "moved on" }, insert("c", callout, { "": "Bring cash", title: "" }))).ok);
  const third = await done("f3");
  assert.ok(third.ok && third.version !== null && third.version !== first.version);
  assert.deepEqual(told, [{ version: first.version, revision: 1 }, { version: first.version, revision: 1 }, { version: third.version, revision: 2 }]);
  assert.deepEqual(await notes(), [`f1: ${first.version}`, `f2: ${first.version}`, `f3: ${third.version}`]);
  assert.deepEqual(await ann.version(first.version), version);
  assert.match(JSON.stringify(version), /"text":"one"/);
});

void it("rule: when the caller's rows of an operation or a finish throw, their error is told as it is, nothing of either is kept, and the same id goes through when sent again", async () => {
  const edits = [{ do: "text", ref: "b1", old: "one", new: "1" }] as const;
  const acts = [
    (alongside: Parameters<typeof surfaces.operate>[3]) => surfaces.finish({ session, id: "f", page: "a page" }, YES, ann.ctx, alongside),
    (alongside: Parameters<typeof surfaces.operate>[3]) => surfaces.operate({ session, id: "o", page: "a page", seen: 1, edits }, YES, ann.ctx, alongside),
  ];
  for (const [n, act] of acts.entries()) {
    const before = rowsIn(its.kind.world.path, session);
    for (const error of [new Error("no such act"), invalid("args", "not a row")])
      await assert.rejects(act((tx, rows) => { rows.put(tx, session, "n", "lost"); throw error; }), (got) => got === error);
    assert.deepEqual([...rowsIn(its.kind.world.path, session)].filter(([key]) => !key.startsWith("words-")), [...before].filter(([key]) => !key.startsWith("words-")));
    assert.equal(await (await ann.text("b1")).words(), "one");
    const told: object[] = [];
    const again = await act((tx, rows, made) => { told.push(made); rows.put(tx, session, String(n), String(n)); });
    assert.deepEqual([again.ok && !again.repeated, told], [true, [n === 0 ? { version: "v1", revision: 1 } : { version: null, revision: 2 }]]);
  }
  assert.deepEqual(await notes(), ["0", "1"]);
});
