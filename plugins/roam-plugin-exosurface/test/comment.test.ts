// roam-page-turns#acceptance-answer-here and #acceptance-turn-context, up to the call: a comment and a reply on a live surface
// are in their thread and start Exo once, or neither, and Exo answers in the thread it names. On Pi Roam's offline test server
// with the plugin's own server.ts and worker; only the model is scripted. No browser: the boxes are the editor's.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { actIn, dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceActs } from "../contract.ts";
import { StoreObject } from "../surface-store.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { insert, plain } from "./every-kind.ts";
import { storedAct, storedRows } from "./stored.ts";
import { clientOf, exoOf, opened, personAt, startServer, namedAct } from "./support.ts";

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
let session: SessionId;
let page: Awaited<ReturnType<typeof clientOf>>;
let exo: Script;
/** Exo answers each comment it was just sent in that comment's thread, all in one go, and then says something outside. */
const replies: Script = ({ messages }) => {
  const asked = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map((message) => dataIn(wordsOf(message), "surface-act"));
  return replyIn(...asked.flatMap((act) => (act as { thread?: string } | null)?.thread ?? []));
};
const replyIn = (...threads: string[]) => threads.length === 0 ? { say: "I answered in the comments." }
  : { run: threads.map((thread) => `await tools.exosurface__surfaces__tools__reply({ thread: "${thread}", text: "About ${thread}" });`).join("\n") };

const heading = { type: "text", text: true, value: { as: "heading", level: 1 } } as const;
beforeEach(async () => {
  exo = replies;
  model = await scriptedModel((request) => exo(request));
  server = await startServer();
  ann = await personAt(server, "Ann");
  session = await startSession(server, ann, model);
  const drawn = await (await clientOf(server, exoOf(session), session)).actIn(0,
    insert("costs", heading, { "": "Costs" }), insert("budget", plain, { "": "Budget: 900" }),
    insert("days", heading, { "": "Days" }), insert("itinerary", plain, { "": "Rome, then Bari" }),
    insert("go", { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } }, { "": "Book it" }),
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
  (dataIn(words, "surface") as { sections: { ref: string; blocks: { ref: string }[] }[] }).sections.map(({ ref, blocks }) => [ref, ...blocks.map((block) => block.ref)]);

void it("roam-page-turns#acceptance-queued-pages, acceptance-answer-here: takes two comments sent before the first answer to Exo in order, once each, with block, section and thread; each reply is in its own thread", async () => {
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
  assert.deepEqual(turns.map(namedAct), [
    { act: "one", kind: "comment", ref: "budget", thread: "t-budget" }, { act: "two", kind: "comment", ref: "itinerary", thread: "t-days" }, { act: "three", kind: "comment", ref: "budget", thread: "t-budget" },
  ]);
  for (const words of turns) {
    assert.match((dataIn(words, "surface") as { answer: string }).answer, /sees only the surface.*end the turn without any words/);
    assert.doesNotMatch(actIn(words), /sees only the surface/, "never as the person's own words");
  }
  // The second comment joined the round of the first: Exo is shown what both are about.
  assert.deepEqual(turns.map(sectionsIn), [[["costs", "costs", "budget"]], [["costs", "costs", "budget"], ["days", "days", "itinerary", "go"]], [["costs", "costs", "budget"]]]);
  assert.ok(turns[0]?.includes(`<sender kind="person" person="${ann.person}"`) && turns[0].includes("Too <much>"), turns[0]);
  const { messages, undelivered } = await kept();
  assert.deepEqual(messages.filter((line) => line.startsWith("t-budget")), [
    "t-budget on budget, Ann: Too <much>", "t-budget on budget, Exo: About t-budget", "t-budget on budget, Ann: Why?", "t-budget on budget, Exo: About t-budget",
  ]);
  assert.deepEqual(messages.filter((line) => line.startsWith("t-days")), ["t-days on itinerary, Ann: Bari first", "t-days on itinerary, Exo: About t-days"]);
  assert.deepEqual(undelivered, [], "a reply is the answer: its words outside are not kept");
  assert.deepEqual(server.errors, []);
});

void it("roam-page-turns#acceptance-isolation: a question goes to Exo in the session it was asked in, and its answer too, while the person opens another of theirs with the same block", async () => {
  const other = await startSession(server, ann, model);
  assert.ok((await (await clientOf(server, exoOf(other), other)).actIn(0, insert("budget", plain, { "": "Budget: 500" }))).ok);
  const client = await server.client(ann, context);
  const answer = model.hold();
  assert.deepEqual(await (await actsOf(ann)).comment({ cause: "one", page: "a page", message: "m1", text: "Too much?", on: { block: "budget", thread: "t-budget" } }, context), { ok: true });
  await eventually("Exo asked", () => turnsOf(model).length === 1);

  const there = await clientOf(server, ann, other);
  const [threads, before] = [await client.get(SurfaceThreads, { session: other }, context), await there.read()];
  answer();
  const asked = await client.get(SurfaceThreads, { session }, context);
  await eventually("the answer where it was asked", () => asked.messages.value.length === 2);
  await eventually("the turn's last request", () => model.requests.at(-1)?.messages.at(-1)?.role === "tool");

  assert.deepEqual(asked.messages.value.map(({ thread, block, author, text }) => [thread, block, author.kind, text]), [["t-budget", "budget", "person", "Too much?"], ["t-budget", "budget", "exo", "About t-budget"]]);
  assert.deepEqual([threads.messages.value, await there.read()], [[], before], "the other surface is as it was");
  const turns = turnsOf(model);
  assert.equal(turns.length, 1, "Exo was asked in one session");
  assert.ok(turns[0]?.includes("Budget: 900") && !turns[0].includes("Budget: 500"), "with the surface it was asked on");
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
  assert.deepEqual((dataIn(last, "surface") as { index: { ref: string }[] }).index.map(({ ref }) => ref), ["costs", "days"]);
  assert.equal((await kept()).messages.at(-1), "t-one on budget, Exo: About t-one");
});

void it("tells a reply on a joined line with the line its words went to at last, and with the whole surface once that is gone too; the thread goes on", async () => {
  const { comment } = await actsOf(ann);
  const say = (cause: string, on: Parameters<typeof comment>[0]["on"]) => comment({ cause, page: "a page", message: `m-${cause}`, text: "Hm", on }, context);
  assert.deepEqual(await say("one", { block: "itinerary", thread: "t-days" }), { ok: true });
  await answers(1);
  for (const [ref, into] of [["itinerary", "days"], ["days", "budget"]] as const) {
    const joined = await page.act({ do: "join", ref, into });
    assert.ok(joined.ok, JSON.stringify(joined));
  }
  assert.deepEqual(await say("two", { thread: "t-days" }), { ok: true });
  await answers(2);
  assert.ok((await page.act({ do: "remove", ref: "budget" })).ok);
  assert.deepEqual(await say("three", { thread: "t-days" }), { ok: true });
  await answers(3);
  const [, joined = "", gone = ""] = turnsOf(model);
  assert.deepEqual(namedAct(joined), { act: "two", kind: "comment", ref: "budget", thread: "t-days" });
  assert.deepEqual(sectionsIn(joined), [["costs", "costs", "budget", "go"]]);
  assert.deepEqual(namedAct(gone), { act: "three", kind: "comment", ref: null, thread: "t-days" });
  assert.deepEqual(sectionsIn(gone), []);
  assert.deepEqual((await kept()).messages.filter((line) => line.includes("Exo")), Array(3).fill("t-days on itinerary, Exo: About t-days"));
  assert.deepEqual(server.errors, []);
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

/** What Exo is told when it ended in words with acts still open. */
const isCorrection = (words: string) => words.includes("only on this surface");
/**
 * Exo gets a comment on the budget and `other` in one turn, replies to the comment alone and then says `Outside.`; sent back,
 * it does `then`. Gives the one correction, and what is kept once a later comment was answered: nothing more came in between.
 */
async function oneOfTwo(other: (acts: Awaited<ReturnType<typeof actsOf>>) => Promise<unknown>, then: Script) {
  const acts = await actsOf(ann);
  const say = (cause: string, thread: string) => acts.comment({ cause, page: "a page", message: `m-${cause}`, text: "Hm", on: { block: "budget", thread } }, context);
  const answer = model.hold();
  await say("zero", "t-zero");
  await eventually("Exo at work", () => model.requests.length === 1);
  await say("one", "t-budget");
  await other(acts);
  await eventually("both accepted", () => ["one", "two"].every((cause) => typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] === "number"));
  let sentBack = false;
  exo = (request) => {
    const last = wordsOf(request.messages.at(-1) ?? { role: "none" });
    sentBack ||= isCorrection(last);
    if (sentBack) return then(request);
    if (request.messages.at(-1)?.role !== "tool") return last.includes("t-zero") ? replyIn("t-zero") : replyIn("t-budget");
    return { say: turnsOf(model).length === 1 ? "" : "Outside." };
  };
  answer();
  await eventually("a correction and its end", () => sentBack);
  await sleep(500);
  exo = replies;
  await say("last", "t-last");
  await eventually("a later answer", async () => (await kept()).messages.includes("t-last on budget, Exo: About t-last"));
  const [correction = "", ...more] = turnsOf(model).filter(isCorrection);
  assert.deepEqual(more, [], "one correction a round");
  return { correction, ...(await kept()) };
}
const onDays = (acts: Awaited<ReturnType<typeof actsOf>>) =>
  acts.comment({ cause: "two", page: "a page", message: "m-two", text: "Bari first", on: { block: "itinerary", thread: "t-days" } }, context);

void it("sends Exo back once for the comment it answered outside, names that one alone, and keeps nothing once each thread has its answer", async () => {
  const { correction, messages, undelivered } = await oneOfTwo(onDays, ({ messages }) => messages.at(-1)?.role === "tool" ? { say: "" } : replyIn("t-days"));
  assert.match(correction, /"kind":"comment","ref":"itinerary","thread":"t-days"/);
  assert.doesNotMatch(correction, /t-budget/);
  for (const line of ["t-budget on budget, Exo: About t-budget", "t-days on itinerary, Exo: About t-days"]) assert.equal(messages.filter((one) => one === line).length, 1, line);
  assert.deepEqual(undelivered, []);
});

void it("keeps the words for the comment that has no answer after the correction either, and for no other", async () => {
  const { undelivered } = await oneOfTwo(onDays, () => ({ say: "Outside again." }));
  assert.deepEqual(undelivered.map(({ causes, text }) => ({ causes, text })), [{ causes: ["two"], text: "Outside again." }]);
});

void it("does not take a reply to a comment for the answer of a press in the same turn", async () => {
  const { correction, undelivered } = await oneOfTwo((acts) => acts.press({ cause: "two", page: "a page", ref: "go" }, context), () => ({ say: "" }));
  assert.match(correction, /"kind":"press","ref":"go"/);
  assert.doesNotMatch(correction, /t-budget/);
  assert.deepEqual(undelivered.map(({ text }) => text), ["Outside."]);
});
