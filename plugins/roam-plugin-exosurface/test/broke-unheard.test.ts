// roam-page-turns#acceptance-restart: Pi Roam's server goes away while Exo's request to its model is under way. The act still
// gets its one end once the server is back, with nobody acting, whether the turn broke unheard or goes on. And an act that
// comes just as a broken turn is told is begun once, by Pi Roam (#747). On Pi Roam's
// offline test server with the plugin's own code and worker; only the model is scripted.
import assert from "node:assert/strict";
import { type EventEmitter, once } from "node:events";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, isChordError } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { follow, words } from "../demo/report-follower.ts";
import { type Answer, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { BEGAN, type BeganArrival, OVER, type OverArrival } from "./ending-server.ts";
import { ownPlacesOf, storedAct } from "./stored.ts";
import { clientOf, personAt, startServer } from "./support.ts";

let model: ScriptedModel;
let server: TestServer;
let answers: () => Answer;
before(async () => {
  model = await scriptedModel(() => answers());
  server = await startServer({ facets: { "server.ts": "./test/ending-server.ts" } });
});
after(async () => { try { await server.close(context); } finally { await model.close(); } });

const isOver = ({ causes }: ExoOnSurface) => causes.some(({ cause, ended }) => cause === "one" && ended !== undefined);
/** Past its limit it looks no more, which would keep this process up for ever. */
const until = async (what: string, so: () => boolean | Promise<boolean>) => {
  let isLate = false;
  try {
    await limited(what, async () => { while (!isLate && !(await so())) await sleep(20); }, undefined, 30_000);
  } finally {
    isLate = true;
  }
};

/** Exo at work on a request of a new person's: its model has been asked and does not answer until `free`. */
async function asked(name: string) {
  const free = model.hold();
  const from = model.requests.length;
  const who = await personAt(server, name);
  const session = await startSession(server, who, model);
  await clientOf(server, who, session);
  const { request } = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
  assert.deepEqual(await request({ cause: "one", page: "a page", text: "Do one.", ref: null }, context), { ok: true });
  await (await follow(server, who, session)).hears("that Exo began", ({ working }) => working);
  await until("the request to the model", () => model.requests.length > from);
  return { who, session, free, requests: () => model.requests.length - from };
}
/** Restarts the server; `cutOff` once its workers' links are closed, over which nothing is told any more. */
async function restarted(cutOff: () => void): Promise<void> {
  const { host } = server;
  const back = server.restart(context);
  try {
    await until("the server to go", () => host.root(() => Promise.resolve(false), context).catch((error: unknown) => {
      if (isChordError(error, "released")) return true;
      throw error;
    }));
  } finally {
    cutOff();
    server = await back;
  }
}

void it("a turn that broke as the server closed is told as failed once it is back, with nobody acting", async () => {
  answers = () => ({ refuse: "No." });
  const { who, session, free, requests } = await asked("Ann");
  const said: EventEmitter = process;
  const arrives = once(said, OVER) as Promise<[OverArrival]>;
  free();
  const [{ notKept }] = await limited("the server to hear that the turn broke", () => arrives, undefined, 30_000);
  await restarted(notKept);
  const last = await (await follow(server, who, session)).hears("the end", isOver);
  assert.deepEqual([last.working, words(last), requests()], [false, ["failed: broke"], 1]);
});

void it("a turn that goes on once the server is back is answered once, its change made once", async () => {
  answers = () => (model.requests.at(-1)?.messages.at(-1)?.role === "tool" ? { say: "" }
    : { run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "done", type: "text", value: { as: "plain" }, words: { "": "Done" } }] });` });
  const { who, session, free } = await asked("Bob");
  await restarted(free);
  const page = await follow(server, who, session);
  const last = await page.hears("the end", isOver);
  assert.deepEqual([last.working, words(last)], [false, ["done"]]);
  const { revision, blocks } = await (await clientOf(server, who, session)).read();
  assert.deepEqual([revision, blocks.map(({ ref }) => ref)], [1, ["done"]]);
});

void it("rule: an act that comes while the server hears that the turn before it broke is one message and one turn", async () => {
  answers = () => (model.requests.at(-1)?.messages.some((message) => wordsOf(message).includes("Do two.")) ? { say: "" } : { refuse: "No." });
  const { who, session, free, requests } = await asked("Cleo");
  const said: EventEmitter = process;
  const ends: OverArrival[] = [];
  const begins: BeganArrival[] = [];
  const [hearsEnd, hearsBegin] = [(end: OverArrival) => { ends.push(end); }, (begin: BeganArrival) => { begins.push(begin); }];
  said.on(OVER, hearsEnd).on(BEGAN, hearsBegin);
  try {
    free();
    // The worker tells the end by itself, and once more as the server asks it how the turn ended.
    await until("both words of the end", () => ends.length > 1);
    ends[0]?.goOn();
    await (await follow(server, who, session)).hears("the end", isOver);
    const { request } = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    assert.deepEqual(await request({ cause: "two", page: "a page", text: "Do two.", ref: null }, context), { ok: true });
    // Pi Roam has begun it, and the server does not know yet: just then it hears how the turn before ended.
    await until("the second act's turn", () => begins.length > 0 && storedAct(server.dataDir, session, "two")?.["acceptedAt"] !== undefined);
    ends[1]?.goOn();
    await until("the server to be done with the session", () => !ownPlacesOf(server.dataDir, session).includes("watching"));
  } finally {
    said.off(OVER, hearsEnd).off(BEGAN, hearsBegin);
    for (const one of [...ends, ...begins]) one.goOn();
  }
  const last = await (await follow(server, who, session)).hears("the end", ({ causes }) => causes.some(({ cause, ended }) => cause === "two" && ended !== undefined));
  assert.deepEqual([last.working, requests()], [false, 2]);
  const given = (model.requests.at(-1)?.messages ?? []).filter(({ role }) => role === "user").map(wordsOf);
  assert.deepEqual(given.filter((words) => words.includes("The turn before this one broke")), []);
});
