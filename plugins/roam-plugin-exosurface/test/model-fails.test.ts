// #710: a turn whose model fails goes on with another one, from where it stopped. On Pi Roam's offline test server with real
// session workers and the plugin's own code; only the models are scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { ModelId } from "@earendil-works/pi-roam/v1/providers";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { ExoConversation } from "../contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { type CountingModel, countingModel, longTalk, offer, providerOf, type Talk } from "./support/compaction.ts";
import { clientOf, personAt, startServer } from "./support.ts";

const FAILS = { from: "one", id: "fails", window: 200_000 };
const START = { from: "other", id: "start", window: 200_000 };
let model: CountingModel;
let server: TestServer;
let ann: Awaited<ReturnType<typeof personAt>>;
before(async () => {
  model = await countingModel();
  server = await startServer();
  await offer(server, model, [FAILS, START]);
  ann = await personAt(server, "Ann");
});
after(async () => { try { await server.close(context); } finally { await model.close(); } });

const ASKED = "Write two lines.";
const inserts = (ref: string) => ({
  run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "${ref}", type: "text", value: { as: "plain" }, words: { "": "${ref}" } }] });`,
});

/** The request the session's turn is at, or ended at, as Pi Roam's worker says. */
async function requestOf(session: SessionId): Promise<number> {
  const task = await server.host.root(async (ctx) => {
    const { docs } = (await until((await ctx.get(AgentConversation, { session, conversation: "1" as never })).view ?? never(), (view) => view !== null, ctx)) as ConversationView;
    const live = docs["pi.live"] as { readonly run?: { readonly taskId: number }; readonly runFailure?: { readonly taskId: number } };
    return live.run?.taskId ?? live.runFailure?.taskId;
  }, context);
  assert.ok(task !== undefined);
  return task;
}
const never = () => { throw new Error("the server may not read the conversation"); };

/** A turn that changed the surface once, and whose model then failed. */
async function broken() {
  const talk = await longTalk(server, ann, model, FAILS, 1);
  await talk.say(ASKED, inserts("one"), { refuse: "No such model." });
  const task = await requestOf(talk.session);
  const choice = { provider: await providerOf(server, START.id), model: START.id as ModelId, thinking: "off" as const };
  const wentOn = () => server.host.root(async (ctx) => (await ctx.get(ExoConversation, { session: talk.session })).wentOn({ task, model: choice }, ctx), context).then(({ went }) => ({ went }));
  const { read } = await clientOf(server, ann, talk.session);
  return { talk, wentOn, lines: async () => (await read()).blocks.map(({ ref }) => ref) };
}
const answered = (talk: Talk) => limited("the end of the turn", async () => {
  const isLast = async () => JSON.stringify((await talk.history()).at(-1)).includes("Both are there.");
  while (!(await isLast())) await sleep(10);
}, undefined, 20_000);

for (const [what, between] of [
  ["goes on", () => Promise.resolve()],
  ["goes on after its worker was killed", (talk: Talk) => talk.kill()],
] as const)
  void it(`a turn whose model failed ${what}, once, on the other model, with what it did before standing once`, async () => {
    const { talk, wentOn, lines } = await broken();
    try {
      assert.deepEqual(await lines(), ["one"]);
      await between(talk);
      const from = model.requests.length;
      model.answers(inserts("two"), { say: "Both are there." });
      await talk.choose(START);
      assert.deepEqual((await Promise.all([wentOn(), wentOn()])).map(({ went }) => went).sort(), [false, true]);
      await answered(talk);
      assert.deepEqual(await wentOn(), { went: false });
      const requests = model.requests.slice(from);
      assert.deepEqual(requests.map((request) => request.model), [START.id, START.id]);
      // It has the question once, and what the first model's tool answered.
      const [first] = requests;
      assert.equal(first?.messages.filter((message) => wordsOf(message).includes(ASKED)).length, 1);
      assert.equal(first.messages.at(-1)?.role, "tool");
      assert.deepEqual((await lines()).sort(), ["one", "two"]);
    } finally {
      talk.release();
    }
  });

void it("a turn that goes on and fails again does not go on a second time", async () => {
  const { talk, wentOn } = await broken();
  try {
    await talk.choose(START);
    const from = model.requests.length;
    model.answers({ refuse: "Not this one either." });
    assert.deepEqual(await wentOn(), { went: true });
    await limited("the second failure", async () => { while (model.requests.length === from || (await wentOn()).went) await sleep(10); }, undefined, 20_000);
    await talk.kill();
    assert.deepEqual(await wentOn(), { went: false });
    assert.equal(model.requests.length, from + 1);
  } finally {
    talk.release();
  }
});

/** A turn that changed the surface once and whose model then says nothing, an answer of its later in hand. */
async function silent() {
  const talk = await longTalk(server, ann, model, FAILS, 1);
  const { promise, resolve } = Promise.withResolvers<Answer>();
  const from = model.requests.length;
  const says = talk.say(ASKED, inserts("one"), promise);
  await limited("the silent request", async () => { while (model.requests.length < from + 2) await sleep(5); }, undefined, 20_000);
  const task = await requestOf(talk.session);
  const choice = { provider: await providerOf(server, START.id), model: START.id as ModelId, thinking: "off" as const };
  const exo = <T>(ask: (held: Awaited<ReturnType<typeof hold>>, ctx: Root) => Promise<T>) => server.host.root(async (ctx) => ask(await hold(ctx), ctx), context);
  type Root = Parameters<Parameters<typeof server.host.root>[0]>[0];
  const hold = (ctx: Root) => ctx.get(ExoConversation, { session: talk.session });
  const own = { ...choice, provider: await providerOf(server, FAILS.id), model: FAILS.id as ModelId };
  const { read } = await clientOf(server, ann, talk.session);
  return {
    talk, says, answers: resolve,
    /** Has it go on with its own model. */
    triedAgain: () => exo((held, ctx) => held.wentOn({ task, model: own }, ctx)).then(({ went }) => ({ went })),
    end: () => exo((held, ctx) => held.endSilent({ task }, ctx)),
    wentOn: () => exo((held, ctx) => held.wentOn({ task, model: choice }, ctx)).then(({ went }) => ({ went })),
    lines: async () => (await read()).blocks.map(({ ref }) => ref),
  };
}

void it("a request whose model says nothing is ended alone, and the turn goes on from its last finished step on the other model, with what waited behind it", async () => {
  const { talk, says, end, wentOn, lines } = await silent();
  try {
    const [from, before] = [model.requests.length, model.givenUp()];
    const behind = talk.behind("And say hello.");
    await behind;
    model.answers(inserts("two"), { say: "Both are there." });
    assert.deepEqual((await Promise.all([end(), end()])).map(({ ended }) => ended).sort(), [false, true]);
    await limited("the request to be given up", async () => { while (model.givenUp() === before) await sleep(5); }, undefined, 5_000);
    await says;
    assert.equal(model.requests.length, from, "nothing goes on by itself");
    await talk.choose(START);
    assert.deepEqual((await Promise.all([wentOn(), wentOn()])).map(({ went }) => went).sort(), [false, true]);
    await answered(talk);
    const requests = model.requests.slice(from);
    assert.deepEqual(requests.map((request) => request.model), [START.id, START.id]);
    for (const words of [ASKED, "And say hello."]) assert.equal(requests[0]?.messages.filter((message) => wordsOf(message).includes(words)).length, 1, words);
    assert.deepEqual((await lines()).sort(), ["one", "two"]);
  } finally {
    talk.release();
  }
});

void it("a request that was ended goes on at once, with nothing in between: the turn is over by then", async () => {
  for (let n = 0; n < 5; n += 1) {
    const { talk, says, end, triedAgain } = await silent();
    try {
      model.answers({ say: "Both are there." });
      assert.deepEqual([await end(), await triedAgain()], [{ ended: true }, { went: true }]);
      await answered(talk);
      await says;
    } finally {
      talk.release();
    }
  }
});

void it("an answer that comes at the moment its request is ended is there whole or not at all", async (t) => {
  const seen = new Set<boolean>();
  // In the last round the end has won for sure: the answer comes once the call is back.
  for (const wait of [0, 1, 2, 8, null]) {
    const { talk, says, answers, end, lines } = await silent();
    try {
      const ending = end();
      await (wait === null ? ending : sleep(wait));
      answers(inserts("two"));
      const { ended } = await ending;
      await says;
      seen.add(ended);
      t.diagnostic(`answered ${wait === null ? "once it was back from" : `${String(wait)} ms after`} the call to end it: ${ended ? "ended" : "answered"}`);
      if (wait === null) assert.ok(ended);
      assert.deepEqual((await lines()).sort(), ended ? ["one"] : ["one", "two"]);
      assert.deepEqual(await end(), { ended: false });
    } finally {
      talk.release();
    }
  }
  assert.ok(seen.has(true));
});
