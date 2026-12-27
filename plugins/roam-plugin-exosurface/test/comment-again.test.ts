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
const endOf = async (cause: string) => {
  for (const end = Date.now() + 30_000; Date.now() < end;) {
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
