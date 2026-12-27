// roam-page-turns#acceptance-ask, up to the call: a person's request, about the whole surface or a block, starts one turn of
// Exo's, whose answer is on the live surface. On Pi Roam's offline test server with the plugin's own server.ts; only the model
// is scripted. No browser: the screen that sends it is the editor's.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceActs } from "../contract.ts";
import { storedRows } from "./stored.ts";
import { clientOf, opened, personAt, startServer } from "./support.ts";

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
let session: SessionId;

/** What Exo reads beside the words of an act, from the turn it received. */
const actIn = (words: string) => JSON.parse(/<surface-act>(.*?)<\/surface-act>/s.exec(words)?.[1] ?? "null") as unknown;
const tools = "tools.exosurface__surfaces__tools__";
beforeEach(async () => {
  let made = 0;
  // Exo answers every act with a new block of its own.
  model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    if (last?.role !== "user" || actIn(wordsOf(last)) === null) return { say: "" };
    made += 1;
    const block = { ref: `answer${String(made)}`, type: "text", value: { as: "plain" }, words: { "": `Answer ${String(made)}` } };
    return { run: `const { revision } = await ${tools}read({}); return await ${tools}insert({ revision, blocks: [${JSON.stringify(block)}] });` };
  });
  server = await startServer();
  ann = await personAt(server, "Ann");
  session = await startSession(server, ann, model);
});
afterEach(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

const actsOf = async (who: PagePerson) => (await server.client(who, context)).get(SurfaceActs, { session }, context);

/** Waits until the surface shows the answers named, and gives what Exo was asked by then. */
async function answered(client: Awaited<ReturnType<typeof clientOf>>, ...refs: string[]): Promise<readonly string[]> {
  const end = Date.now() + 30_000;
  for (;;) {
    const there = (await client.read()).blocks.map(({ ref }) => ref);
    if (refs.every((ref) => there.includes(ref))) {
      assert.deepEqual(there, refs);
      return turnsOf(model);
    }
    if (Date.now() > end) throw new Error(`Not within 30 s: ${refs.join(", ")}; there is ${there.join(", ")}, Exo received ${JSON.stringify(turnsOf(model))}`);
    await sleep(20);
  }
}

void it("starts one turn for a request with no block, however often it is delivered, and Exo's block is on the live surface", async () => {
  const page = await clientOf(server, ann, session);
  const { request } = await actsOf(ann);
  const ask = { cause: "one", page: "a page", text: "Plan <a trip> to Rome", ref: null };
  assert.deepEqual(await request(ask, context), { ok: true });
  assert.deepEqual(await request(ask, context), { ok: true }, "its receipt was lost");
  await answered(page, "answer1");
  assert.deepEqual(await request(ask, context), { ok: true }, "delivered again after the answer");

  // An act of its own behind them: a second turn for the first would have come before it.
  assert.deepEqual(await request({ cause: "two", page: "a page", text: "Say more", ref: "answer1" }, context), { ok: true });
  const [first = "", second = "", ...more] = await answered(page, "answer1", "answer2");
  assert.deepEqual(more, []);
  assert.ok(first.includes(`<sender kind="person" person="${ann.person}"`), first);
  assert.ok(first.includes("Plan <a trip> to Rome"), first);
  assert.deepEqual([first, second].map(actIn), [{ kind: "request", ref: null }, { kind: "request", ref: "answer1" }]);
  assert.deepEqual(server.errors, []);
});

void it("saves nothing and starts no turn for a request it refuses, and says why", async () => {
  const viewer = await person(server, { name: "Vic", in: [(await thingsStore(server.host, context)).pi], role: "viewer" }, context);
  await opened(await server.client(viewer, context), session, "a page");
  await clientOf(server, ann, session, context, "older");
  const page = await clientOf(server, ann, session);
  const [hers, his] = [await actsOf(ann), await actsOf(viewer)];
  const saved = () => [...storedRows(server.dataDir, session).keys()];
  const before = saved();

  const ask = { page: "a page", text: "Plan a trip", ref: null };
  const refused = [
    [await hers.request({ ...ask, cause: "blank", text: " \n " }, context), /empty/],
    [await hers.request({ ...ask, cause: "gone", ref: "never" }, context), /no longer on the surface/],
    [await his.request({ ...ask, cause: "reader" }, context), /right/],
  ] as const;
  for (const [answer, why] of refused) {
    assert.ok(!answer.ok);
    assert.equal(answer.again, false);
    assert.match(answer.say, why);
  }
  await assert.rejects(hers.request({ ...ask, cause: "older", page: "older" }, context), (error) => error instanceof PluginError && error.code === "elsewhere");
  assert.deepEqual(saved(), before);

  assert.deepEqual(await hers.request({ ...ask, cause: "good", text: "The good one" }, context), { ok: true });
  const turns = await answered(page, "answer1");
  assert.equal(turns.length, 1);
  assert.match(turns[0] ?? "", /The good one/);
});
