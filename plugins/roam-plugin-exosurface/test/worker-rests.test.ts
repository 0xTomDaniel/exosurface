// A held worker that is gone for longer than 90 s is given up, whatever keeps it away: a long rest, a start that throws, or a
// stop. The page tells the act as failed, and Try again has it done, once. The test puts the clock on, `performance.now`, so
// nothing waits for those 90 s. On Pi Roam's offline test server with worker processes; only the model is scripted.
import assert from "node:assert/strict";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Script, scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const TOOLS = "tools.exosurface__surfaces__tools__";
const CHANGE = `const { revision } = await ${TOOLS}read({}); await ${TOOLS}change({ revision, edits: [{ ref: "budget", old: "900", new: "900, 42 left" }] });`;
const changes: Script = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
let exo = changes;
const model = await scriptedModel((request) => exo(request));
const server = await startServer();
const ann = await personAt(server, "Ann");
const runtime = (await server.host.registry(ServerRuntime, context)).value;
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

async function drawn(): Promise<SessionId> {
  const session = await startSession(server, ann, model);
  const button = { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } } as const;
  const made = await (await clientOf(server, exoOf(session), session)).act(insert("budget", plain, { "": "Budget: 900" }), insert("go", button, { "": "Book it" }));
  assert.ok(made.ok, JSON.stringify(made));
  await clientOf(server, ann, session); // Opens "a page".
  return session;
}
const worker = async (session: SessionId) => (await server.workers(context))[session];
const press = async (session: SessionId, cause: string) => {
  const acts = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  assert.deepEqual(await acts.press({ cause, page: "a page", ref: "go" }, context), { ok: true });
};
async function eventually(what: string, done: () => Promise<boolean>): Promise<void> {
  const end = Date.now() + 40_000;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`Not within 40 s: ${what}`);
    await sleep(5);
  }
}
/** Kills the worker that runs. Pi Roam lets it rest for 1 s, and for twice as long after each more. */
async function kill(session: SessionId): Promise<void> {
  await eventually("a worker that runs", async () => (await worker(session))?.status === "running");
  const now = await worker(session);
  assert.ok(now !== undefined && "pid" in now);
  process.kill(now.pid, "SIGKILL");
  await eventually("its end", async () => (await worker(session))?.status === "failed");
}
const report = async (session: SessionId, cause: string) => {
  const { causes } = await (await follow(server, ann, session)).hears(`the end of ${cause}`, (all) => all.causes.some((one) => one.cause === cause && one.ended !== undefined));
  return causes.map((one) => [one.cause, inWord(one)]);
};
/** How far the one clock of this file is put on. It is never put back, as a clock never goes back. */
let on = 0;
const now = performance.now.bind(performance);
Object.defineProperty(performance, "now", { configurable: true, value: () => now() + on });
/** What the page hears of "one" once the worker was gone for 90 s: the clock is put on until it does. */
async function toldLater(session: SessionId): ReturnType<typeof report> {
  const clock = setInterval(() => { on += 91_000; }, 50);
  try {
    return await report(session, "one");
  } finally {
    clearInterval(clock);
  }
}
/** The worker may come back. Nothing is done for "one", which was told as failed, and trying again is done once. */
async function isDoneOnce(session: SessionId): Promise<void> {
  await press(session, "again");
  assert.deepEqual(await report(session, "again"), [["again", "done"]]);
  const { blocks, revision } = await (await clientOf(server, ann, session)).read();
  assert.equal(blocks.find(({ ref }) => ref === "budget")?.words[""], "Budget: 900, 42 left");
  assert.equal(revision, 2, "changed once");
}

void it("tells an act as failed when its worker rests long", async () => {
  const session = await drawn();
  const held = server.host.hold(SessionControl, { session }, context);
  await kill(session);
  await kill(session);
  await press(session, "one");
  held.release();
  assert.deepEqual(await toldLater(session), [["one", "failed: notStarted"]]);
  await isDoneOnce(session);
});

void it("tells an act as failed when the start of its worker throws", async () => {
  const session = await drawn();
  await eventually("no worker", async () => (await worker(session)) === undefined);
  const path = process.execPath;
  process.execPath = "";
  try {
    await press(session, "one");
    assert.deepEqual(await toldLater(session), [["one", "failed: notStarted"]]);
  } finally {
    process.execPath = path;
  }
  await isDoneOnce(session);
});

void it("tells an act as failed when its worker was stopped in its turn, and starts none", async () => {
  const session = await drawn();
  const from = model.requests.length;
  exo = () => new Promise<never>(() => undefined);
  await press(session, "one");
  await eventually("Exo at work", () => Promise.resolve(model.requests.length > from));
  exo = changes;
  await (await runtime.runner(context))?.stop(session);
  assert.deepEqual(await toldLater(session), [["one", "failed: broke"]]);
  assert.equal(await worker(session), undefined);
  await isDoneOnce(session);
});
