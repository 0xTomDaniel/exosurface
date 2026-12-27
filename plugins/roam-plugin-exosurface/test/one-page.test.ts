// One surface, one page: a page that lost the surface saves nothing more of a person's. Which page has it is the caller's
// own rows; here they are a table of the test's, asked through `stillOpen` inside each save.
import assert from "node:assert/strict";
import { after, before, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, bool, defineFacet, eq, isChordError, type PersonId, PersonId as Person, SessionId, str, uuidv7 } from "@earendil-works/pi-roam/v1";
import { refused } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceDocument } from "../document-contract.ts";
import { surfacesPlugin } from "../plugin.ts";
import type { ServerTx } from "../server-host.ts";
import type { RowsSelf } from "../surface-store.ts";
import { type PageOf, serveSurfaces, type StillOpen, type Surfaces } from "../surfaces.ts";
import { callout, insert, plain } from "./every-kind.ts";
import { heldUpAt, serverOf } from "./own-part.ts";
import { rowsIn } from "./stored.ts";
import { exoOf } from "./support.ts";

const Pages = surfacesPlugin.table("test-pages", { version: 1, columns: { session: SessionId, person: Person, page: str(), open: bool() }, key: ["session", "person", "page"] });
const pagesOf = (self: RowsSelf) => {
  const pages = self.table(Pages);
  return {
    has: async (tx: ServerTx, page: PageOf) => (await tx.get(pages, { ...page }))?.open === true,
    forget: (tx: ServerTx, of: SessionId) => { tx.deleteWhere(pages, (row) => eq(row.session, of)); },
    set: (tx: ServerTx, page: PageOf, open: boolean) => { tx.put(pages, { ...page, open }); },
  };
};
/** Every page a save asked about. */
let asked: PageOf[] = [];
const stillOpen: StillOpen<ReturnType<typeof pagesOf>> = (tx, rows, page) => {
  asked.push(page);
  return rows.has(tx, page);
};
let surfaces: Surfaces<ReturnType<typeof pagesOf>>;
let its: Awaited<ReturnType<typeof serverOf>>;
before(async () => { its = await serverOf(defineFacet((host) => { surfaces = serveSurfaces(host, pagesOf, stillOpen, {}); })); });
after(() => its.close());

type Client = Awaited<ReturnType<typeof its.client>>;
let session: SessionId;
let ann: Awaited<ReturnType<typeof its.person>>;
let older: Client;
let newer: Client;
let exo: Client;
/** Gives the surface to `page` of `person`, or takes it away. */
const has = async (page: string, open: boolean, person: PersonId = ann.person) => {
  assert.ok((await surfaces.save({ session }, () => "yes", exo.ctx, (tx, rows) => { rows.set(tx, { session, person, page }, open); })).ok);
};
const moves = async () => { await has("older", false); await has("newer", true); };
beforeEach(async () => {
  session = uuidv7() as SessionId;
  ann = await its.person("Ann");
  exo = await its.client(exoOf(session), session);
  [older, newer] = [await its.client(ann, session, { page: "older" }), await its.client(ann, session, { page: "newer" })];
  await has("older", true);
  assert.ok((await older.act(insert("b1", plain, { "": "one" }), insert("b2", plain, { "": "two" }))).ok);
  asked = [];
});
/** All that is stored of the surface but the logs of its texts, where a client's joining leaves a row, and their words. */
const stored = async () => {
  const rows = [...rowsIn(its.kind.world.path, session)].filter(([key]) => !/^words-(log|snapshot) /.test(key));
  return [rows, await (await newer.text("b1")).words(), await (await newer.text("b2")).words()];
};
const codeOf = (told: { ok: boolean; code?: string }) => (told.ok ? "saved" : told.code);
const change = (ref: string, old: string, next: string) => ({ do: "text", ref, old, new: next }) as const;
/** An editor throws words away on `invalid` and `forbidden`, so this must be neither. */
const isElsewhere = (error: unknown) => (error as { code?: string }).code === "elsewhere" && !isChordError(error);

void it("rule: a page that lost the surface saves nothing: its batch, its operation and its finish are told elsewhere, and the new page goes on", async () => {
  const typist = await (await older.text("b1")).typist();
  await moves();
  const before = await stored();
  await assert.rejects(typist.type("lost "), isElsewhere);
  const told = [await older.act(change("b1", "one", "1"), insert("b3", plain, { "": "new" })), await older.finish("f")];
  for (const outcome of told) {
    assert.deepEqual([codeOf(outcome), outcome.revision], ["elsewhere", 1]);
    assert.match(outcome.ok ? "" : outcome.say, /another tab/);
  }
  const alongside = (tx: ServerTx, rows: ReturnType<typeof pagesOf>) => { rows.set(tx, { session, person: ann.person, page: "beside" }, true); };
  assert.equal(codeOf(await surfaces.finish({ session, id: "g", page: "older" }, () => "yes", older.ctx, alongside)), "elsewhere");
  assert.deepEqual(await stored(), before);
  assert.deepEqual(asked, Array(4).fill({ session, person: ann.person, page: "older" }));
  assert.deepEqual(await (await (await newer.text("b1")).typist()).type("new "), { kind: "applied" });
  assert.deepEqual([codeOf(await newer.act(change("b2", "two", "2"))), codeOf(await newer.finish("f"))], ["saved", "saved"]);
});

void it("rule: what was saved from the older page and is sent again, by it or by the new one, is taken once and answered as before", async () => {
  const typist = await (await older.text("b1")).typist();
  const batch = typist.batch("typed ");
  assert.deepEqual(await typist.send(batch), { kind: "applied" });
  assert.deepEqual(await older.operate("o", change("b2", "two", "2")), { ok: true, revision: 3, repeated: false });
  const finished = await older.finish("f");
  assert.ok(finished.ok);
  await moves();
  const before = await stored();
  for (const page of [older, newer]) {
    assert.deepEqual(await (await page.text("b1")).held.wordsEdit(batch, context), { kind: "applied" });
    assert.deepEqual(await page.operate("o", change("b2", "two", "2")), { ok: true, revision: 3, repeated: true });
    assert.deepEqual(await page.finish("f"), { ...finished, repeated: true });
  }
  assert.deepEqual(await stored(), before);
});

void it("rule: a page is one person's: with the same page id one loses the surface and the other goes on", async () => {
  const bob = await its.person("Bob");
  const his = await its.client(bob, session, { page: "older" });
  await has("older", true, bob.person);
  await has("older", false);
  assert.equal(codeOf(await older.act(change("b1", "one", "1"))), "elsewhere");
  assert.equal(codeOf(await his.act(change("b1", "one", "1"))), "saved");
  assert.deepEqual(await (await (await his.text("b2")).typist()).type("his "), { kind: "applied" });
});

void it("rule: a page that loses the surface while its operation is on its way saves all of it or nothing, by the order of the saves", async () => {
  const slowly = heldUpAt(older.ctx, "b1", moves);
  const edits = [change("b1", "one", "1"), insert("b3", callout, { "": "new", title: "Mind" })];
  const told = await surfaces.operate({ session, id: "late", page: "older", seen: 1, edits }, () => "yes", slowly);
  assert.deepEqual([codeOf(told), await (await newer.text("b1")).words(), (await newer.read()).revision], ["elsewhere", "one", 1]);
  for (let n = 0; n < 20; n++) {
    await has("older", true);
    const { revision } = await newer.read();
    const [outcome] = await Promise.all([older.act(change("b1", "one", "one!"), change("b2", "two", "two!")), n % 2 === 0 ? moves() : Promise.resolve().then(moves)]);
    const now = [await (await newer.text("b1")).words(), await (await newer.text("b2")).words(), (await newer.read()).revision];
    assert.deepEqual(now, outcome.ok ? ["one!", "two!", revision + 1] : ["one", "two", revision]);
    if (outcome.ok) assert.ok((await exo.act(change("b1", "one!", "one"), change("b2", "two!", "two"))).ok);
    else assert.equal(outcome.code, "elsewhere");
  }
});

void it("rule: an operation that starts over asks again which page has the surface", async () => {
  const untitled = { do: "value", ref: "c", field: "titled" } as const;
  assert.ok((await exo.act(insert("c", callout, { "": "Bring cash", title: "old" }))).ok);
  const slowly = heldUpAt(older.ctx, "b1", () => exo.act(untitled));
  const told = await surfaces.operate({ session, id: "over", page: "older", seen: 2, edits: [{ ...untitled, value: true }, change("b1", "one", "1")] }, () => "yes", slowly);
  assert.deepEqual([codeOf(told), asked.length], ["saved", 2]);
});

void it("rule: Exo has no page and goes on whoever has the surface; a person without a page and Exo with one are refused", async () => {
  await has("older", false);
  asked = [];
  assert.equal(codeOf(await exo.act(change("b1", "one", "1"))), "saved");
  // Exo changes words by operations: typing is refused for that, not for a page.
  await refused((await (await exo.text("b2")).typist()).type("his "), "invalid", "mayNotWrite");
  assert.equal(codeOf(await exo.finish("f")), "saved");
  assert.deepEqual(asked, []);
  const before = await stored();
  for (const [who, round, from] of [[older, {}, {}], [exo, { round: 7 }, { page: "older" }]] as const) {
    const { operate, finish } = await who.ctx.get(SurfaceDocument, { session });
    const told = [await operate({ id: "x", seen: 3, ...round, ...from, edits: [change("b1", "1", "2")] }, who.ctx), await finish({ id: "y", ...from }, who.ctx)];
    assert.deepEqual(told.map(codeOf), ["invalid", "invalid"]);
    for (const outcome of told) assert.match(outcome.ok ? "" : outcome.say, /page/);
  }
  assert.deepEqual(await stored(), before);
});
