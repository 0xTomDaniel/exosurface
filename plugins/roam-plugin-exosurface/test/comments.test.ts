// The comments on a surface, for two people on Pi Roam's offline test server: real store, real restarts. A comment is posted by
// a caller of the test's own (comments/server.ts), as the page turns will post it (#468).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { answerOf, type Caller, poster, reader } from "./comments/people.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, opened, personAt, startServer, WITH_COMMENTS } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
before(async () => {
  server = await startServer({ facets: WITH_COMMENTS });
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

const on = (session: SessionId, who: Caller) => poster(server, session, who);
const threadsAt = (session: SessionId, who: typeof ann) => reader(server, session, who);
/** A surface with two lines, and its document for Ann. */
async function lines() {
  const session = await newSurface(server, ann);
  const [hers, his] = [await on(session, ann), await on(session, bob)];
  const document = await clientOf(server, ann, session);
  assert.ok((await document.act(insert("b1", plain, { "": "Lunch" }), insert("b2", plain, { "": "Dinner" }))).ok);
  return { session, hers, his, document };
}

void it("rule: a comment and a reply are at the other person's at once, by whom the server knows, and after a restart", async () => {
  const { session, hers, his } = await lines();
  assert.equal(answerOf(await hers.add("1", "b1", "Does one o'clock work?\nOr two?")), "saved");
  await his.sees("t-1 Ann: Does one o'clock work?\nOr two?");
  assert.equal(answerOf(await his.reply("2", "t-1", "Two.")), "saved");
  assert.equal(answerOf(await (await on(session, exoOf(session))).reply("3", "t-1", "Booked.")), "saved");
  const all = ["t-1 Ann: Does one o'clock work?\nOr two?", "t-1 Bob: Two.", "t-1 Exo: Booked."];
  await hers.sees(...all);
  assert.deepEqual(hers.messages().map(({ block }) => block), ["b1", "b1", "b1"]);
  const times = hers.messages().map(({ at }) => at);
  assert.ok(times.every((at, n) => n === 0 || at > (times[n - 1] ?? at)), String(times));
  server = await server.restart(context);
  await (await on(session, bob)).sees(...all);
});

void it("rule: the same act sent twice, at once or after its answer is lost with the server, is there once", async () => {
  const { session, hers } = await lines();
  assert.deepEqual((await Promise.all([hers.add("1", "b1", "Once"), hers.add("1", "b1", "Once")])).map(answerOf).sort(), ["repeated", "saved"]);
  server = await server.restart(context);
  const again = await on(session, ann);
  assert.equal(answerOf(await again.add("1", "b1", "Once")), "repeated");
  // Another person's act of the same id is an act of its own.
  assert.equal(answerOf(await (await on(session, bob)).send({ cause: "1", on: { block: "b1", thread: "his" }, message: "his", text: "Mine" })), "saved");
  await again.sees("t-1 Ann: Once", "his Bob: Mine");
});

void it("rule: two people who comment at once both have their comment there", async () => {
  const { hers, his } = await lines();
  const sent = Array.from({ length: 10 }, (_, n) => [hers.add(`a${String(n)}`, "b1", "hers"), his.add(`b${String(n)}`, "b1", "his")]).flat();
  assert.deepEqual(new Set((await Promise.all(sent)).map(answerOf)), new Set(["saved"]));
  for (const one of [hers, his]) await one.has(20);
  assert.equal(new Set(hers.messages().map(({ at }) => at)).size, 20);
});

void it("rule: a new thread on a block that has gone is refused with the reason; a removed block's threads stay, take replies, and are there when it is back", async () => {
  const { hers, his, document } = await lines();
  await hers.add("1", "b1", "Before");
  assert.ok((await document.operate("gone", { do: "remove", ref: "b1" })).ok);
  assert.deepEqual(await his.add("2", "b1", "Too late"), { ok: false, code: "gone", say: "This block is no longer on the surface. Your comment was not added." });
  assert.equal(answerOf(await his.add("3", "never", "Nowhere")), "gone");
  assert.equal(answerOf(await his.reply("4", "t-1", "Still here")), "saved");
  assert.ok((await document.act({ do: "undo", operation: "gone" })).ok);
  await hers.sees("t-1 Ann: Before", "t-1 Bob: Still here");
  assert.deepEqual(his.notes(), ["1", "4"]);
  assert.equal(answerOf(await his.add("2", "b1", "Now")), "saved");
});

void it("rule: a save holds the comment and the caller's own row, or neither", async () => {
  const { hers } = await lines();
  await assert.rejects(hers.send({ cause: "1", on: { block: "b1", thread: "t" }, message: "m", text: "Lost", breaks: true }));
  assert.equal(answerOf(await hers.reply("2", "nowhere", "Lost")), "gone");
  assert.equal(answerOf(await hers.add("3", "b1", "  \n ")), "blank");
  assert.deepEqual([hers.texts(), hers.notes()], [[], []]);
  assert.equal(answerOf(await hers.send({ cause: "1", on: { block: "b1", thread: "t" }, message: "m", text: "Kept" })), "saved");
  await hers.sees("t Ann: Kept");
  assert.deepEqual(hers.notes(), ["1"]);
});

void it("rule: whoever answers reads one thread whole, and how each other thread on its block began", async () => {
  const { hers, his } = await lines();
  await hers.add("1", "b1", "Food?");
  await his.reply("2", "t-1", "Soup.");
  await hers.add("3", "b1", "Drinks?");
  await his.reply("4", "t-3", "Tea.");
  await hers.add("5", "b2", "Elsewhere");
  const { thread, others } = (await his.about("t-1")) as { thread: { block: string; messages: { text: string }[] }; others: { thread: string; text: string }[] };
  assert.deepEqual([thread.block, thread.messages.map(({ text }) => text)], ["b1", ["Food?", "Soup."]]);
  assert.deepEqual(others.map(({ thread: of, text }) => [of, text]), [["t-3", "Drinks?"]]);
  assert.equal(await his.about("nowhere"), null);
});

void it("rule: a forgotten session leaves no row of its comments, and another keeps its own", async () => {
  const [gone, kept] = [await lines(), await lines()];
  for (const { session, hers, his } of [gone, kept]) {
    await hers.add("1", "b1", "Private");
    await his.reply("2", "t-1", "Too");
    await (await threadsAt(session, ann)).resolve("r", "t-1");
  }
  const threadRows = ({ session }: typeof gone) => [...storedRows(server.dataDir, session).keys()].filter((key) => key.startsWith("thread-"));
  const before = threadRows(kept);
  assert.deepEqual([...new Set(before.map((key) => key.split(" ")[0]))].sort(), ["thread-acts", "thread-messages", "thread-readers", "thread-reads", "thread-resolved", "thread-resolvers"]);
  assert.deepEqual(threadRows(gone).length, before.length);
  await gone.hers.forget();
  await gone.hers.forget();
  assert.deepEqual([threadRows(gone), threadRows(kept)], [[], before]);
});

void it("shared-page#acceptance-unread-each: a comment one person has read is still new to the other, also after a restart", async () => {
  const { session, hers, his } = await lines();
  await his.add("0", "b1", "From before Ann came");
  const mine = await threadsAt(session, ann);
  await mine.sees("b1", "t-0 1, new 0");
  const cat = await personAt(server, "Cat");
  const cats = await threadsAt(session, cat);
  await his.add("1", "b1", "New to both");
  await his.reply("2", "t-1", "And this");
  await Promise.all([mine, cats].map((one) => one.sees("b1", "t-0 1, new 0", "t-1 2, new 2")));
  assert.deepEqual(await mine.read("t-1", "m-1"), { ok: true });
  await mine.sees("b1", "t-0 1, new 0", "t-1 2, new 1");
  assert.deepEqual(await mine.read("t-1", "m-2"), { ok: true });
  assert.deepEqual(await mine.read("t-1", "m-1"), { ok: true }); // Late, and nothing goes back.
  await mine.sees("b1", "t-0 1, new 0", "t-1 2, new 0");
  assert.deepEqual(cats.shown("b1"), ["t-0 1, new 0", "t-1 2, new 2"]);
  // Whoever answers has read what they answer, and their own words are not new to them.
  await hers.reply("3", "t-1", "Fine");
  await cats.sees("b1", "t-0 1, new 0", "t-1 3, new 3");
  await mine.sees("b1", "t-0 1, new 0", "t-1 3, new 0");
  server = await server.restart(context);
  await (await threadsAt(session, ann)).sees("b1", "t-0 1, new 0", "t-1 3, new 0");
  await (await threadsAt(session, cat)).sees("b1", "t-0 1, new 0", "t-1 3, new 3");
});

void it("rule: a thread one person resolves or reopens is so for the other at once, once for each act, and after a restart; a reply opens it again", async () => {
  const { session, hers, his } = await lines();
  const [mine, bobs] = [await threadsAt(session, ann), await threadsAt(session, bob)];
  await hers.add("1", "b1", "One");
  await hers.add("2", "b1", "Two");
  assert.deepEqual(await bobs.resolve("r1", "t-1"), { ok: true });
  await mine.sees("b1", "t-1 1, new 0, resolved", "t-2 1, new 0");
  assert.deepEqual(await mine.reopen("r2", "t-1"), { ok: true });
  await bobs.sees("b1", "t-1 1, new 1", "t-2 1, new 1");
  // Its answer was lost, so Bob's page sends it again: what Ann did since stays.
  assert.deepEqual(await bobs.resolve("r1", "t-1"), { ok: true });
  assert.deepEqual(await bobs.resolve("r3", "t-2"), { ok: true });
  await mine.sees("b1", "t-1 1, new 0", "t-2 1, new 0, resolved");
  assert.deepEqual(((await his.about("t-1")) as { others: unknown[] }).others, []);
  server = await server.restart(context);
  const again = await threadsAt(session, ann);
  await again.sees("b1", "t-1 1, new 0", "t-2 1, new 0, resolved");
  await (await on(session, bob)).reply("4", "t-2", "Not yet");
  await again.sees("b1", "t-1 1, new 0", "t-2 2, new 1");
});

void it("rule: resolving and reopening need the right to write and the page that has the surface; reading needs neither; a stranger gets nothing", async () => {
  const { session, hers } = await lines();
  const { pi } = await thingsStore(server.host, context);
  const vic = await person(server, { name: "Vic", in: [pi], role: "viewer" }, context);
  const [mine, vics] = [await threadsAt(session, ann), await threadsAt(session, vic)];
  await hers.add("1", "b1", "One");
  await vics.sees("b1", "t-1 1, new 1");
  const rows = () => [...storedRows(server.dataDir, session).keys()].filter((key) => key.startsWith("thread-")).sort();
  const before = rows();
  const codeOf = async (told: ReturnType<typeof mine.resolve>) => { const answer = await told; return answer.ok ? "saved" : answer.code; };
  await opened(await server.client(vic, context), session, "a page");
  await opened(await server.client(ann, context), session, "newer");
  for (const does of ["resolve", "reopen"] as const) {
    assert.equal(await codeOf(vics[does]("v", "t-1")), "denied");
    assert.equal(await codeOf(mine[does]("a", "t-1", "a page")), "elsewhere");
    assert.equal(await codeOf(mine[does]("a", "t-1", "never opened")), "elsewhere");
    assert.equal(await codeOf(mine[does]("a", "nowhere", "newer")), "gone");
  }
  assert.deepEqual([rows(), mine.shown("b1")], [before, ["t-1 1, new 0"]]);
  assert.deepEqual(await vics.read("t-1", "m-1"), { ok: true });
  await vics.sees("b1", "t-1 1, new 0");
  assert.equal(await codeOf(mine.resolve("a", "t-1", "newer")), "saved");
  const sam = await person(server, { name: "Sam" }, context);
  await assert.rejects((await server.client(sam, context)).get(SurfaceThreads, { session }, context), /access/);
});

void it("rule: the comments of a joined line show on the line it went to, and on that one's when it is joined on; an undo puts them back on their own", async () => {
  const { session, hers, document } = await lines();
  assert.ok((await document.act(insert("b3", plain, { "": "Tea" }))).ok);
  const bobs = await threadsAt(session, bob);
  await hers.add("1", "b3", "Green?");
  await hers.add("2", "b2", "At eight?");
  assert.ok((await document.operate("tea", { do: "join", ref: "b3", into: "b2" })).ok);
  await bobs.sees("b2", "t-1 1, new 1", "t-2 1, new 1");
  assert.deepEqual(bobs.shown("b3"), []);
  assert.ok((await document.operate("dinner", { do: "join", ref: "b2", into: "b1" })).ok);
  await bobs.sees("b1", "t-1 1, new 1", "t-2 1, new 1");
  assert.equal(answerOf(await (await on(session, bob)).reply("3", "t-1", "Black.")), "saved");
  await bobs.sees("b1", "t-1 2, new 0", "t-2 1, new 1");
  // The comment itself keeps its own line.
  assert.deepEqual(new Set(hers.messages().map(({ thread, block }) => `${thread} ${block}`)), new Set(["t-1 b3", "t-2 b2"]));

  assert.ok((await document.act({ do: "undo", operation: "dinner" })).ok);
  await bobs.sees("b2", "t-1 2, new 0", "t-2 1, new 1");
  assert.ok((await document.act({ do: "undo", operation: "tea" })).ok);
  await bobs.sees("b3", "t-1 2, new 0");
  await bobs.sees("b2", "t-2 1, new 1");
  assert.deepEqual(bobs.shown("b1"), []);
});

void it("rule: a removed line's comments are told on it, for Removed, with those of the line that was joined to it, and are there when it is back", async () => {
  const { session, hers, document } = await lines();
  const bobs = await threadsAt(session, bob);
  await hers.add("1", "b2", "At eight?");
  await hers.add("2", "b1", "At one?");
  assert.ok((await document.act({ do: "join", ref: "b2", into: "b1" })).ok);
  assert.ok((await document.operate("gone", { do: "remove", ref: "b1" })).ok);
  await bobs.sees("b1", "t-1 1, new 1", "t-2 1, new 1");
  assert.ok((await document.act({ do: "putBack", ref: "b1" })).ok);
  await bobs.sees("b1", "t-1 1, new 1", "t-2 1, new 1");
});

void it("rule: the comments of a line that is removed and was joined to none are told on that line", async () => {
  const { session, hers, document } = await lines();
  const bobs = await threadsAt(session, bob);
  await hers.add("1", "b2", "At eight?");
  assert.ok((await document.act({ do: "remove", ref: "b2" })).ok);
  await bobs.sees("b2", "t-1 1, new 1");
  assert.deepEqual(bobs.shown("b1"), []);
});
