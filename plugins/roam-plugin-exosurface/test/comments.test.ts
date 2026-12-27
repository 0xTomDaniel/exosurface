// The comments on a surface, for two people on Pi Roam's offline test server: real store, real restarts. A comment is posted by
// a caller of the test's own (comments/server.ts), as the page turns will post it (#468).
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { type TestServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Commenting } from "./comments/contract.ts";
import { insert, plain } from "./every-kind.ts";
import { notesOf, storedRows } from "./stored.ts";
import { clientOf, exoOf, newSurface, opened, personAt, startServer, WITH_COMMENTS } from "./support.ts";

let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
let bob: typeof ann;
before(async () => {
  server = await startServer({ facets: WITH_COMMENTS });
  [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
});
after(() => server.close(context));

/** One caller on the comments of `session`. */
async function on(session: SessionId, who: typeof ann | ReturnType<typeof exoOf>) {
  const client = await server.client(who, context);
  if (who.kind === "person") await opened(client, session, "a page");
  const held = await client.get(Commenting, { session }, context);
  const page = who.kind === "person" ? { page: "a page" } : {};
  type Asked = Parameters<typeof held.comment>[0];
  const texts = () => held.messages.value.map(({ thread, author, text }) => `${thread} ${author.kind === "person" ? author.name : "Exo"}: ${text}`);
  return {
    send: (asked: Asked) => held.comment({ ...page, ...asked }, context),
    add: (id: string, block: string, text: string) => held.comment({ ...page, cause: id, on: { block, thread: `t-${id}` }, message: `m-${id}`, text }, context),
    reply: (id: string, thread: string, text: string) => held.comment({ ...page, cause: id, on: { thread }, message: `m-${id}`, text }, context),
    about: (thread: string) => held.about({ thread }, context),
    forget: () => held.forget({}, context),
    messages: () => held.messages.value,
    notes: () => notesOf(server.dataDir, session),
    texts,
    has: async (count: number) => { await until(held.messages, (now) => now.length === count, within(`${String(count)} comments`, context)); },
    sees: async (...wanted: string[]) => {
      await until(held.messages, () => texts().join("\n") === wanted.join("\n"), within(`${wanted.join(", ")}, not ${texts().join(", ")}`, context));
    },
  };
}
/** A surface with two lines, and its document for Ann. */
async function lines() {
  const session = await newSurface(server, ann);
  const [hers, his] = [await on(session, ann), await on(session, bob)];
  const document = await clientOf(server, ann, session);
  assert.ok((await document.act(insert("b1", plain, { "": "Lunch" }), insert("b2", plain, { "": "Dinner" }))).ok);
  return { session, hers, his, document };
}
const answerOf = (told: unknown) => {
  const { ok, code, repeated, value } = told as { ok: boolean; code?: string; repeated?: boolean; value?: { repeated: boolean } };
  return ok ? ((value?.repeated ?? repeated) === true ? "repeated" : "saved") : code;
};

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
  for (const { hers, his } of [gone, kept]) {
    await hers.add("1", "b1", "Private");
    await his.reply("2", "t-1", "Too");
  }
  const threadRows = ({ session }: typeof gone) => [...storedRows(server.dataDir, session).keys()].filter((key) => key.startsWith("thread-"));
  const before = threadRows(kept);
  assert.ok(before.length > 0);
  assert.deepEqual(threadRows(gone).length, before.length);
  await gone.hers.forget();
  await gone.hers.forget();
  assert.deepEqual([threadRows(gone), threadRows(kept)], [[], before]);
});
