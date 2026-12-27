// roam-page-turns#acceptance-answer-here and #acceptance-turn-context, up to the call: a comment and a reply on a live surface
// are in their thread and start Exo once, or neither, and Exo answers in the thread it names. On Pi Roam's offline test server
// with the plugin's own server.ts and worker; only the model is scripted. No browser: the boxes are the editor's.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceActs } from "../contract.ts";
import { StoreObject } from "../surface-store.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, exoOf, opened, personAt, startServer } from "./support.ts";

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
let session: SessionId;
let page: Awaited<ReturnType<typeof clientOf>>;

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
beforeEach(async () => {
  // Exo answers each comment it was just sent in that comment's thread, all in one go, and then says something outside.
  model = await scriptedModel(({ messages }) => {
    const asked = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map((message) => dataIn(wordsOf(message), "surface-act"));
    const threads = asked.flatMap((act) => (act as { thread?: string } | null)?.thread ?? []);
    if (threads.length === 0) return { say: "I answered in the comments." };
    return { run: threads.map((thread) => `await tools.exosurface__surfaces__tools__reply({ thread: "${thread}", text: "About ${thread}" });`).join("\n") };
  });
  server = await startServer();
  ann = await personAt(server, "Ann");
  session = await startSession(server, ann, model);
  const drawn = await (await clientOf(server, exoOf(session), session)).act(
    insert("costs", heading, { "": "Costs" }), insert("budget", plain, { "": "Budget: 900" }),
    insert("days", heading, { "": "Days" }), insert("itinerary", plain, { "": "Rome, then Bari" }),
  );
  assert.ok(drawn.ok, JSON.stringify(drawn));
  page = await clientOf(server, ann, session);
});
afterEach(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

const actsOf = async (who: PagePerson) => (await server.client(who, context)).get(SurfaceActs, { session }, context);
/** What the store keeps of the comments, oldest first, and the words of Exo's that are kept for the fallback. */
const kept = () => server.host.root(async (ctx) => {
  const store = await ctx.get(StoreObject, {});
  const { items } = await store.threadMessages.of.page({ session }, 50, ctx);
  return {
    messages: items.map(({ thread, block, author, text }) => `${thread} on ${block}, ${author.kind === "person" ? author.name : "Exo"}: ${text}`),
    undelivered: (await store.undelivered.ofSession.page({ session }, 10, ctx)).items,
  };
}, context);
async function eventually(what: string, done: () => Promise<boolean> | boolean): Promise<void> {
  const end = Date.now() + 30_000;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`Not within 30 s: ${what}; ${JSON.stringify([await kept(), turnsOf(model)])}`);
    await sleep(20);
  }
}
/** Exo has answered so many messages, and has said its words outside after the last of them. */
const answers = (count: number) => eventually(`${String(count)} answers`, async () =>
  (await kept()).messages.filter((line) => line.includes(", Exo: ")).length === count && model.requests.at(-1)?.messages.at(-1)?.role === "tool");
const sectionsIn = (words: string) =>
  (dataIn(words, "surface-start") as { sections: { ref: string; blocks: { ref: string }[] }[] }).sections.map(({ ref, blocks }) => [ref, ...blocks.map((block) => block.ref)]);

void it("takes two comments sent before the first answer to Exo in order, once each, with block, section and thread; each reply is in its own thread", async () => {
  const { comment } = await actsOf(ann);
  const answer = model.hold();
  const first = { cause: "one", page: "a page", message: "m1", text: "Too <much>", on: { block: "budget", thread: "t-budget" } };
  assert.deepEqual(await comment(first, context), { ok: true });
  assert.deepEqual(await comment({ ...first, cause: "two", message: "m2", text: "Bari first", on: { block: "itinerary", thread: "t-days" } }, context), { ok: true });
  assert.deepEqual(await comment(first, context), { ok: true }, "its receipt was lost");
  answer();
  await answers(2);
  assert.deepEqual(await comment(first, context), { ok: true }, "delivered again after the answer");

  assert.deepEqual(await comment({ cause: "three", page: "a page", message: "m3", text: "Why?", on: { thread: "t-budget" } }, context), { ok: true });
  await answers(3);
  const turns = turnsOf(model);
  // Four would be one sent twice, or a correction for the words after a reply.
  assert.deepEqual(turns.map((words) => dataIn(words, "surface-act")), [
    { kind: "comment", ref: "budget", thread: "t-budget" }, { kind: "comment", ref: "itinerary", thread: "t-days" }, { kind: "comment", ref: "budget", thread: "t-budget" },
  ]);
  assert.deepEqual(turns.map(sectionsIn), [[["costs", "costs", "budget"]], [["days", "days", "itinerary"]], [["costs", "costs", "budget"]]]);
  assert.ok(turns[0]?.includes(`<sender kind="person" person="${ann.person}"`) && turns[0].includes("Too <much>"), turns[0]);
  const { messages, undelivered } = await kept();
  assert.deepEqual(messages.filter((line) => line.startsWith("t-budget")), [
    "t-budget on budget, Ann: Too <much>", "t-budget on budget, Exo: About t-budget", "t-budget on budget, Ann: Why?", "t-budget on budget, Exo: About t-budget",
  ]);
  assert.deepEqual(messages.filter((line) => line.startsWith("t-days")), ["t-days on itinerary, Ann: Bari first", "t-days on itinerary, Exo: About t-days"]);
  assert.deepEqual(undelivered, [], "a reply is the answer: its words outside are not kept");
  assert.deepEqual(server.errors, []);
});

void it("gives Exo the thread so far and one line for each other open topic on the block, also once the block is gone", async () => {
  const { comment } = await actsOf(ann);
  const say = (cause: string, text: string, on: Parameters<typeof comment>[0]["on"]) => comment({ cause, page: "a page", message: `m-${cause}`, text, on }, context);
  assert.deepEqual(await say("one", "Too much", { block: "budget", thread: "t-one" }), { ok: true });
  await answers(1);
  assert.deepEqual(await say("two", "In euros?\nOr lire?", { block: "budget", thread: "t-two" }), { ok: true });
  await answers(2);
  assert.deepEqual(dataIn(turnsOf(model).at(-1) ?? "", "surface-thread"), { messages: [], others: [{ thread: "t-one", by: "Ann", text: "Too much" }] }, "a new thread hears of the one before it");
  assert.ok((await page.act({ do: "remove", ref: "budget" })).ok);
  assert.deepEqual(await say("three", "Still?", { thread: "t-one" }), { ok: true });
  await answers(3);
  const last = turnsOf(model).at(-1) ?? "";
  assert.deepEqual(dataIn(last, "surface-thread"), {
    messages: [{ by: "Ann", text: "Too much" }, { by: "Exo", text: "About t-one" }],
    others: [{ thread: "t-two", by: "Ann", text: "In euros?" }],
  });
  assert.deepEqual(sectionsIn(last), [], "the block's section went with it");
  assert.deepEqual((dataIn(last, "surface-start") as { index: { ref: string }[] }).index.map(({ ref }) => ref), ["costs", "days"]);
  assert.equal((await kept()).messages.at(-1), "t-one on budget, Exo: About t-one");
});

void it("saves neither the message nor the act when it refuses, says why, and starts no turn", async () => {
  const viewer = await person(server, { name: "Vic", in: [(await thingsStore(server.host, context)).pi], role: "viewer" }, context);
  await opened(await server.client(viewer, context), session, "a page");
  await clientOf(server, ann, session, context, "older");
  await clientOf(server, ann, session, context, "newer");
  assert.ok((await (await clientOf(server, exoOf(session), session)).act({ do: "remove", ref: "itinerary" })).ok);
  const [hers, his] = [await actsOf(ann), await actsOf(viewer)];
  const saved = () => [...storedRows(server.dataDir, session).keys()];
  const before = saved();
  const act = { page: "newer", message: "m", text: "Hm", on: { block: "budget", thread: "t" } };
  const refused = [
    [await hers.comment({ ...act, cause: "blank", text: " \n " }, context), /Write something/],
    [await hers.comment({ ...act, cause: "gone", on: { block: "itinerary", thread: "t" } }, context), /no longer on the surface/],
    [await hers.comment({ ...act, cause: "unknown", on: { thread: "never" } }, context), /thread is no longer there/],
    [await his.comment({ ...act, page: "a page", cause: "reader" }, context), /right/],
  ] as const;
  for (const [answer, why] of refused) {
    assert.ok(!answer.ok);
    assert.equal(answer.again, false);
    assert.match(answer.say, why);
  }
  await assert.rejects(hers.comment({ ...act, page: "older", cause: "older" }, context), (error) => error instanceof PluginError && error.code === "elsewhere");
  assert.deepEqual([saved(), (await kept()).messages], [before, []]);

  assert.deepEqual(await hers.comment({ ...act, cause: "good" }, context), { ok: true });
  await answers(1);
  assert.equal(turnsOf(model).length, 1);
});
