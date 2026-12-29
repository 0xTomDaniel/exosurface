// roam-page-turns#acceptance-ask, up to the call: a person's request, about the whole surface or a block, starts one turn of
// Exo's, whose answer is on the live surface. On Pi Roam's offline test server with the plugin's own server.ts; only the model
// is scripted. No browser: the screen that sends it is the editor's.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, PluginError, type SessionId } from "@earendil-works/pi-roam/v1";
import { type PagePerson, person, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { dataIn, startSession, turnsOf } from "../demo/estimate.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceActs } from "../contract.ts";
import { insert, plain } from "./every-kind.ts";
import { storedRows } from "./stored.ts";
import { clientOf, opened, personAt, startServer } from "./support.ts";

let model: ScriptedModel;
let server: TestServer;
let ann: PagePerson;
let session: SessionId;

const actIn = (words: string) => dataIn(words, "surface-act");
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

void it("roam-page-turns#acceptance-ask: starts one turn for a request with no block, however often it is delivered, and Exo's block is on the live surface", async () => {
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
  assert.deepEqual([first, second].map(actIn), [{ act: "one", kind: "request", ref: null }, { act: "two", kind: "request", ref: "answer1" }]);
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

void it("shared-page#acceptance-ask-on-page: a request about the whole surface stands there as a line, once, and its one turn names that line and what was finished before", async () => {
  const page = await clientOf(server, ann, session);
  assert.ok((await page.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  const { request, look } = await actsOf(ann);
  const ask = { cause: "one", page: "a page", text: "Plan <a trip> to Rome", ref: null, line: { ref: "asked", parent: null, before: "tea" }, finished: ["lunch"], at: 1 };
  assert.deepEqual(await request(ask, context), { ok: true });
  assert.deepEqual(await request(ask, context), { ok: true }, "its receipt was lost");
  await answered(page, "lunch", "asked", "tea", "answer1");
  assert.deepEqual(await request(ask, context), { ok: true }, "delivered again after the answer");
  assert.deepEqual((await page.read()).blocks.map(({ ref, type, value, words }) => [ref, type, value, words[""]])[1], ["asked", "text", { as: "plain" }, "Plan <a trip> to Rome"]);

  // The line is no news to Exo, nor is what went along.
  assert.deepEqual(await look({ cause: "look", page: "a page", finished: ["asked", "lunch"], at: 2 }, context), { ok: true });
  assert.deepEqual(await request({ cause: "two", page: "a page", text: "Say more", ref: "asked" }, context), { ok: true });
  const [first = "", second = "", ...more] = await answered(page, "lunch", "asked", "tea", "answer1", "answer2");
  assert.deepEqual(more, []);
  assert.deepEqual([first, second].map(actIn), [{ act: "one", kind: "request", ref: null }, { act: "two", kind: "request", ref: "asked" }]);
  assert.deepEqual(dataIn(first, "surface-line"), { ref: "asked" });
  assert.ok(first.includes("Plan <a trip> to Rome"), first);
  const { version = "", changes } = dataIn(first, "surface-changes") as { version?: string; changes: { ref: string }[] };
  assert.deepEqual(changes.map(({ ref }) => ref), ["lunch"]);
  assert.match(JSON.stringify(await page.version(version)), /Lunch at one/, "it names the version they were recorded in");
  assert.equal(dataIn(second, "surface-changes"), null);
  const kept = [...storedRows(server.dataDir, session).keys()].filter((key) => key.startsWith("versions ")).map((key) => page.version(key.slice("versions ".length)));
  const asked = (await Promise.all(kept)).filter((one) => JSON.stringify(one).includes("Plan <a trip> to Rome"));
  assert.ok(asked.some((one) => one?.author.kind === "person"), "the line she asked is in a version of hers");
});

void it("rule: a request whose line cannot stand saves neither the line nor the act, and says why; sent again to a place that is there it stands once", async () => {
  const page = await clientOf(server, ann, session);
  assert.ok((await page.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  assert.ok((await page.act({ do: "remove", ref: "tea" })).ok);
  const { request } = await actsOf(ann);
  const saved = () => [...storedRows(server.dataDir, session).keys()];
  const before = saved();
  const ask = { page: "a page", text: "Plan a trip", ref: null };
  const refused = [
    [await request({ ...ask, cause: "gone", line: { ref: "asked", parent: null, before: "tea" } }, context), /place .* no longer/],
    [await request({ ...ask, cause: "under", line: { ref: "asked", parent: "tea", before: null } }, context), /place .* no longer/],
    [await request({ ...ask, cause: "blank", text: " \n ", line: { ref: "asked", parent: null, before: null } }, context), /empty/],
  ] as const;
  for (const [answer, why] of refused) {
    assert.ok(!answer.ok);
    assert.equal(answer.again, false);
    assert.match(answer.say, why);
  }
  assert.deepEqual(saved(), before);
  assert.deepEqual(await request({ ...ask, cause: "gone", line: { ref: "asked", parent: null, before: null } }, context), { ok: true });
  assert.equal((await answered(page, "lunch", "asked", "answer1")).length, 1);
});

void it("shared-page#acceptance-ask-on-block: a request about selected blocks stands nowhere on the surface; Exo gets which they are and the sections of all of them, and one without them is as before", async () => {
  const page = await clientOf(server, ann, session);
  const heading = (ref: string, words: string) => insert(ref, { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": words });
  assert.ok((await page.act(
    heading("sat", "Saturday"), insert("museum", plain, { "": "Museum at nine" }), heading("sun", "Sunday"), insert("castle", plain, { "": "Castle" }), heading("mon", "Monday"), insert("home", plain, { "": "Home" }),
  )).ok);
  const there = ["sat", "museum", "sun", "castle", "mon", "home"];
  const { request } = await actsOf(ann);
  const ask = { cause: "one", page: "a page", text: "Shorten these", ref: null, about: ["museum", "sun", "castle"] };
  assert.deepEqual(await request(ask, context), { ok: true });
  assert.deepEqual(await request(ask, context), { ok: true }, "its receipt was lost");
  await answered(page, ...there, "answer1");
  assert.deepEqual(await request({ cause: "two", page: "a page", text: "Say more", ref: null }, context), { ok: true });
  const [first = "", second = "", ...more] = await answered(page, ...there, "answer1", "answer2");
  assert.deepEqual(more, []);
  assert.deepEqual([first, second].map(actIn), [{ act: "one", kind: "request", ref: null, about: ["museum", "sun", "castle"] }, { act: "two", kind: "request", ref: null }]);
  assert.equal(dataIn(first, "surface-line"), null);
  // What goes to the model for an act, wherever in the request it stands: its view of the surface may be kept nowhere else.
  const sections = (act: string) => {
    const asked = model.requests.find(({ messages }) => messages.some((one) => (actIn(wordsOf(one)) as { act?: string } | null)?.act === act));
    const start = asked?.messages.map((one) => dataIn(wordsOf(one), "surface-start") as { sections: { ref: string | null }[] } | null).findLast((one) => one !== null);
    return start?.sections.map(({ ref }) => ref);
  };
  assert.deepEqual([sections("one"), sections("two")], [["sat", "sun"], []]);
});

void it("rule: a request about blocks of which one is gone, or that names another place too, keeps nothing and starts no turn", async () => {
  const page = await clientOf(server, ann, session);
  assert.ok((await page.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
  assert.ok((await page.act({ do: "remove", ref: "tea" })).ok);
  const { request } = await actsOf(ann);
  const saved = () => [...storedRows(server.dataDir, session).keys()];
  const before = saved();
  const ask = { page: "a page", text: "Shorten these", ref: null, about: ["lunch", "tea"] };
  const gone = await request({ ...ask, cause: "gone" }, context);
  assert.ok(!gone.ok);
  assert.equal(gone.again, false);
  assert.match(gone.say, /no longer on the surface/);
  await assert.rejects(request({ ...ask, cause: "ref", about: ["lunch"], ref: "lunch" }, context), /about/);
  await assert.rejects(request({ ...ask, cause: "line", about: ["lunch"], line: { ref: "asked", parent: null, before: null } }, context), /about/);
  assert.deepEqual(saved(), before);
  assert.deepEqual(await request({ ...ask, cause: "good", about: ["lunch"] }, context), { ok: true });
  assert.equal((await answered(page, "lunch", "answer1")).length, 1);
});
