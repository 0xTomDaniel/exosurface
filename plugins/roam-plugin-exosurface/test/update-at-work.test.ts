// shared-page#acceptance-safe-update: Pi Roam stopped for an update while Exo is at work on a surface, then started with a build
// whose tasks keep another form (next-worker.ts), on the same data. On Pi Roam's offline test server with the plugin's own code
// and worker processes; only the model is scripted, and three of the tasks are held where they are (`heldBuild`). The same with one and the same build: worker-killed.test.ts and turn-end-held.test.ts.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { startSession, TOOLS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { insert, plain } from "./every-kind.ts";
import { updatable } from "./next-build.ts";
import { unlikeKept } from "./saved-tasks.ts";
import { storedTasks } from "./stored.ts";
import { clientOf, personAt } from "./support.ts";

/** What Exo is at in each session as Pi Roam stops, by the task of ending.ts that is under way then, and what becomes of its act. */
const ENDS = {
  /** In the middle of the turn, the surface changed. */
  seal: { state: "done", handedBack: [] },
  /** At its end, its words not told yet: Exo is sent back with them in the next build, and says them outside again. */
  ending: { state: "failed: undelivered", handedBack: ["Said outside: ending"] },
  /** At its end, without any words. */
  over: { state: "nothingToAdd", handedBack: [] },
  /** After it, the server not told yet. */
  tell: { state: "nothingToAdd", handedBack: [] },
} as const;
type At = keyof typeof ENDS;
const ALL = Object.keys(ENDS) as At[];
const DRAWS = `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "answer", type: "text", value: { as: "plain" }, words: { "": "Exo's answer" } }] });`;

void it("acceptance-safe-update: each act Exo was at as an update stopped it ends once in the next build, from each of the tasks that keep it", async () => {
  const [goesOn, goOn] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  const asks: At[] = [];
  const { server, update } = await updatable("held");
  let now = server;
  let model: ScriptedModel | undefined;
  try {
    model = await scriptedModel(async ({ messages }) => {
      const isAsked = (one: (typeof messages)[number]) => ALL.find((at) => wordsOf(one).includes(`Do ${at}.`));
      const at = messages.map(isAsked).findLast((one) => one !== undefined);
      const last = messages.at(-1);
      if (at === undefined || last === undefined) return { refuse: "Not of this test." };
      if (isAsked(last) !== undefined) asks.push(at);
      if (at !== "seal") return { say: at === "ending" ? "Said outside: ending" : "" };
      if (last.role === "user") return { run: DRAWS };
      goesOn.resolve(undefined);
      await goOn.promise;
      return { say: "" };
    });
    const exo = model;
    const ann = await personAt(server, "Ann");
    const sessions = new Map<At, SessionId>();
    const tasksAt = (at: At) => storedTasks(server.dataDir, sessions.get(at) ?? "none");
    const until = async (what: string, so: () => boolean) => {
      for (const end = Date.now() + 20_000; !so();) {
        assert.ok(Date.now() < end, `not within 20 s: ${what}: ${JSON.stringify([...sessions.keys()].map((at) => [at, tasksAt(at)]))}`);
        await sleep(5);
      }
    };
    const underWay = (at: At) => tasksAt(at).filter(({ end }) => end === null).map(({ name }) => name);
    await Promise.all(ALL.map(async (at) => {
      const session = await startSession(server, ann, exo);
      const page = await clientOf(server, ann, session);
      assert.ok((await page.act(insert("line", plain, { "": `Ann's words, ${at}` }))).ok);
      const { request } = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
      assert.deepEqual(await request({ cause: at, page: "a page", text: `Do ${at}.`, ref: null }, context), { ok: true });
      sessions.set(at, session);
    }));
    await until("each task under way", () => ALL.every((at) => underWay(at).includes(at)));
    await limited("the model to have Exo's next request", () => goesOn.promise, undefined, 20_000); // Its request is with the model: a stop just before breaks the turn, also with one and the same build.
    const stopped = new Map<At, ReturnType<typeof tasksAt>[number] | undefined>();
    now = await update(() => { for (const at of ALL) stopped.set(at, tasksAt(at).find(({ name, version, end }) => name === at && version === 1 && end === null)); });
    goOn.resolve(undefined);
    const ended = await Promise.all(ALL.map(async (at) => {
      const session = sessions.get(at) ?? ("none" as SessionId);
      const report = await follow(now, ann, session);
      const { causes, undelivered } = await report.hears(`the end of ${at}`, ({ working, causes }) => !working && causes.every((one) => one.ended !== undefined));
      await until(`${at} to be over`, () => underWay(at).length === 0);
      const { blocks } = await (await clientOf(now, ann, session, context, "a later page")).read();
      return [at, causes.map(inWord), undelivered.map(({ text }) => text), blocks.map(({ words }) => words[""])];
    }));
    assert.deepEqual(ended, ALL.map((at) => [at, [ENDS[at].state], ENDS[at].handedBack, [`Ann's words, ${at}`, ...(at === "seal" ? ["Exo's answer"] : [])]]));
    assert.deepEqual(asks.toSorted(), ALL.toSorted(), "Exo was asked each once");
    for (const at of ALL) {
      const task = stopped.get(at);
      assert.ok(task, `${at} was under way as Pi Roam stopped`);
      assert.equal(unlikeKept(at, task.input), undefined, `${at} kept what KEPT says`);
      assert.deepEqual(tasksAt(at).find(({ id }) => id === task.id), { ...task, version: 2, input: { kept: task.input }, end: "completed" }, `${at}, the very one, went on from its input in the next form`);
    }
    assert.deepEqual(now.errors, []);
  } finally {
    goOn.resolve(undefined);
    try { await now.close(context); } finally { await model?.close(); }
  }
});
