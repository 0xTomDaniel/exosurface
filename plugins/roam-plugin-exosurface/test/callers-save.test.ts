// A save that another part of the plugin makes in the surface's store, of its own rows and nothing of the surface. The
// caller here is a small object with one table, as such a part would have; Pi Roam's sessions are a stand-in that says who
// may read and who may write. An operation is here too where the caller's own context must hold it up on its way.
import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  allow, arr, BACKGROUND_CONTEXT as context, constant, defineFacet, eq, invalid, method, obj, oneOf, type PiRoamPrincipal, queries, query, Server, SessionId, str, until, uuidv7,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceTextsKind } from "../document-contract.ts";
import { type Access, mayLive } from "../may-live.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerCtx, ServerTx } from "../server-host.ts";
import { type RowsSelf, storeObject } from "../surface-store.ts";
import { serveSurfaces, type Surfaces } from "../surfaces.ts";
import { callout, insert, plain } from "./every-kind.ts";
import { clientOf } from "./support.ts";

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
  surfaces = serveSurfaces(host, notesOf, LIVE);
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

const ticks = new Map<string, string[]>();
const sessions = defineFacet((host) => {
  host.serve(SessionAccess, ({ callerKey: key }, _principal, self) => ({
    answer: self.derive([constant(key)], ([who]) => {
      const given = ticks.get(who);
      return given === undefined ? null : { agentThing: "agent" as never, ticks: given };
    }),
  }));
});

let kind: KindServer<typeof SurfaceTextsKind>;
let end = (): void => undefined;
const ended = new Promise<void>((done) => { end = done; });
const roots: Promise<unknown>[] = [];
before(async () => {
  kind = await kindServer({ name: surfacesPlugin.name, root: fileURLToPath(new URL("./", import.meta.url)), server: part }, SurfaceTextsKind, context, [{ name: "sessions", facet: sessions }]);
});
after(async () => {
  end();
  await Promise.all(roots);
  await kind.close();
});
async function pageOf(name: string, session: SessionId, given: string[]) {
  const who: PiRoamPrincipal = await kind.person(name);
  ticks.set(callerKey(who), given);
  const ctx = await new Promise<ServerCtx>((took) => {
    roots.push(kind.host.root(async (its) => { took(its); await ended; }, context, { principal: who }));
  });
  const here = { client: () => Promise.resolve({ get: (Type: never, params: never) => ctx.get(Type, params) }) } as unknown as Parameters<typeof clientOf>[0];
  return { ctx, ...(await clientOf(here, who, session, ctx)) };
}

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
  const forgetful = (host: Parameters<typeof serveSurfaces>[0]) => serveSurfaces(host, () => null, LIVE);
  assert.equal(typeof forgetful, "function"); // The type check is the test.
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
  const disk = new DatabaseSync(kind.world.path);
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
  // The operation is ruled on before it holds its texts: the title goes right then.
  let gone: Promise<unknown> | undefined;
  const slowly = new Proxy(ann.ctx, {
    get: (ctx, name) => {
      const value: unknown = Reflect.get(ctx, name, ctx);
      if (name !== "get") return typeof value === "function" && !Object.hasOwn(value, "prototype") ? (value.bind(ctx) as unknown) : value;
      return async (...args: unknown[]) => {
        if (JSON.stringify(args[1]).includes('"b1"')) await (gone ??= ann.act(untitled));
        return (value as (...given: unknown[]) => unknown).apply(ctx, args);
      };
    },
  });
  const told = await surfaces.operate({ session, id: "back", seen: 2, edits: [{ ...untitled, value: true }, { do: "text", ref: "b1", old: "one", new: "1" }] }, YES, slowly);
  assert.deepEqual([told, (await gone) as object], [{ ok: true, revision: 4, repeated: false }, { ok: true, revision: 3, repeated: false }]);
  const { blocks } = await ann.read();
  assert.deepEqual(blocks.find(({ ref }) => ref === "c")?.slots, ["", "title"]);
  assert.deepEqual([await (await ann.text("c", "title")).words(), await (await ann.text("b1")).words()], ["", "1"]);
});
