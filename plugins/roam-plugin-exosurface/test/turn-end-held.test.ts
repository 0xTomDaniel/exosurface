// roam-page-turns#acceptance-working: the turns behind one another go on while the server cannot keep how one ended, and each
// act still gets its own end once it can. On Pi Roam's offline test server with the plugin's own code and worker; only the
// model is scripted, and Pi Roam's word on who Exo is can be held back (silent-server.ts).
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { actIn, startSession, turnsOf } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { limited } from "../demo/limits.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { killWorker } from "./kill-worker.ts";
import { SILENT } from "./silent-server.ts";
import { storedAct } from "./stored.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const until = async (what: string, so: () => boolean, ms: number) =>
  limited(what, async () => { while (!so()) await new Promise((done) => setTimeout(done, 20)); }, undefined, ms);
const statesOf = ({ causes }: ExoOnSurface) => causes.map((one) => [one.cause, inWord(one)]);

/** The model refuses the turn. */
const BREAKS = "breaks";
/** Longer than a worker with nothing to do stays. */
const idle = () => new Promise((done) => setTimeout(done, 3_000));

/** A session in which Exo ends each turn with `answer`, at work on Ann's request "one", with her "two" behind it. */
async function atWork(answer: (asked: string) => string) {
  const model = await scriptedModel(({ messages }) => {
    const last = messages.at(-1);
    const said = answer(typeof last?.content === "string" ? last.content : JSON.stringify(last?.content));
    return said === BREAKS ? { refuse: "No." } : { say: said };
  });
  const server = await startServer({ facets: { "server.ts": "./test/silent-server.ts" } });
  const ann = await personAt(server, "Ann");
  const session = await startSession(server, ann, model);
  await clientOf(server, ann, session);
  const { request } = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  const page = await follow(server, ann, session);
  const free = model.hold();
  const asks = async (cause: string) => {
    assert.deepEqual(await request({ cause, page: "a page", text: `Do ${cause}.`, ref: null }, context), { ok: true });
    await until(`Pi Roam to accept ${cause}`, () => typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] === "number", 20_000);
  };
  await asks("one");
  await page.hears("that Exo began", ({ working }) => working);
  await until("its request", () => model.requests.length === 1, 10_000); // The begin is told before it goes out: a later hold would keep its answer back.
  await asks("two");
  return { server, ann, session, page, model, free, asks, asked: () => turnsOf(model).map((words) => /Do (\w+)\./.exec(actIn(words))?.[1]) };
}

void it("starts the next turn while the end of one cannot be kept, and tells it later: for its own act, once, before the next one's", async () => {
  const { server, session, page, model, free, asks, asked } = await atWork(() => "");
  try {
    process.env[SILENT] = "yes";
    const second = model.hold();
    let after = second;
    try {
      free();
      await until("the second turn to begin", () => model.requests.length === 2, 10_000);
      await asks("three"); // The third turn, behind two ends.
      const third = model.hold();
      second();
      await until("the third turn to begin", () => model.requests.length === 3, 10_000);
      assert.deepEqual(asked(), ["one", "two", "three"]);
      after = third;
      assert.deepEqual(statesOf(page.heard.at(-1) ?? { causes: [] } as never), [["one", "taken"], ["two", "saved"], ["three", "saved"]], "nothing is said that is not known");
    } finally {
      process.env[SILENT] = "";
    }
    await page.hears("the second end", ({ causes }) => causes.some(({ cause, ended }) => cause === "two" && ended !== undefined));
    assert.deepEqual(statesOf(page.heard.at(-1) ?? { causes: [] } as never).at(-1)?.[0], "three", "Exo is still at it");
    assert.ok(page.heard.every(({ causes }) => causes.every(({ cause, ended }) => cause !== "three" || ended === undefined)));
    after();
    const last = await page.hears("the last end", ({ causes }) => causes.some(({ cause, ended }) => cause === "three" && ended !== undefined));
    for (const { causes } of page.heard) {
      const ended = causes.filter((one) => one.ended !== undefined).map(({ cause }) => cause);
      const waits = causes.filter((one) => one.ended === undefined).map(({ cause }) => cause);
      assert.ok(!waits.includes("one") || ended.length === 0, "nothing ends before the first");
      assert.ok(!waits.includes("two") || !ended.includes("three"));
    }
    assert.ok(page.heard.flatMap(statesOf).every(([, state]) => ["saved", "taken", "nothingToAdd"].includes(state ?? "")), "no end is taken for another");
    assert.deepEqual(asked(), ["one", "two", "three"], "each once, in order");

    const exo = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
    assert.deepEqual(await exo.over({ round: 1, causes: ["one", "two", "three"], how: "broke" }, context), { kept: true });
    assert.deepEqual(await (await follow(server, await personAt(server, "Bob"), session)).hears("the report", () => true), last, "told again it changes nothing");
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

void it("starts the next turn while words outside the surface cannot be kept: they get no correction, and are kept for their act later", async () => {
  const { server, page, model, free, asks, asked } = await atWork((words) => (words.includes("Do one.") ? "Outside." : ""));
  try {
    process.env[SILENT] = "yes";
    try {
      free();
      await until("the second turn to begin", () => asked().length >= 2, 15_000);
      await asks("three");
      await until("the third turn to begin", () => asked().length >= 3, 15_000);
      await idle(); // The worker has nothing to do but tell, and nobody asks Exo for anything more.
    } finally {
      process.env[SILENT] = "";
    }
    const last = await page.hears("the last end", ({ causes }) => causes.some(({ cause, ended }) => cause === "three" && ended !== undefined));
    assert.deepEqual(statesOf(last), [["one", "failed: undelivered"], ["three", "nothingToAdd"]]);
    assert.deepEqual(last.undelivered, [{ cause: "one", text: "Outside." }]);
    assert.deepEqual(asked(), ["one", "two", "three"], "each once, in order, and no correction");
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

void it("does not take the turn before for broken when one breaks while the end before it is still owed", async () => {
  const { server, page, model, free, asked } = await atWork((words) => (words.includes("Do two.") ? BREAKS : ""));
  try {
    process.env[SILENT] = "yes";
    try {
      free();
      await until("the second turn to begin", () => asked().includes("two"), 15_000);
      await idle();
    } finally {
      process.env[SILENT] = "";
    }
    const both = await page.hears("both ends", ({ causes }) => causes.length > 0 && causes.every(({ ended }) => ended !== undefined));
    assert.deepEqual(statesOf(both), [["one", "nothingToAdd"], ["two", "failed: broke"]]);
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

void it("goes on by itself with the acts behind a turn that broke, once and in order; the one that broke is not sent again", async () => {
  const { server, page, model, free, asks, asked } = await atWork((words) => (words.includes("Do one.") ? BREAKS : ""));
  try {
    await asks("three");
    free();
    const last = await page.hears("every end", ({ causes }) => causes.length > 0 && causes.every(({ ended }) => ended !== undefined));
    assert.deepEqual(statesOf(last), [["one", "failed: broke"], ["two", "nothingToAdd"], ["three", "nothingToAdd"]]);
    assert.deepEqual(asked().filter((cause) => cause !== undefined), ["one", "two", "three"], "each once, in order");
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

void it("takes a turn for broken when neither its begin nor its end was heard, once a later one ended", async () => {
  const { server, page, model, free, asks, asked } = await atWork((words) => (words.includes("Do two.") ? BREAKS : ""));
  try {
    process.env[SILENT] = "yes";
    try {
      free();
      await until("the second turn to begin", () => asked().includes("two"), 15_000);
      await idle();
      await killWorker(); // What it knew of the second turn goes with it.
    } finally {
      process.env[SILENT] = "";
    }
    await asks("three");
    const last = await page.hears("the last end", ({ causes }) => causes.some(({ cause, ended }) => cause === "three" && ended !== undefined));
    assert.deepEqual(statesOf(last), [["two", "failed: broke"], ["three", "nothingToAdd"]]);
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});

for (const how of ["the server starts again", "the worker is killed and the next act wakes another"] as const)
  void it(`keeps ten ends owed while ${how}, and tells them in order`, async () => {
    const { server, ann, session, page, model, free, asks, asked } = await atWork((words) => (words.includes("Do three.") ? "Outside." : ""));
    const all = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
    let now = { server, page };
    try {
      process.env[SILENT] = "yes";
      try {
        free();
        for (const [at, cause] of all.entries()) {
          if (at > 1) await asks(cause);
          await until(`the turn for ${cause}`, () => asked().includes(cause), 15_000);
        }
        await idle();
        if (how === "the server starts again") {
          const back = await server.restart(context);
          now = { server: back, page: await follow(back, ann, session) };
        } else await killWorker();
      } finally {
        process.env[SILENT] = "";
      }
      if (how !== "the server starts again") {
        await asks("eleven");
        all.push("eleven");
      }
      const newest = all.at(-1) ?? "";
      const last = await now.page.hears("the last end", ({ causes }) => causes.some(({ cause, ended }) => cause === newest && ended !== undefined));
      assert.deepEqual(statesOf(last), [["three", "failed: undelivered"], [newest, "nothingToAdd"]]);
      assert.deepEqual(last.undelivered, [{ cause: "three", text: "Outside." }]);
      const order = now.page.heard.flatMap(({ causes }) => causes.filter(({ ended }) => ended !== undefined).map(({ cause }) => cause));
      assert.deepEqual([...new Set(order)], all, "each end in its turn's place");
      assert.ok(now.page.heard.flatMap(statesOf).every(([, state]) => state !== "failed: broke"), "no end is taken for another");
      assert.deepEqual(asked(), all, "each once, in order");
    } finally {
      process.env[SILENT] = "";
      try { await now.server.close(context); } finally { await model.close(); }
    }
  });

void it("loses no end when the server goes away as a turn ends and comes back", async () => {
  const { server, ann, session, model, free, asks, asked } = await atWork(() => "");
  let back = server;
  try {
    await asks("three");
    const restarting = server.restart(context);
    free();
    back = await restarting;
    const page = await follow(back, ann, session);
    await page.hears("the last end", ({ causes }) => causes.some(({ cause, ended }) => cause === "three" && ended !== undefined));
    assert.ok(page.heard.flatMap(statesOf).every(([, state]) => !(state ?? "").startsWith("failed")), JSON.stringify(page.heard.map(statesOf)));
    assert.deepEqual([...new Set(asked())], ["one", "two", "three"], "in order");
  } finally {
    try { await back.close(context); } finally { await model.close(); }
  }
});
