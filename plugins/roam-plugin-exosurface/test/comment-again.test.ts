// A comment whose turn failed, asked again under its own message, on a real Pi Roam server; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { PagePerson } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { dataIn, turnsOf } from "../demo/estimate.ts";
import { answeredTrip } from "../demo/surface-answers.ts";
import { StoreObject } from "../surface-store.ts";
import { killWorker } from "./kill-worker.ts";
import { clientOf } from "./support.ts";

let trip: Awaited<ReturnType<typeof answeredTrip>>;
let session: SessionId;
before(async () => {
  trip = await answeredTrip();
  ({ session } = trip);
  for (const who of [trip.ann, trip.bob]) await clientOf(trip.server, who, session);
});
after(() => trip.close());

const actsOf = async (who: PagePerson) => (await trip.server.client(who, context)).get(SurfaceActs, { session }, context);
const saidIn = (thread: string) => trip.server.host.root(async (ctx) => {
  const { items } = await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 50, ctx);
  return items.filter((one) => one.thread === thread).map(({ author, text }) => `${author.kind === "person" ? author.name : "Exo"}: ${text}`);
}, context);
const turnsIn = (thread: string) => turnsOf(trip.model).filter((words) => (dataIn(words, "surface-act") as { thread?: string } | null)?.thread === thread);
/** What the model was given with its newest request, a text for each message. */
const newest = (): readonly string[] => (trip.model.requests.at(-1)?.messages ?? []).filter(({ role }) => role !== "system").map((message) => JSON.stringify(message));
const heldIn = (messages: readonly string[], words: string): number => messages.join("\n").split(words).length - 1;
/** How an act ended that the report still has. */
const endOf = async (cause: string, within = 30_000) => {
  for (const end = Date.now() + within; Date.now() < end;) {
    const act = await trip.server.host.root(async (ctx) => (await (await ctx.get(StoreObject, {})).acts.listed.page({ session }, 50, ctx)).items.find((one) => one.cause === cause), context);
    if (act?.end !== undefined) return act.end;
    await sleep(20);
  }
  throw new Error(`${cause} did not end`);
};

void it("rule: a failed comment is asked again under its own message: once in the thread, one more turn, and the same try again is the same act", async () => {
  const { comment } = await actsOf(trip.ann);
  const act = { page: "a page", message: "m-again", text: "Ask about it" };
  trip.does.breaks = true;
  assert.deepEqual(await comment({ ...act, cause: "first", on: { block: "taxi", thread: "again" } }, context), { ok: true });
  assert.equal(await endOf("first"), "broke");
  trip.does.breaks = false;
  const before = turnsIn("again").length;
  const again = { ...act, cause: "second", on: { thread: "again" } };
  assert.deepEqual(await Promise.all([comment(again, context), comment(again, context)]), [{ ok: true }, { ok: true }]);
  assert.equal(await endOf("second"), "answered");
  assert.deepEqual(await comment(again, context), { ok: true });
  assert.deepEqual(await saidIn("again"), ["Ann: Ask about it", "Exo: Two fit."]);
  const turns = turnsIn("again");
  assert.equal(turns.length, before + 1);
  assert.deepEqual(dataIn(turns.at(-1) ?? "", "surface-thread"), { messages: [], others: [] }, "its words are not told twice");
  assert.equal(heldIn(newest(), "Ask about it"), 1, "Exo's conversation holds them once");
});

void it("rule: a comment that failed twice is held once, and what came with it and what Exo had changed before it broke stay in Exo's conversation", async () => {
  const [{ comment }, page] = [await actsOf(trip.ann), await clientOf(trip.server, trip.ann, session)];
  assert.ok((await page.act({ do: "text", ref: "bags", old: "Pack", new: "Fetch" })).ok);
  const act = { page: "a page", message: "m-twice", text: "Please change it" };
  trip.does.breaks = "after its change";
  assert.deepEqual(await comment({ ...act, cause: "one", finished: ["bags"], on: { block: "taxi", thread: "twice" } }, context), { ok: true });
  assert.equal(await endOf("one"), "broke");
  trip.does.breaks = true;
  assert.deepEqual(await comment({ ...act, cause: "two", on: { thread: "twice" } }, context), { ok: true });
  assert.equal(await endOf("two"), "broke");
  trip.does.breaks = false;
  assert.deepEqual(await comment({ ...act, cause: "three", on: { thread: "twice" } }, context), { ok: true });
  await endOf("three");
  const last = newest();
  assert.deepEqual([heldIn(last, "Please change it"), heldIn(last, "Fetch bags") > 0], [1, true]);
  assert.ok(last.some((words) => words.includes("exosurface__surfaces__tools__change")), "Exo's own change");
  assert.equal(last.filter((words) => words.includes("surface-changes")).length, 1);
});

void it("rule: a failed comment whose line was joined into another meanwhile is held once too when it is asked again, and its failure is cleared", async () => {
  const [{ comment }, page] = [await actsOf(trip.ann), await clientOf(trip.server, trip.ann, session)];
  const act = { page: "a page", message: "m-joined", text: "Ask on a joined line" };
  trip.does.breaks = true;
  assert.deepEqual(await comment({ ...act, cause: "before", on: { block: "line-1", thread: "joined" } }, context), { ok: true });
  assert.equal(await endOf("before"), "broke");
  trip.does.breaks = false;
  assert.ok((await page.act({ do: "join", ref: "line-1", into: "line-0" })).ok);
  assert.deepEqual(await comment({ ...act, cause: "joined", on: { thread: "joined" } }, context), { ok: true });
  assert.equal(await endOf("joined"), "answered");
  assert.equal(heldIn(newest(), "Ask on a joined line"), 1);
  await assert.rejects(endOf("before", 100), /did not end/);
});

void it("rule: a try again wakes a worker that died in another person's turn: one answer, and the words held once", async () => {
  const [{ comment }, { comment: bobs }] = [await actsOf(trip.ann), await actsOf(trip.bob)];
  const act = { page: "a page", message: "m-died", text: "Ask after it died" };
  trip.does.breaks = "after its change"; // Exo was at it, so the scripted one does not take it up in Bob's turn.
  assert.deepEqual(await comment({ ...act, cause: "fails", on: { block: "taxi", thread: "died" } }, context), { ok: true });
  assert.equal(await endOf("fails"), "broke");
  trip.does.breaks = false;
  const free = trip.model.hold();
  try {
    const asked = trip.model.requests.length;
    assert.deepEqual(await bobs({ page: "a page", message: "m-his", text: "Ask his", cause: "his", on: { block: "bags", thread: "his" } }, context), { ok: true });
    for (const end = Date.now() + 10_000; trip.model.requests.length === asked;) {
      assert.ok(Date.now() < end, "Exo began on Bob's");
      await sleep(20);
    }
    await killWorker();
  } finally {
    free();
  }
  assert.deepEqual(await comment({ ...act, cause: "after", on: { thread: "died" } }, context), { ok: true });
  assert.equal(await endOf("after"), "answered");
  assert.equal(heldIn(newest(), "Ask after it died"), 1);
  assert.deepEqual(await saidIn("died"), ["Ann: Ask after it died", "Exo: Two fit."]);
});

void it("rule: a message that is there takes no other person, words or thread", async () => {
  const [hers, his] = [await actsOf(trip.ann), await actsOf(trip.bob)];
  const act = { page: "a page", message: "m-hers", text: "Mine" };
  assert.deepEqual(await hers.comment({ ...act, cause: "hers", on: { block: "bags", thread: "hers" } }, context), { ok: true });
  assert.deepEqual(await hers.comment({ ...act, message: "m-other", cause: "other", on: { block: "bags", thread: "other" } }, context), { ok: true });
  const refused = [
    await his.comment({ ...act, cause: "bob", on: { thread: "hers" } }, context),
    await hers.comment({ ...act, text: "Changed", cause: "words", on: { thread: "hers" } }, context),
    await hers.comment({ ...act, cause: "thread", on: { thread: "other" } }, context),
  ];
  assert.deepEqual(refused.map((answer) => !answer.ok && !answer.again), [true, true, true], JSON.stringify(refused));
  assert.equal(await endOf("other"), "answered");
  assert.deepEqual((await saidIn("hers")).filter((line) => !line.startsWith("Exo")), ["Ann: Mine"]);
  assert.equal([...turnsIn("hers"), ...turnsIn("other")].length, 2);
});
