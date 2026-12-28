// A person lists the versions of a surface, reads an old one and brings it back, whole or one block of it: through the calls their page
// makes to a real Roam server. What one act of it does to a surface is the document's own: live-back.test.ts.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until, uuidv7 } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, type TestServer, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { follow } from "../demo/report-follower.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { reader } from "./comments/people.ts";
import { everyKind, insert, plain, table } from "./every-kind.ts";
import { refuseVersions } from "./stored.ts";
import { exoOf, clientOf, newSurface, personAt, startServer } from "./support.ts";
import { done, named, type Stood, type VersionsPage, versionsPage } from "./versions-page.ts";

let server: TestServer;
let ann: PagePerson;
let bob: PagePerson;
before(async () => {
  server = await startServer();
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

const line = (ref: string, words: string, parent: string | null = null, next: string | null = null) => insert(ref, plain, { "": words }, parent, next);
const surfaceOf = async (...blocks: Parameters<VersionsPage["act"]>) => {
  const session = await newSurface(server, ann);
  const page = await versionsPage(server, ann, session);
  done(await page.act(...blocks));
  return { session, page };
};
const changed = async (page: VersionsPage, ...edits: Parameters<VersionsPage["act"]>) => { done(await page.act(...edits)); };
const type = async (page: VersionsPage, ref: string, words: string) => { await (await (await page.text(ref)).typist()).type(words); };
const undo = async (page: VersionsPage, operation: string, as: string) => done(await page.operate(as, { do: "undo", operation }));
/** All that a person's page is told of the surface: its revision and blocks, Removed, the versions and what Exo was asked. */
const allTold = async (page: VersionsPage, session: SessionId) => {
  const { revision, blocks } = await page.read();
  const exo = await (await follow(server, ann, session)).hears("how Exo stands", () => true);
  return { revision, blocks, removed: await page.removed(), versions: (await page.list()).versions, exo };
};
const removed = async (page: VersionsPage) => (await page.removed()).map(({ ref, words }): readonly [string, Readonly<Record<string, string>>] => [ref, words]).sort(([one], [two]) => (one < two ? -1 : 1));

void it("shared-page#acceptance-retained: a person reads an old version in parts while someone else types: it is that version letter by letter, and reading leaves nothing behind", async () => {
  const { session, page } = await surfaceOf(...everyKind("a"), line("long", "A long letter home. ".repeat(1_000)), line("last", "The end"));
  const bobs = await versionsPage(server, bob, session, "Bob's page");
  const [old, was] = [named(await page.finish("one")), await page.stands()];
  await changed(page, { do: "remove", ref: "last" });
  named(await page.finish("two"));
  const all = await allTold(page, session);
  assert.equal(all.versions.length, 2);
  assert.deepEqual((await page.readVersion(old)).blocks, was);
  assert.deepEqual(await allTold(page, session), all, "reading and listing changed nothing");
  const { revision } = await page.read();
  const typist = await (await bobs.text("long")).typist();
  let typed = 0;
  const { blocks, parts } = await page.readVersion(old, async () => { await typist.type("Hi "); typed++; });
  assert.ok(parts > 1);
  assert.deepEqual(blocks, was);
  assert.equal((await page.read()).revision, revision + typed, "only Bob's typing changed the surface");
  assert.deepEqual((await page.list()).versions.map(({ id }) => id).length, 2);
});

void it("shared-page#acceptance-versions: a version brought back whole reads as it was; what was typed just before has a version of its own, and every version between is still there", async () => {
  const { page } = await surfaceOf(line("a", "Pack bags"), line("b", "Book taxi"), ...table("t"));
  const [first, was] = [named(await page.finish("one")), await page.stands()];
  await changed(page, { do: "text", ref: "a", old: "bags", new: "boxes" }, line("new", "Added", null, "b"));
  await changed(page, { do: "remove", ref: "b" });
  const [second, between] = [named(await page.finish("two")), await page.stands()];
  await type(page, "new", "Just typed. ");
  const last = await page.stands();

  const told = done(await page.bringBack("back", first));
  assert.deepEqual(await page.stands(), was);
  assert.deepEqual([...told.refs].sort(), ["a", "b", "new"]);
  const { versions } = await page.list();
  assert.deepEqual(versions.map(({ author }) => author.kind === "person" && author.name), ["Ann", "Ann", "Ann", "Ann"]);
  const [brought, justBefore, ...older] = versions;
  assert.deepEqual([brought, ...older].map((version) => version?.act), ["back", "two", "one"]);
  assert.deepEqual((await page.readVersion(justBefore?.id ?? "")).blocks, last);
  assert.deepEqual((await page.readVersion(second)).blocks, between);
  assert.deepEqual(done(await page.bringBack("back", first)), told, "sent twice, it is one act");
  assert.equal((await page.list()).versions.length, 4);
  assert.deepEqual(done(await page.bringBack("nothing", first)).refs, [], "all is so already");
  assert.equal((await page.list()).versions.length, 4);
});

void it("rule: nothing is brought back while the version of what stood just before cannot be saved; once it can, the same act does it", async () => {
  const { session, page } = await surfaceOf(line("a", "One"));
  const old = named(await page.finish("one"));
  await changed(page, { do: "text", ref: "a", old: "One", new: "Written since" });
  const all = await allTold(page, session);
  refuseVersions(server.dataDir, true);
  try {
    const answer = await page.bringBack("back", old).catch(() => null);
    assert.ok(answer?.ok !== true, JSON.stringify(answer));
    assert.deepEqual(await allTold(page, session), all);
  } finally {
    refuseVersions(server.dataDir, false);
  }
  done(await page.bringBack("back", old));
  assert.equal((await page.stands())[0]?.words[""], "One");
  const [, justBefore] = (await page.list()).versions;
  assert.equal((await page.readVersion(justBefore?.id ?? "")).blocks[0]?.words[""], "Written since");
});

void it("rule: a table brought back alone keeps the words in a column added since, and a joined line brought back alone has its comment at the other line again after an undo", async () => {
  const { session, page } = await surfaceOf(line("a", "One"), line("b", "Two"), ...table("t"));
  const bobs = await reader(server, session, bob);
  done(await page.acts.pause({ page: "a page", paused: true }, context));
  done(await page.acts.comment({ cause: uuidv7(), page: "a page", message: uuidv7(), text: "Is this right?", on: { block: "b", thread: "t1" } }, context));
  const old = named(await page.finish("one"));
  await changed(page, { do: "value", ref: "t", field: "fields", value: [{ id: "who", holds: "words" }, { id: "cost", holds: "number" }, { id: "note", holds: "words" }] });
  await changed(page, { do: "text", ref: "t", old: "Costs", new: "Prices" }, { do: "text", ref: "t-1", slot: "cell:note", old: "", new: "By the window" });
  await changed(page, { do: "join", ref: "b", into: "a" });
  await bobs.sees("a", "t1 1, new 1");
  const words = async (ref: string) => (await page.stands()).find((block) => block.ref === ref)?.words;
  done(await page.bringBack("table back", old, "t"));
  assert.deepEqual([(await words("t"))?.[""], (await words("t-1"))?.["cell:note"]], ["Costs", "By the window"]);
  done(await page.bringBack("line back", old, "b"));
  await bobs.sees("b", "t1 1, new 1");
  await undo(page, "line back", "undo");
  await bobs.sees("a", "t1 1, new 1");
  assert.deepEqual(bobs.shown("b"), []);

  done(await page.bringBack("again", old, "b"));
  const his = await versionsPage(server, bob, session, "Bob's page");
  await changed(his, { do: "text", ref: "a", old: "OneTwo", new: "" });
  await changed(his, { do: "join", ref: "a", into: "b" });
  const ring = await page.operate("no ring", { do: "undo", operation: "again" });
  assert.ok(!ring.ok && ring.say.includes("joined"), JSON.stringify(ring));
  await bobs.sees("b", "t1 1, new 1");
});

void it("rule: 60 lines added since are in the version just before, and undo has them all back with 5 in Removed as they were", async () => {
  const count = (length: number) => Array.from({ length }, (_, n) => String(n + 1));
  const { page } = await surfaceOf(line("top", "Top"), ...count(5).map((n) => line(`gone-${n}`, `Gone ${n}`)));
  const old = named(await page.finish("one"));
  await changed(page, { do: "text", ref: "gone-3", old: "Gone 3", new: "Written later" });
  for (const n of count(5)) await changed(page, { do: "remove", ref: `gone-${n}` });
  await changed(page, ...count(60).map((n) => line(`line-${n}`, `Line ${n}`)));
  const [stood, five] = [await page.stands(), await removed(page)];
  const listed = (await page.removed()).map(({ ref }) => ref);
  assert.deepEqual(listed, ["gone-5", "gone-4", "gone-3", "gone-2", "gone-1"]);
  assert.deepEqual([stood.length, five.length], [61, 5]);
  done(await page.bringBack("first", old));
  assert.equal((await page.removed()).length, 60);
  const [, justBefore] = (await page.list()).versions;
  assert.deepEqual((await page.readVersion(justBefore?.id ?? "")).blocks, stood);
  await undo(page, "first", "undo");
  assert.deepEqual((await page.removed()).map(({ ref }) => ref), listed);
  assert.deepEqual([await page.stands(), await removed(page)], [stood, five]);
});

void it("rule: after a restart one undo takes each of them back whole, with Removed as it was, and redo does it again", async () => {
  const [few, many] = [await surfaceOf(line("a", "Pack bags"), line("b", "Book taxi"), ...table("t")), await surfaceOf(line("top", "Top"), line("gone-1", "Gone 1"), line("gone-3", "Gone 3"))];
  const [fewOld, manyOld] = [named(await few.page.finish("one")), named(await many.page.finish("one"))];
  await changed(few.page, { do: "text", ref: "a", old: "bags", new: "boxes" }, line("new", "Added", null, "b"));
  await changed(few.page, { do: "remove", ref: "b" });
  await type(few.page, "new", "Just typed. ");
  await changed(many.page, { do: "text", ref: "gone-3", old: "Gone 3", new: "Written later" });
  for (const ref of ["gone-1", "gone-3"]) await changed(many.page, { do: "remove", ref });
  await changed(many.page, ...Array.from({ length: 60 }, (_, n) => line(`line-${String(n)}`, `Line ${String(n)}`)));
  const broughtBack: { readonly session: SessionId; readonly before: readonly unknown[]; readonly after: readonly Stood[] }[] = [];
  for (const [{ session, page }, old] of [[few, fewOld], [many, manyOld]] as const) {
    const before = [await page.stands(), await removed(page)];
    done(await page.bringBack("back", old));
    broughtBack.push({ session, before, after: await page.stands() });
  }
  server = await server.restart(context);
  for (const { session, before, after } of broughtBack) {
    const page = await versionsPage(server, ann, session);
    await undo(page, "back", "undo it");
    assert.deepEqual([await page.stands(), await removed(page)], before);
    await undo(page, "undo it", "redo it");
    assert.deepEqual(await page.stands(), after);
    await undo(page, "redo it", "undo again");
    assert.deepEqual([await page.stands(), await removed(page)], before);
  }
  const sixty = await versionsPage(server, ann, many.session);
  done(await sixty.act({ do: "putBack", ref: "gone-3" }));
  assert.equal((await sixty.stands()).find(({ ref }) => ref === "gone-3")?.words[""], "Written later");
});

void it("rule: one block is brought back, changed or gone, with the Keep, the priority and the comments it had; a kept block added since stays, and so does everything else", async () => {
  const { page } = await surfaceOf(line("a", "One"), line("b", "Two"), line("c", "Three"));
  done(await page.acts.pause({ page: "a page", paused: true }, context));
  done(await page.acts.comment({ cause: uuidv7(), page: "a page", message: uuidv7(), text: "Is this right?", on: { block: "b", thread: "t1" } }, context));
  await changed(page, { do: "priority", ref: "b", priority: "high" });
  const old = named(await page.finish("one"));
  await changed(page, { do: "text", ref: "a", old: "One", new: "First" }, { do: "text", ref: "c", old: "Three", new: "Third" }, line("mine", "Mine"));
  await changed(page, { do: "keep", ref: "mine", keep: "words" });
  await changed(page, { do: "join", ref: "b", into: "a" });
  done(await page.bringBack("a back", old, "a"));
  done(await page.bringBack("b back", old, "b"));
  const words = async () => Object.fromEntries((await page.stands()).map((block) => [block.ref, block.words[""]]));
  assert.deepEqual(await words(), { a: "One", b: "Two", c: "Third", mine: "Mine" });
  const now = async (ref: string) => (await page.read()).blocks.find((block) => block.ref === ref);
  assert.equal((await now("b"))?.priority, "high");
  done(await page.acts.comment({ cause: uuidv7(), page: "a page", message: uuidv7(), text: "Yes", on: { thread: "t1" } }, context));
  done(await page.bringBack("all back", old));
  assert.deepEqual(await words(), { a: "One", b: "Two", c: "Three", mine: "Mine" });
  assert.deepEqual((await now("mine"))?.keep?.what, "words");
  await undo(page, "all back", "undo");
  await undo(page, "b back", "undo b");
  assert.deepEqual(await words(), { a: "One", c: "Third", mine: "Mine" });
});

void it("rule: a version that sets a time ends Exo's suggestion beside it for every page, and a time of Exo's that it takes the place of is no part of what Exo did, until it is undone", async () => {
  const input = (ref: string, value: string) => insert(ref, { type: "input", text: true, value: { holds: "time", value } }, { "": ref });
  const { session, page } = await surfaceOf(input("museum", "09:00"), input("tram", "07:00"));
  const old = named(await page.finish("one"));
  const exos = await (await server.client(exoOf(session), context)).get(SurfaceDocument, { session }, context);
  const time = (ref: string, value: string) => ({ do: "value", ref, field: "value", value }) as const;
  const { revision: seen } = done(await exos.operate({ id: "tram", seen: (await page.read()).revision, round: 7, edits: [time("tram", "08:00")] }, context));
  await changed(page, time("museum", "10:15"));
  assert.equal((await exos.operate({ id: "museum", seen, round: 7, edits: [time("museum", "09:30")] }, context)).ok, false);
  const beside = (many: number) => until(page.live, ({ suggestions }) => suggestions.length === many, within(`${String(many)} suggestions`, context));
  const now = async () => [done(await exos.round(context)).blocks.map(({ ref }) => ref), (await page.read()).blocks.map(({ value }) => value["value"])];
  await beside(1);
  assert.deepEqual(await now(), [["tram"], ["10:15", "08:00"]]);
  done(await page.bringBack("back", old));
  await beside(0);
  assert.deepEqual(await now(), [[], ["09:00", "07:00"]]);
  await undo(page, "back", "undo");
  assert.deepEqual(await now(), [["tram"], ["10:15", "08:00"]]);
  exos.release();
});

void it("rule: a line that went with the card it stood in is in Removed by itself once an older version has the card back without it, and is put back there", async () => {
  const { page } = await surfaceOf(insert("card", { type: "group", text: true, value: { as: "card" } }, { "": "Tickets" }), line("a", "One"));
  const old = named(await page.finish("one"));
  await changed(page, line("tram", "Tram", "card"));
  await changed(page, { do: "remove", ref: "card" });
  done(await page.bringBack("back", old));
  assert.deepEqual(await removed(page), [["tram", { "": "Tram" }]]);
  await undo(page, "back", "undo");
  assert.deepEqual((await page.removed()).map(({ ref, held }) => [ref, held.map((one) => one.ref)]), [["card", ["tram"]]]);
  await undo(page, "undo", "redo");
  done(await page.act({ do: "putBack", ref: "tram" }));
  assert.deepEqual((await page.stands()).map(({ ref, parent }) => [ref, parent]), [["card", null], ["tram", "card"], ["a", null]]);
});

void it("rule: who may only read lists and reads versions and is refused bringing one back, Exo too, and nobody gets at the versions of a surface they may not open", async () => {
  const { session, page } = await surfaceOf(line("a", "One"));
  const old = named(await page.finish("one"));
  await changed(page, { do: "remove", ref: "a" });
  const vic = await versionsPage(server, await person(server, { name: "Vic", in: [(await thingsStore(server.host, context)).pi], role: "viewer" }, context), session);
  assert.equal((await vic.list()).versions.length, 1);
  assert.equal((await vic.readVersion(old)).blocks.length, 1);
  const all = await allTold(page, session);
  const his = await vic.bringBack("not mine", old);
  assert.ok(!his.ok && !his.again && his.say.includes("right"), JSON.stringify(his));
  const none = await page.bringBack("none", "nowhere");
  assert.ok(!none.ok && none.say.includes('no version "nowhere"'), JSON.stringify(none));
  assert.deepEqual(await allTold(page, session), all);
  const exo = await clientOf(server, exoOf(session), session);
  const edit = { do: "bringBack", block: { ref: "a", ...plain }, words: { "": "x" }, place: { parent: null, before: null } };
  for (const one of [exo, page]) await assert.rejects(one.act(edit as never), "no caller sends the edit itself");
  const own = await newSurface(server, ann, { shared: false });
  await assert.rejects(versionsPage(server, bob, own));
});

void it("rule: a version brought back where all was so already is one act too: sent again after someone wrote, it leaves their words and answers as it did", async () => {
  const { session, page } = await surfaceOf(line("a", "One"), line("b", "Two"));
  const old = named(await page.finish("one"));
  const bobs = await versionsPage(server, bob, session, "Bob's page");
  const { versions } = await page.list();
  const { revision } = await page.read();
  // By Bob too, who has no version of his own at this revision.
  const asked = [() => page.bringBack("whole", old), () => page.bringBack("one line", old, "a"), () => bobs.bringBack("Bob's", old)];
  const first = [];
  for (const ask of asked) first.push(done(await ask()));
  assert.deepEqual(first, asked.map(() => ({ ok: true, revision, refs: [] })));
  assert.deepEqual((await page.list()).versions, versions, "nothing changed, so there is no version more");

  await type(bobs, "a", "Bob was here. ");
  await changed(bobs, line("bobs", "Bob's line"));
  const all = await allTold(page, session);
  for (const [n, ask] of asked.entries()) assert.deepEqual(await ask(), first[n]);
  assert.equal((await page.operate("undo", { do: "undo", operation: "whole" })).ok, false, "there is nothing of it to undo");
  assert.deepEqual(await allTold(page, session), all);
});

void it("rule: brought back while someone types and adds lines, it is worked out on what is there, and every word is on the surface or in a version", async () => {
  const { session, page } = await surfaceOf(line("a", "One"), line("b", "Two"));
  const old = named(await page.finish("one"));
  await changed(page, { do: "text", ref: "b", old: "Two", new: "Second" });
  const bobs = await versionsPage(server, bob, session, "Bob's page");
  const sent = Array.from({ length: 12 }, (_, n) => `w${String(n)}. `);
  // Each where the caret of a page that has the newest words is.
  const typing = (async () => { for (const word of sent) await type(bobs, "a", word); })();
  let tries = 0;
  const bring = async (): Promise<void> => {
    const told = await page.bringBack("back", old);
    if (told.ok) return;
    assert.ok(told.again && tries++ < 50, told.say);
    await bring();
  };
  await bring();
  await typing;
  const texts = [await page.stands()];
  const { versions } = await page.list();
  for (const { id } of versions) texts.push((await page.readVersion(id)).blocks);
  const all = texts.flatMap((blocks) => blocks.map(({ words }) => words[""] ?? ""));
  for (const word of sent) assert.ok(all.some((text) => text.includes(word.trim())), `${word}is nowhere`);
  assert.ok(versions.some(({ act }) => act === "back"));
});
