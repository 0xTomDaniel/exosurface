// roam-page-turns#acceptance-final-retry: an answer Exo writes outside the surface gets one private correction in the same
// turn, and only its answer on the surface counts. Read from the requests the model received and from what is saved, on one
// server with the plugin's own code and worker; what the person sees of it, from an open page.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { globSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type PagePerson, type TestServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { BLOCKS, drawTotal, exo, openEstimate, PRESS, startSession, turnsOf } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";
import { onSurface, outside, told, watchWords } from "../demo/outside.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Script, type ScriptedModel, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { StoreObject } from "../surface-store.ts";
import { killWorker } from "./kill-worker.ts";
import { storedAct } from "./stored.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";
import { copyStoppingBefore } from "./support/roam-window.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

let server: TestServer;
let ann: PagePerson;
let model: ScriptedModel;
/** What Exo does in the test under way. */
let script: Script = exo;
before(async () => {
  model = await scriptedModel((request) => script(request));
  server = await startServer();
  ann = await personAt(server, "Ann");
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

/** A surface of Ann's with the estimate on it, 6 at 7 each, in a session of its own whose Exo does `does`. */
async function estimateWith(does: Script) {
  script = does;
  const from = model.requests.length;
  const session = await startSession(server, ann, model);
  await clientOf(server, ann, session); // Her page has the surface.
  const typed = new Map([["quantity", "6"], ["price", "7"]]);
  const blocks = BLOCKS.map((block) => {
    const value = typed.get(block.ref);
    return value === undefined ? block : { ...block, words: { ...block.words, value } };
  });
  const drawing = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  await drawing.insert({ id: randomUUID(), round: 0, asked: { revision: 0, blocks } }, context);
  const page = await (await server.client(ann, context)).get(SurfaceActs, { session }, context);
  const report = await follow(server, ann, session);
  /** What this session's Exo asked the model. */
  const requests = () => model.requests.slice(from);
  return {
    session,
    requests,
    /** What Exo was asked, a correction among it. */
    turns: () => turnsOf({ ...model, requests: requests() }),
    corrections: () => told(requests().at(-1)),
    /** Presses the button; gives the press's cause once Pi Roam has accepted it. */
    press: async () => {
      const cause = randomUUID();
      assert.deepEqual(await page.press({ cause, page: "a page", ref: "go" }, context), { ok: true });
      await limited("Pi Roam to accept the press", async () => {
        while (typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] !== "number") await new Promise((done) => setTimeout(done, 20));
      }, undefined, 20_000);
      return cause;
    },
    /** Waits for the turn that answers `cause` to be over: nothing more comes in it. */
    over: (cause: string) => report.hears("the end of the press", ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined)),
    /** The total as saved. */
    total: async () => {
      const read = await (await clientOf(server, ann, session)).read();
      return read.blocks.find(({ ref }) => ref === "total")?.words[""];
    },
    kept: () => undelivered(server, session),
  };
}

/** Waits for Exo to have got its correction. */
const corrects = (got: Promise<unknown>) => limited("Exo to get its correction", () => got, undefined, 30_000);

/** The answers kept for the visible fallback. */
const undelivered = (on: TestServer, session: SessionId) =>
  on.host.root(async (ctx) => (await (await ctx.get(StoreObject, {})).undelivered.ofSession.page({ session }, 10, ctx)).items, context);

/** The session's worker's last ending, as Pi Roam's own record of the task has it. */
function lastEnding(dataDir: string, session: string): { readonly startedAt: number; readonly endedAt: number; readonly state: { readonly status: string } } {
  const [file = ""] = globSync(`**/workers/${session}/store.sqlite`, { cwd: dirname(dataDir) });
  const database = new DatabaseSync(join(dirname(dataDir), file), { readOnly: true });
  try {
    const last = `SELECT record FROM "pi.harness.durable:tasks" WHERE kind = 'exosurface.surfaces.ending' ORDER BY id DESC LIMIT 1`;
    return JSON.parse(String(database.prepare(last).get()?.["record"])) as ReturnType<typeof lastEnding>;
  } finally {
    database.close();
  }
}

/** An Exo that answers a press outside the surface, and on it once corrected; or as `now` says. */
function exoThat() {
  const wrong = outside("Six of them come to 42 in all.", onSurface);
  const says: { now: "words" | "a change, then words" | "nothing"; readonly script: Script } = {
    now: "words",
    script: (request) => {
      const last = request.messages.at(-1);
      if (says.now === "nothing") return { say: "" };
      // Its answer is on the surface by then: a closing remark is no second answer.
      if (last?.role === "tool" && told(request).length > 0) return { say: "Done." };
      if (says.now === "a change, then words") {
        if (last?.role === "tool") return { say: "All of them come to 42 again." };
        if (last && PRESS.test(wordsOf(last))) return drawTotal("soon");
      }
      return wrong(request);
    },
  };
  return says;
}

// First here: it kills the one session worker there is, and the workers of other tests' sessions stay a while.
void it("gives no second correction, also when the session's worker dies in between", async () => {
  const asked = Promise.withResolvers<undefined>();
  const killed = Promise.withResolvers<undefined>();
  const again = `It is 42. ${"Every line of the reckoning, in full. ".repeat(2_000)}The end.`;
  const estimate = await estimateWith(outside("Six of them come to 42 in all.", async () => {
    asked.resolve(undefined);
    await killed.promise;
    return { say: again };
  }));
  const cause = await estimate.press();
  await corrects(asked.promise); // And is answering it.
  await killWorker();
  killed.resolve(undefined);
  // Pi Roam starts another worker once someone opens the session.
  await server.host.root(async (ctx) => ctx.get(SessionControl, { session: estimate.session }), context);
  await estimate.over(cause);

  assert.equal(estimate.corrections().length, 1, "one correction");
  assert.equal(await estimate.total(), "Total: none yet", "nothing was drawn");
  const [kept, ...more] = await estimate.kept();
  assert.deepEqual(more, []);
  assert.equal(kept?.text, again, "the last words, whole");
  // The cause is the press's own: its dispatch row answers to it.
  assert.deepEqual(kept.causes, [cause]);
  const act = storedAct(server.dataDir, estimate.session, cause);
  assert.deepEqual([act?.["kind"], act?.["ref"]], ["press", '"go"']);
});

void it("corrects an answer outside the surface once, also after a change on it, and a silent end never", async () => {
  const errors = server.errors.length; // A worker was killed on this server before.
  const says = exoThat();
  const estimate = await estimateWith(says.script);
  const first = await estimate.press();
  assert.equal(outcome(await estimate.over(first), first), "done");
  assert.equal(await estimate.total(), "Total: 42");
  assert.equal(estimate.corrections().length, 1, "one correction");
  assert.match(estimate.corrections()[0] ?? "", /only on this surface/);
  assert.equal(estimate.turns().length, 2, "the press and its correction: nothing sent again");

  says.now = "a change, then words";
  const second = await estimate.press();
  assert.equal(outcome(await estimate.over(second), second), "done");
  assert.equal(estimate.corrections().length, 1, "one correction, also after a change on the surface");
  assert.equal(await estimate.total(), "Total: 42");
  assert.equal(await revisionOf(server, estimate.session), 4, "the drawing, the first answer, then the change of the second press and its answer after the correction");

  says.now = "nothing";
  await estimate.over(await estimate.press());
  assert.equal(estimate.turns().length, 5, "no correction for a silent end");
  assert.deepEqual(await estimate.kept(), [], "nothing is left for a fallback");
  assert.deepEqual(server.errors.slice(errors), []);
});

void it("keeps the words of a turn that gets no answer after them, each under its own press", async () => {
  const queued = Promise.withResolvers<undefined>();
  const stopped = Promise.withResolvers<undefined>();
  let asked = Promise.withResolvers<undefined>();
  let presses = 0;
  const corrected: Script = async (request) => {
    if (presses === 2) return onSurface(request);
    if (presses === 3) return { refuse: "the model is out of order" };
    asked.resolve(undefined);
    await stopped.promise;
    return { say: "" };
  };
  const estimate = await estimateWith(async (request) => {
    const last = request.messages.at(-1);
    if (!last || !PRESS.test(wordsOf(last))) return outside("", corrected)(request);
    presses += 1;
    const answer = { say: `Answer ${String(presses)}` };
    if (presses === 1) {
      asked.resolve(undefined);
      await queued.promise;
    }
    return answer;
  });
  const kept = async () => (await estimate.kept()).map(({ causes, text }) => ({ causes, text }));
  const first = await estimate.press();
  await asked.promise;
  const second = await estimate.press(); // So Pi Roam goes on to it and takes no correction for the first.
  queued.resolve(undefined);
  await estimate.over(second);
  assert.equal(await estimate.total(), "Total: 42");
  const one = { causes: [first], text: "Answer 1" };
  assert.deepEqual(await kept(), [one], "the second press was corrected and answered on the surface");

  const third = await estimate.press();
  await estimate.over(third);
  const three = { causes: [third], text: "Answer 3" };
  assert.deepEqual(await kept(), [one, three], "the turn failed after its correction");

  asked = Promise.withResolvers();
  const fourth = await estimate.press();
  await corrects(asked.promise);
  await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: estimate.session })).stop({}, ctx), context);
  stopped.resolve(undefined);
  await estimate.over(fourth);
  assert.deepEqual(await kept(), [one, three, { causes: [fourth], text: "Answer 4" }], "stopped after its correction");
});

void it("corrects a turn that answers several presses once, and keeps its words under each of them", async () => {
  const words = "Both come to 42.";
  let draws = false;
  const estimate = await estimateWith(outside(words, () => (draws ? drawTotal("42") : { say: "" })));
  const kept = async () => (await estimate.kept()).map(({ causes, text }) => ({ causes, text }));
  /** One press Exo works on and two behind it, which Pi Roam gives Exo as one turn. */
  const threePresses = async () => {
    const before = estimate.turns().length;
    const requested = estimate.requests().length;
    const answer = model.hold();
    const first = await estimate.press();
    await limited("Exo to begin on the first", async () => {
      while (estimate.requests().length === requested) await new Promise((done) => setTimeout(done, 20));
    });
    const behind = [await estimate.press(), await estimate.press()];
    answer();
    const report = await estimate.over(behind[1] ?? "");
    assert.equal(estimate.turns().length, before + 4, "the three presses, and one correction for the two");
    assert.equal(estimate.corrections().length, 1);
    return { first: { causes: [first], text: words }, both: { causes: behind, text: words }, outcomes: behind.map((cause) => outcome(report, cause)) };
  };
  const { first, both } = await threePresses();
  assert.deepEqual(await kept(), [first, both], "the turn's words name both presses");

  draws = true;
  const answered = await threePresses();
  assert.equal(await estimate.total(), "Total: 42");
  assert.deepEqual(await kept(), [first, both, answered.first], "one answer on the surface answers both");
  // The change names the first of the two; its round, the same as in the transcript, finds the other.
  assert.deepEqual(answered.outcomes, ["done", "nothingToAdd"]);
  assert.equal(await revisionOf(server, estimate.session), 2, "the drawing, and one change for both");
});

/** The surface's revision, which counts its changes; the end of a round is none. */
const revisionOf = async (on: TestServer, session: SessionId): Promise<number> => (await (await clientOf(on, exoOf(session), session)).read()).revision;
/** What the page says became of the act `cause`. */
const outcome = ({ causes }: ExoOnSurface, cause: string) => causes.filter((one) => one.cause === cause).map(inWord)[0];

void it("keeps the words of an Exo that may only read the surface, corrects it once and ends the turn", async () => {
  const answer = "Six of them come to 42 in all.";
  const estimate = await estimateWith(outside(answer, () => ({ say: "" })));
  const { session } = estimate;
  const by = { kind: "person", person: ann.person } as const;
  await (await thingsStore(server.host, context)).setRole({ workspace: session, party: { kind: "agent", session }, role: "viewer", source: by, by }, context);
  await estimate.over(await estimate.press());
  assert.deepEqual((await estimate.kept()).map(({ text }) => text), [answer]);
  assert.equal(estimate.corrections().length, 1, "one correction");
});

void it("keeps a subagent from changing the surface, which it can read, and lets Exo change it", async () => {
  const tool = "exosurface__surfaces__tools";
  const task = "Look at the estimate.";
  const helper = `const { revision } = await tools.${tool}__read({});
    let refused = "";
    try { await tools.${tool}__change({ revision, edits: [{ ref: "title", old: "Estimate", new: "Mine" }] }); } catch (error) { refused = error.message; }
    return { offersRead: "${tool}__read" in tools, offersChange: ["insert", "change"].some((name) => "${tool}__" + name in tools), revision, refused };`;
  let answer = "";
  const estimate = await estimateWith((request) => {
    const last = request.messages.at(-1);
    const words = last ? wordsOf(last) : "";
    const own = !request.messages.some((message) => PRESS.test(wordsOf(message)));
    if (last?.role === "user" && words.includes(task)) return { run: helper };
    if (last?.role === "user" && PRESS.test(words))
      return { run: `return await tools.pi__subagents__tools__spawn({ name: "helper", task: ${JSON.stringify(task)}, once: true });` };
    if (last?.role === "tool" && own && words.includes("offersRead")) return { say: words };
    if (last?.role === "tool" && words.includes("offersRead")) {
      answer = words;
      return drawTotal("42");
    }
    return exo(request);
  });
  await estimate.over(await estimate.press());
  assert.equal(await estimate.total(), "Total: 42");
  assert.match(answer, /offersRead\W+true/, answer);
  assert.match(answer, /offersChange\W+false/, answer);
  assert.match(answer, /revision\W+[1-9]/, "it read the surface");
  assert.match(answer, /refused\W+\w/, "it could not call change");
});

/** In acts.ts: the server has got the words a turn ended with, and saves them next. */
const KEEPS_WORDS = "const told = await ofTurn((tx, { dispatches, turns }) => turns.ended(";

void it("keeps the words and gives the correction once the server is back, when it goes away as a turn ends", async () => {
  const copy = await copyStoppingBefore("acts.ts", KEEPS_WORDS);
  try {
    await server.close(context);
    server = await startServer({ folder: copy.dir });
    ann = await personAt(server, "Ann");
    const corrected = Promise.withResolvers<undefined>();
    const answer = "Six of them come to 42 in all.";
    const estimate = await estimateWith(outside(answer, () => {
      corrected.resolve(undefined);
      return { say: "" };
    }));
    await estimate.press();
    await limited("the server to get Exo's words", () => copy.stopped(), undefined, 30_000);
    // It goes with the words in its hands and no answer given: had it answered, its close could break the correction's own request.
    const { dataDir } = server;
    const back = server.restart(context);
    // Pi Roam's close waits for the save, so that goes on once the worker, left without an answer, is to ask again; or has ended before it noted that.
    const isBack = () => Promise.race([back.then(() => true), sleep(20, false)]);
    while (lastEnding(dataDir, estimate.session).state.status !== "sleeping" && !(await isBack()));
    copy.goOn();
    server = await back;
    await corrects(corrected.promise);
    const { startedAt, endedAt } = lastEnding(dataDir, estimate.session);
    assert.ok(endedAt - startedAt >= 1_000, "the server was away: the words waited to be sent again");
    assert.equal(estimate.corrections().length, 1, "one correction");
    assert.deepEqual((await estimate.kept()).map(({ text }) => text), [answer]);
  } finally {
    await copy.remove();
  }
});

void it("corrects an answer outside the surface once, and the open page shows only the answer on it", { skip }, async () => {
  const says = exoThat();
  const estimate = await openEstimate("light", says.script);
  try {
    const { browser, server: its } = estimate.page;
    const words = await watchWords(estimate);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await estimate.total("42");
    await estimate.ended(3); // The drawing, the answer outside and the remark after the one on the surface.
    await estimate.rested();
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    assert.equal(estimate.turns().length, 3, "the drawing, the press and its correction: nothing sent again");

    says.now = "a change, then words";
    await estimate.press();
    await estimate.ended(4);
    await estimate.rested();
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction, also after a change on the surface");
    assert.equal(await estimate.shown(), "42");

    says.now = "nothing";
    await estimate.press();
    await estimate.ended(6);
    await estimate.rested();
    assert.equal(estimate.turns().length, 6, "no correction for a silent end");

    assert.deepEqual(await undelivered(its, estimate.session), [], "nothing is left for a fallback");
    assert.equal(await revisionOf(its, estimate.session), 6, "the drawing, the two values typed, the first answer, then the change of the second press and its answer");
    assert.equal(await browser.evaluate("person.totals().length"), 1);
    const shown = await words();
    assert.match(shown, /42[^]*soon[^]*42/);
    assert.doesNotMatch(shown, /of them come|Done|only on this surface|error/i);
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(its.errors, []);
  } finally {
    await estimate.close();
  }
});
