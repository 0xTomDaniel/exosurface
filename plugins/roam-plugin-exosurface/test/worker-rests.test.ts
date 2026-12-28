// A worker that dies at every start rests longer each time, up to 10 min, and one whose start throws is not started again: in
// both cases the page tells the act as failed within a minute, and Try again has it done once. A session that was stopped or
// archived is not started by us. On Pi Roam's offline test server with worker processes; only the model is scripted.
import assert from "node:assert/strict";
import { after, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { startSession } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { setArchived } from "./removal.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const TOOLS = "tools.exosurface__surfaces__tools__";
const CHANGE = `const { revision } = await ${TOOLS}read({}); await ${TOOLS}change({ revision, edits: [{ ref: "budget", old: "900", new: "900, 42 left" }] });`;
const model = await scriptedModel(({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" }));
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
/** Kills each worker of the session as it comes, until `count` died or `isOver`; gives how many did. */
async function killEach(session: SessionId, count: number, isOver = () => false): Promise<number> {
  const killed = new Set<number>();
  await eventually(`${String(count)} deaths`, async () => {
    const now = await worker(session);
    if (now !== undefined && "pid" in now && !killed.has(now.pid)) {
      process.kill(now.pid, "SIGKILL");
      killed.add(now.pid);
    }
    return isOver() || (killed.size === count && now?.status === "failed");
  });
  return killed.size;
}
/** The session's worker died four times: Pi Roam lets it rest for 8 s now, and then for 16. */
async function restsLong(session: SessionId): Promise<{ release: () => void }> {
  const held = server.host.hold(SessionControl, { session }, context);
  await killEach(session, 4);
  return held;
}
const ends = async (session: SessionId, causes: readonly string[]) => {
  const report = await (await follow(server, ann, session)).hears("the ends", (now) =>
    causes.every((cause) => now.causes.some((one) => one.cause === cause && one.ended !== undefined)));
  return report.causes.map((one) => [one.cause, inWord(one)]);
};
/** Trying again has the act done, and nothing of what was told as failed is done beside it. */
async function isDoneOnce(session: SessionId): Promise<void> {
  await press(session, "again");
  assert.deepEqual((await ends(session, ["again"])).filter(([cause]) => cause === "again"), [["again", "done"]]);
  await eventually("the worker let go", async () => (await worker(session)) === undefined);
  const { blocks, revision } = await (await clientOf(server, ann, session)).read();
  assert.equal(blocks.find(({ ref }) => ref === "budget")?.words[""], "Budget: 900, 42 left");
  assert.equal(revision, 2, "changed once");
}

void describe("a worker that rests long", { concurrency: true }, () => {
  const session = drawn();
  void it("is started again after 5 s, a few times for each act that waits: each is told as failed, and is not done when the worker is back", async () => {
    const id = await session;
    const held = await restsLong(id);
    await press(id, "one");
    await press(id, "two");
    held.release();
    let isTold = false;
    const told = ends(id, ["one"]).then(() => ends(id, ["one", "two"])).finally(() => { isTold = true; });
    const [starts, how] = await Promise.all([killEach(id, Infinity, () => isTold), told]);
    assert.deepEqual(how, [["one", "failed: notStarted"], ["two", "failed: notStarted"]]);
    assert.ok(starts <= 8, `at most four starts for an act: ${String(starts)}`);
    // Its rest goes on, and the next act waits for it.
    await isDoneOnce(id);
  });

  for (const how of ["stopped", "archived"] as const) {
    void it(`is not started by us when its session was ${how} in that rest`, async () => {
      const id = await drawn();
      const held = await restsLong(id);
      const died = performance.now();
      const { pi } = await thingsStore(server.host, context);
      const runner = await runtime.runner(context);
      await press(id, "one");
      await (how === "stopped" ? runner?.stop(id) : setArchived(server, id, pi));
      while (performance.now() - died < 7_500) {
        assert.equal((await worker(id))?.status, "failed", "it rests on");
        await sleep(20);
      }
      held.release();
      if (how === "archived") return;
      runner?.retry(id);
      assert.deepEqual(await ends(id, ["one"]), [["one", "done"]]);
    });
  }
});

void it("tells an act as failed when the start of its worker throws, and does not do it when a worker starts again", async () => {
  const session = await drawn();
  const path = process.execPath;
  process.execPath = "";
  try {
    await press(session, "one");
    assert.deepEqual(await ends(session, ["one"]), [["one", "failed: notStarted"]]);
  } finally {
    process.execPath = path;
  }
  await isDoneOnce(session);
});
