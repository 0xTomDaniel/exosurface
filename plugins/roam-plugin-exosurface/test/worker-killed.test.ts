// roam-page-turns#acceptance-return: Exo's turn goes on by itself after its session's worker is killed with SIGKILL, with nobody
// there; what it saved is there once. A worker that dies at every start is let go, its act is told as failed, and the act behind
// it goes on, or is told as failed too when the last start dies. A session that is archived or deleted in Exo's turn is let go,
// and goes on once it is taken back and opened. On Pi Roam's offline test server with the plugin's own server.ts and worker
// processes; only the model is scripted.
import assert from "node:assert/strict";
import { after, beforeEach, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { startSession, turnsOf } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import { SAYS } from "../report.ts";
import { StoreObject } from "../surface-store.ts";
import { insert, plain } from "./every-kind.ts";
import { removeSession, setArchived } from "./removal.ts";
import { ownPlacesOf, storedAct } from "./stored.ts";
import { clientOf, exoOf, opened, personAt, startServer } from "./support.ts";
import { taken } from "./taken.ts";

const TOOLS = "tools.exosurface__surfaces__tools__";
const CHANGE = `const { revision } = await ${TOOLS}read({}); await ${TOOLS}change({ revision, edits: [{ ref: "budget", old: "900", new: "900, 42 left" }] });`;
/** The same for the act `answers`, which it names. */
const changeFor = (answers: string) => CHANGE.replace("}] });", `}], answers: ${JSON.stringify(answers)} });`);
const never = () => new Promise<never>(() => undefined);

// One server, and a session of its own for each test.
const model = await scriptedModel((request) => exo(request));
const server = await startServer();
const ann = await personAt(server, "Ann");
// The first worker of a server takes seconds longer to start, and no test is about that.
const first = await startSession(server, ann, model);
await server.host.root(async (ctx) => { await (await ctx.get(SessionControl, { session: first })).answer({}, ctx); }, context);
let session: SessionId;
let page: Awaited<ReturnType<typeof clientOf>>;
let exo: Script;
/** The requests before this test's session. */
let earlier = 0;
beforeEach(async () => {
  earlier = model.requests.length;
  session = await startSession(server, ann, model);
  const button = { type: "button", text: true, value: { action: "book", sends: [], look: "primary" } } as const;
  const drawn = await (await clientOf(server, exoOf(session), session)).act(insert("budget", plain, { "": "Budget: 900" }), insert("go", button, { "": "Book it" }));
  assert.ok(drawn.ok, JSON.stringify(drawn));
  page = await clientOf(server, ann, session);
});
after(async () => {
  try { await server.close(context); } finally { await model.close(); }
});

const requests = () => model.requests.slice(earlier);
const turns = () => turnsOf({ ...model, requests: requests() });
/** The session's worker as its runner sees it. Asking starts none. */
const worker = async () => (await server.workers(context))[session];
async function eventually(what: string, done: () => Promise<boolean> | boolean): Promise<void> {
  const end = Date.now() + 40_000;
  while (!(await done())) {
    if (Date.now() > end) throw new Error(`Not within 40 s: ${what}; ${JSON.stringify([await worker(), turns(), requests().length])}`);
    await sleep(10);
  }
}
/** Kills the worker that runs, or the next one that does, or that is as `when` says. Gives its process. */
async function kill(when: "starting" | "running" = "running"): Promise<number> {
  let pid = 0;
  await eventually("a worker that runs", async () => {
    const now = await worker();
    pid = now?.status === when ? now.pid : 0;
    return pid !== 0;
  });
  process.kill(pid, "SIGSTOP"); // So it gets no further, and is there for longer than a look.
  await sleep(400);
  process.kill(pid, "SIGKILL");
  await eventually("its end", async () => { const now = await worker(); return now === undefined || !("pid" in now) || now.pid !== pid; });
  return pid;
}
/** Pi Roam lets a dead worker rest for 1, 2, 4 and 8 s; this ends the rest at once: a held one starts, one that nobody holds is gone. */
async function endRest(): Promise<void> {
  (await (await server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session);
}
/** Kills the worker that runs and each one that comes after it, `count` in all. */
async function killAtEveryStart(count: number, when?: "starting"): Promise<void> {
  const killed = new Set<number>();
  for (let left = count; left > 0; left -= 1) {
    killed.add(await kill(when));
    await sleep(400); // Longer than a look of dispatch.ts, far under the shortest rest.
    await endRest();
  }
  assert.equal(killed.size, count);
}
/** Nothing holds the worker: a held one stays, or starts again. */
const letGo = () => eventually("no worker", async () => (await worker()) === undefined);
/** No worker is there, and none comes back. Once a dead one's rest is over, a held one starts at once. */
async function isAway(): Promise<void> {
  await letGo();
  for (const end = Date.now() + 500; Date.now() < end;) {
    assert.equal(await worker(), undefined, "nothing starts it again");
    await sleep(5);
  }
}
/** Kills it at the start that stops the turn too. The plugin has the rest after that, 2 s, to be `isOver` with it: until then it is held, and would start. */
async function killForGood(isOver: () => boolean, when?: "starting"): Promise<void> {
  await killAtEveryStart(2, when);
  await kill(when); // Its rest, 1 s, is left alone: `endRest` has the next one begin at 1 s again.
  // As it starts, so its stop never gets through.
  await kill("starting");
  await eventually("the session let go", isOver);
  await endRest();
  await isAway();
}
/** Whether the plugin has a run for the session under way: its record goes with its end. */
const isWatched = () => ownPlacesOf(server.dataDir, session).includes("watching");
const acts = async () => (await server.client(ann, context)).get(SurfaceActs, { session }, context);
const press = async (cause: string) => { assert.deepEqual(await (await acts()).press({ cause, page: "a page", ref: "go" }, context), { ok: true }); };
const accepted = (cause: string) => eventually(`${cause} accepted`, () => Boolean(storedAct(server.dataDir, session, cause)?.["acceptedAt"]));
const budget = async () => (await page.read()).blocks.find(({ ref }) => ref === "budget")?.words[""];
const replies = () => server.host.root(async (ctx) => {
  const { items } = await (await ctx.get(StoreObject, {})).threadMessages.of.page({ session }, 20, ctx);
  return items.filter(({ author }) => author.kind !== "person").map(({ text }) => text);
}, context);

/** What a page that opens now hears, once every act has its end. */
const reopened = async () =>
  (await follow(server, ann, session)).hears("every end", ({ causes }) => causes.every(({ ended }) => ended !== undefined));
const told = async () => (await reopened()).causes.map((one) => [one.cause, inWord(one)]);

/** Exo's script: it runs `code` for the act and ends; its request number `opens` stays open, where the worker is killed. */
function opensAt(opens: number, code: string): Promise<undefined> {
  const thinks = Promise.withResolvers<undefined>();
  let asked = 0;
  exo = ({ messages }) => {
    if (++asked === opens) {
      thinks.resolve(undefined);
      return never();
    }
    return messages.at(-1)?.role === "user" ? { run: code } : { say: "" };
  };
  return thinks.promise;
}
/** The turn went on alone, once, and let the worker go. */
async function wentOn(count: number): Promise<void> {
  await eventually("the turn's end", () => requests().length === count);
  await letGo();
  assert.equal(turns().length, 1, "one turn");
  assert.equal(requests().length, count);
}

void it("goes on after a kill before Exo's change, and the change is there once", async () => {
  const thinks = opensAt(1, CHANGE);
  await press("one");
  await thinks;
  await kill();
  await wentOn(3);
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal((await page.read()).revision, 2);
});

void it("goes on after a kill behind Exo's change, and does not make it again", async () => {
  const thinks = opensAt(2, CHANGE);
  await press("one");
  await thinks;
  await kill();
  await wentOn(3);
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal((await page.read()).revision, 2);
});

void it("goes on after a kill inside Exo's script, just as its change is saved, and does not make it again", async () => {
  // As many looks as keep the script at work until the kill.
  void opensAt(0, `${CHANGE} for (let n = 0; n < 400; n += 1) await ${TOOLS}read({});`);
  await press("one");
  await eventually("the change", async () => (await page.read()).revision === 2);
  await kill();
  await wentOn(2);
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal((await page.read()).revision, 2);
});

void it("goes on after a kill behind Exo's reply in a thread, and the reply is there once", async () => {
  const thinks = opensAt(2, `await ${TOOLS}reply({ thread: "t", text: "In euros." });`);
  assert.deepEqual(await (await acts()).comment({ cause: "one", page: "a page", message: "m", text: "In what?", on: { block: "budget", thread: "t" } }, context), { ok: true });
  await thinks;
  await kill();
  await wentOn(3);
  assert.deepEqual(await replies(), ["In euros."]);
});

void it("goes on after a kill inside the correction of an answer beside the surface: corrected once, and the words are kept once", async () => {
  const corrected = Promise.withResolvers<undefined>();
  let asked = 0;
  exo = () => {
    if (++asked !== 2) return { say: "It is 42." };
    corrected.resolve(undefined);
    return never();
  };
  await press("one");
  await corrected.promise;
  await kill();
  await eventually("the turn's end", () => requests().length === 3);
  await letGo();
  assert.equal(requests().length, 3);
  assert.deepEqual(turns().map((words) => words.startsWith("Error: the person did not get that answer.")), [false, true], "the press, and one correction");
  const { causes, undelivered } = await reopened();
  assert.deepEqual([causes.map(inWord), undelivered], [["failed: undelivered"], [{ cause: "one", text: "It is 42." }]]);
});

void it("goes on after a kill once words that nobody asked for were sent back: sent back once, and what Exo then says is kept for nobody: it had nothing to add", async () => {
  const back = Promise.withResolvers<undefined>();
  let asked = 0;
  exo = () => {
    if (++asked !== 2) return { say: "I will wait." };
    back.resolve(undefined);
    return never();
  };
  const saved = await page.act({ do: "text", ref: "budget", old: "900", new: "950" });
  assert.ok(saved.ok);
  assert.deepEqual(await (await acts()).look({ cause: "one", page: "a page", at: saved.revision, finished: ["budget"] }, context), { ok: true });
  await back.promise;
  await kill();
  await eventually("the turn's end", () => requests().length === 3);
  await letGo();
  assert.equal(requests().length, 3);
  assert.deepEqual(turns().map((words) => words.startsWith("Nobody asked for an answer in this turn")), [false, true], "the edit, and once sent back");
  const { causes, undelivered } = await reopened();
  assert.deepEqual([causes.map(inWord), undelivered], [["nothingToAdd"], []]);
});

void it("starts a worker that is killed every time three times, tells its act as failed, and goes on with the act behind it", async () => {
  const thinks = Promise.withResolvers<undefined>();
  exo = ({ messages }) => {
    if (messages.at(-1)?.role !== "user") return { say: "" };
    if (messages.filter((message) => wordsOf(message).includes("<surface-press>")).length > 1) return { run: CHANGE };
    thinks.resolve(undefined);
    return never();
  };
  await press("one");
  await thinks.promise;
  await press("two");
  await accepted("two");
  await killAtEveryStart(3);
  await eventually("the answer, with no further act", async () => (await budget()) === "Budget: 900, 42 left");
  await letGo();
  assert.equal((await page.read()).revision, 2);
  assert.deepEqual(await told(), [["one", "failed: broke"], ["two", "done"]]);
});

void it("counts the kills of each turn alone: two in one that ended well and one in the next stop neither", async () => {
  const [one, two] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  let asked = 0;
  exo = ({ messages }) => {
    if (messages.at(-1)?.role !== "user") return { say: "" };
    if (messages.filter((message) => wordsOf(message).includes("<surface-press>")).length === 1) return one.promise.then(() => ({ say: "" }));
    if (++asked > 1) return { run: CHANGE };
    two.resolve(undefined);
    return never();
  };
  await press("one");
  await eventually("Exo at work", () => requests().length === 1);
  await press("two");
  await accepted("two");
  await killAtEveryStart(2);
  one.resolve(undefined);
  await two.promise;
  await eventually("the first end", () => storedAct(server.dataDir, session, "one")?.["end"] === "nothingToAdd");
  await killAtEveryStart(1);
  await eventually("the second end", () => typeof storedAct(server.dataDir, session, "two")?.["end"] === "string");
  assert.equal(storedAct(server.dataDir, session, "two")?.["end"], "done");
  assert.equal(await budget(), "Budget: 900, 42 left");
  await letGo();
});

/** Exo's one turn, for the press "one", is let go: its worker was killed at the last start too. */
async function gaveUp(): Promise<void> {
  exo = never;
  await press("one");
  await eventually("Exo at work", () => requests().length === 1);
  await accepted("one"); // A kill before that is one on the act's way to Exo, not in its turn.
  await killForGood(() => !isWatched());
  const { causes } = await reopened();
  assert.deepEqual(causes.map(({ cause, state }) => [cause, state]), [["one", { failed: "broke", say: SAYS.broke }]]);
}

void it("lets go of a worker that is killed at its last start too, says so, and answers the next act", async () => {
  await gaveUp();
  // The old turn would think for ever.
  exo = ({ messages }) => {
    if (messages.at(-1)?.role !== "user") return { say: "" };
    return messages.some((message) => wordsOf(message).includes("What is left?")) ? { run: CHANGE } : never();
  };
  assert.deepEqual(await (await acts()).request({ cause: "two", page: "a page", text: "What is left?", ref: null }, context), { ok: true });
  await eventually("the answer", async () => (await budget()) === "Budget: 900, 42 left");
  await letGo();
  assert.equal((await page.read()).revision, 2);
  assert.deepEqual(await told(), [["one", "failed: broke"], ["two", "done"]]);
});

void it("answers Try again after it let go, once, also when the old turn was taken up again before", async () => {
  await gaveUp();
  exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
  // Whatever holds the session's worker has Pi Roam go on with the old turn, as someone who opens its chat does.
  await server.host.root(async (ctx) => {
    const control = await ctx.get(SessionControl, { session });
    const state = async () => (await control.answer({}, ctx)).state;
    assert.equal(await state(), "working", "no start stopped the old turn");
    await eventually("the old turn's next request", () => requests().length > 1);
    await eventually("the old turn's end", async () => (await state()) === "idle");
  }, context);
  assert.equal(await budget(), "Budget: 900", "and changed nothing");
  await press("two");
  await eventually("the answer", async () => (await budget()) !== "Budget: 900");
  await letGo();
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal((await page.read()).revision, 2);
  assert.deepEqual(await told(), [["two", "done"]]);
});

void it("lets go of a worker that dies at every start before Pi Roam has the act, says that it was not started, and answers Try again once", async () => {
  exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
  await press("one");
  await killForGood(() => typeof storedAct(server.dataDir, session, "one")?.["end"] === "string", "starting");
  assert.deepEqual(await told(), [["one", "failed: notStarted"]]);
  assert.equal(requests().length, 0);
  await press("two");
  await wentOn(2);
  assert.deepEqual(await told(), [["two", "done"]]);
  assert.equal(await budget(), "Budget: 900, 42 left");
});

void it("holds nothing after a turn that ended, nor after one a person stopped", async () => {
  exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
  await press("one");
  await wentOn(2);
  exo = never;
  await press("two");
  await eventually("Exo at work", () => requests().length === 3);
  const stopped = await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
  assert.deepEqual(stopped, { stopped: true });
  await letGo();
  assert.equal(requests().length, 3);
});

void it("does not go on by itself with the act behind a turn that a person stopped: it goes with the next one", async () => {
  const report = await follow(server, ann, session);
  const says = ({ causes }: Awaited<ReturnType<typeof report.hears>>) => causes.map((one) => [one.cause, inWord(one)]);
  exo = never;
  await press("one");
  await report.hears("that Exo began", ({ working }) => working);
  await eventually("its request", () => requests().length === 1);
  await press("two");
  await taken(server, ann, session, "two");
  await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
  await report.hears("the stop", ({ causes }) => causes.some(({ cause, ended }) => cause === "one" && ended !== undefined));
  await letGo(); // Nothing is under way or watched any more.
  assert.deepEqual(says(await report.hears("the report", () => true)), [["one", "stopped"], ["two", "saved"]]);
  assert.equal(requests().length, 1);
  exo = () => ({ say: "" });
  await press("three");
  const last = await report.hears("both ends", ({ causes }) => ["two", "three"].every((cause) => causes.some((one) => one.cause === cause && one.ended !== undefined)));
  assert.deepEqual(says(last), [["two", "nothingToAdd"], ["three", "nothingToAdd"]]);
  assert.equal(requests().length, 2, "both in one turn");
});

/** Exo works on the press "one", and the plugin's job watches it. */
async function atWork(): Promise<void> {
  exo = never;
  await press("one");
  await eventually("Exo at work", () => requests().length === 1);
  await eventually("the job", isWatched);
}
/** The job is over, and no worker is there or comes back. */
async function isLeftAlone(): Promise<void> {
  await eventually("the job's end", () => !isWatched());
  await isAway();
}

void it("lets go of a session that is archived in Exo's turn, and once it is taken back the next act has both answered", async () => {
  await atWork();
  const { pi } = await thingsStore(server.host, context);
  await setArchived(server, session, pi);
  await isLeftAlone();
  await setArchived(server, session, pi, false);
  const left = ["one", "two"];
  // Exo has the second at a step of the turn it goes on with, or in one of its own.
  exo = ({ messages }) => {
    const next = left.find((act) => messages.some((message) => wordsOf(message).includes(`{"act":"${act}"`)));
    if (next === undefined) return { say: "" };
    left.splice(left.indexOf(next), 1);
    return { run: changeFor(next) };
  };
  await press("two");
  const ends = () => ["one", "two"].map((cause) => storedAct(server.dataDir, session, cause)?.["end"]);
  await eventually("both ends", () => ends().every((end) => typeof end === "string"));
  await letGo();
  assert.deepEqual(ends(), ["done", "done"]);
  assert.equal(await budget(), "Budget: 900, 42 left, 42 left", "each made its change once");
});

void it("goes on by itself with the turn of a session that was archived in it and taken back, once somebody opens the surface", async () => {
  await atWork();
  const { pi } = await thingsStore(server.host, context);
  await setArchived(server, session, pi);
  await isLeftAlone();
  await setArchived(server, session, pi, false);
  exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
  await opened(await server.client(ann, context), session, "a new page");
  await eventually("the end", () => typeof storedAct(server.dataDir, session, "one")?.["end"] === "string");
  await letGo();
  assert.deepEqual(await told(), [["one", "done"]]);
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal(turns().length, 1, "one turn");
});

void it("lets go of a session that is deleted for good in Exo's turn", async () => {
  await atWork();
  await removeSession(server, session);
  await isLeftAlone();
});

for (const kind of ["press", "comment"] as const) {
  void it(`tells a ${kind} that waits behind a turn that is let go as failed too, to a page that stays open, with nobody acting, and answers Try again of both, each once`, async () => {
    const asks = async (cause: string, on: { thread: string } | { block: string; thread: string }) => {
      if (kind === "press") await press(cause);
      else assert.deepEqual(await (await acts()).comment({ cause, page: "a page", message: "m", text: "What is left?", on }, context), { ok: true });
    };
    const open = await follow(server, ann, session);
    exo = never;
    await press("one");
    await eventually("Exo at work", () => requests().length === 1);
    await asks("two", { block: "budget", thread: "t" });
    await accepted("two");
    await killForGood(() => !isWatched());
    await open.hears("both ends, and nothing at work", ({ causes }) => causes.map(inWord).join() === "failed: broke,failed: broke");
    // Pi Roam still has "two" waiting, and gives it to Exo in one turn with the next act.
    const answers = kind === "press" ? CHANGE : `await ${TOOLS}reply({ thread: "t", text: "42 are left." }); ${CHANGE}`;
    exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: answers } : { say: "" });
    await asks("three", { thread: "t" });
    const isDone = (cause: string) => open.hears(`${cause} done`, ({ causes }) => causes.some((one) => one.cause === cause && inWord(one) === "done"));
    await isDone("three");
    await letGo();
    // Trying again clears what failed in its own place: the comment's is its thread.
    assert.deepEqual(await told(), [...(kind === "press" ? [] : [["one", "failed: broke"]]), ["three", "done"]]);
    assert.equal(await budget(), "Budget: 900, 42 left");
    assert.equal((await page.read()).revision, 2);
    const asked = requests().map(({ messages }) => messages.filter(({ role }) => role === "user").map(wordsOf));
    const holding = (...causes: string[]) => asked.filter((words) => words.some((one) => causes.some((cause) => one.includes(`{"act":"${cause}"`))));
    assert.equal(holding("three").length, 2, "its change, and its end");
    const [failed = "", again = ""] = holding("two", "three")[0]?.slice(-2) ?? [];
    assert.match(failed, /<surface-act>\{"act":"two"/);
    assert.match(again, /<surface-act>\{"act":"three"/, "in one turn");
    assert.match(again, /<surface-over>\{"acts":\["two"\],"say":"[^"]*Do nothing for them/);
    if (kind === "press") return; // Both were the same button, and are cleared.
    const answered = await (await (await server.client(ann, context)).get(SurfaceDocument, { session }, context)).responses({ ref: "budget" }, context);
    assert.ok(answered.ok, JSON.stringify(answered));
    assert.deepEqual(answered.responses.map(({ cause, comments }) => [cause, comments.map(({ text }) => text)]), [["three", ["42 are left."]]], "the reply is for the one that is open");
    exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
    await press("four");
    await isDone("four");
    await letGo();
    assert.deepEqual(await told(), [["three", "done"], ["four", "done"]]);
    assert.equal(await budget(), "Budget: 900, 42 left, 42 left", "each made its change once");
  });
}

void it("shared-page#acceptance-exo-resolve-refused: a comment told as failed asks for nothing any more: beside a later edit, in one turn, Exo is refused its thread", async () => {
  exo = never;
  await press("one");
  await eventually("Exo at work", () => requests().length === 1);
  assert.deepEqual(await (await acts()).comment({ cause: "two", page: "a page", message: "m", text: "Please close this.", on: { block: "budget", thread: "t" } }, context), { ok: true });
  await accepted("two");
  await killForGood(() => !isWatched());
  exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: `return await ${TOOLS}resolve({ thread: "t", resolved: true });` } : { say: "" });
  const changed = await page.act({ do: "text", ref: "budget", old: "900", new: "800" });
  assert.ok(changed.ok);
  assert.deepEqual(await (await acts()).look({ cause: "three", page: "a page", at: changed.revision, finished: ["budget"] }, context), { ok: true });
  await eventually("its end", () => typeof storedAct(server.dataDir, session, "three")?.["end"] === "string");
  await letGo();
  const last = requests().at(-1)?.messages.map(wordsOf) ?? [];
  assert.ok(last.some((words) => words.includes(`<surface-over>{"acts":["two"]`)), "both in one turn");
  assert.match(last.at(-1) ?? "", /a person has written in this thread/);
});

void it("tells a pick that waits behind a turn that is let go as failed too, and what was picked stays", async () => {
  const meal = { type: "input", text: true, value: { holds: "choice", many: false, picked: [] } } as const;
  const drawn = await page.act(insert("meal", meal, { "": "Meal" }), insert("fish", { type: "option", text: true, value: { sends: "fish" } }, { "": "Fish" }, "meal"));
  assert.ok(drawn.ok, JSON.stringify(drawn));
  const open = await follow(server, ann, session);
  await atWork();
  const picked = await (await acts()).pick({ cause: "two", page: "a page", ref: "meal", picked: ["fish"] }, context);
  assert.ok(picked.ok, JSON.stringify(picked));
  await accepted("two");
  await killForGood(() => !isWatched());
  const { causes } = await open.hears("both ends", ({ causes }) => causes.map(inWord).join() === "failed: broke,failed: broke");
  assert.deepEqual(causes.map(({ kind }) => kind), ["press", "choice"]);
  assert.deepEqual((await page.read()).blocks.find(({ ref }) => ref === "meal")?.value["picked"], ["fish"]);
});

void it("refuses a change that names no act while several of its turn are open, with each of them, takes it for the one Exo then names, and tells Exo of none that is over", async () => {
  const one = Promise.withResolvers<undefined>();
  exo = () => one.promise.then(() => ({ say: "" }));
  await press("one");
  await eventually("Exo at work", () => requests().length === 1);
  await press("two");
  await press("three");
  await accepted("three");
  const refusals: string[] = [];
  exo = ({ messages }) => {
    const last = messages.at(-1);
    if (last?.role === "user") return { run: CHANGE };
    const words = last === undefined ? "" : wordsOf(last);
    if (!words.includes("Nothing was changed")) return { say: "" };
    refusals.push(words);
    return { run: changeFor("two") };
  };
  one.resolve(undefined);
  const ends = () => ["one", "two", "three"].map((cause) => storedAct(server.dataDir, session, cause)?.["end"]);
  await eventually("every end", () => ends().every((end) => typeof end === "string"));
  await letGo();
  assert.deepEqual(ends(), ["nothingToAdd", "done", "nothingToAdd"]);
  assert.equal(await budget(), "Budget: 900, 42 left");
  assert.equal(refusals.length, 1);
  assert.match(refusals[0] ?? "", /"two\\*" \(press, go\), \\*"three\\*" \(press, go\)/);
  assert.equal(requests().length, 4, "both in one turn");
  assert.doesNotMatch(turns().join("\n"), /surface-over/);
});

void it("tells an act as failed when its turn changed nothing and held one that was over: Exo's changes may have been refused", async () => {
  await atWork();
  const { over } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  await over({ round: 1, causes: ["one"], how: "broke" }, context);
  await press("two");
  await accepted("two");
  await over({ round: 2, causes: ["one", "two"], how: "ended" }, context);
  assert.deepEqual(["one", "two"].map((cause) => storedAct(server.dataDir, session, cause)?.["end"]), ["broke", "broke"]);
  await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
});

/** Kills the next `count` workers, each as soon as its process is there: at every look the worker is dead. It ends the rests but the last two: those are 1 and 2 s then, so the plugin has 2 s to let go. */
async function dieAtOnce(count: number): Promise<void> {
  const killed = new Set<number>();
  while (killed.size < count) {
    if (killed.size > 0 && killed.size < count - 1) {
      await sleep(400); // Longer than a look of dispatch.ts, far under the shortest rest.
      await endRest();
    }
    await eventually("the next death", async () => {
      const now = await worker();
      if (now === undefined || !("pid" in now) || killed.has(now.pid)) return false;
      process.kill(now.pid, "SIGKILL");
      killed.add(now.pid);
      return true;
    });
    await eventually("its end", async () => (await worker())?.status === "failed");
  }
}
/** The session is let go once the plugin `isOver` with it, and no worker comes back. */
async function isGivenUp(isOver: () => boolean): Promise<void> {
  await eventually("the session let go", isOver);
  await endRest();
  await isAway();
}
const isOver = (cause: string) => typeof storedAct(server.dataDir, session, cause)?.["end"] === "string";

/** Exo answers the act "three" alone; counts how often it is asked to go on with the turn before it. */
function answersThree(): () => number {
  let left = 0;
  exo = ({ messages }) => {
    if (messages.at(-1)?.role !== "user") return { say: "" };
    if (messages.some((message) => wordsOf(message).includes('{"act":"three"'))) return { run: CHANGE };
    left += 1;
    return never();
  };
  return () => left;
}
/** The next look at the runner comes late: a worker that was woken before it is at the turn before again. */
async function looksLate(left: () => number): Promise<{ wasLate: () => boolean; restore: () => void }> {
  const runtime = (await server.host.registry(ServerRuntime, context)).value;
  const runner = runtime.runner.bind(runtime);
  const set = (value: typeof runner) => { Object.defineProperty(runtime, "runner", { configurable: true, value }); };
  let isLate = false;
  set(async (ctx) => {
    if (!isLate) {
      isLate = true;
      await sleep(500); // A held worker is there at once.
      if ((await worker()) !== undefined) await eventually("the turn before, taken up again", () => left() > 0);
    }
    return runner(ctx);
  });
  return { wasLate: () => isLate, restore: () => { set(runner); } };
}

void it("counts each death of a worker that dies at once at every start, in a turn and on the way of the act behind it, leaves no act without its end, another person's neither, and stops that turn before it answers the next, also when the look at the worker comes late", async () => {
  await atWork();
  await accepted("one");
  const ben = await server.client(await personAt(server, "Ben"), context);
  await opened(ben, session, "his page");
  assert.deepEqual(await (await ben.get(SurfaceActs, { session }, context)).press({ cause: "his", page: "his page", ref: "go" }, context), { ok: true });
  await accepted("his");
  await dieAtOnce(4);
  await isGivenUp(() => !isWatched());
  assert.deepEqual(await told(), [["one", "failed: broke"], ["his", "failed: broke"]]);

  await press("two");
  await dieAtOnce(4);
  await isGivenUp(() => isOver("two"));
  assert.deepEqual(await told(), [["his", "failed: broke"], ["two", "failed: notStarted"]]);
  assert.equal(requests().length, 1);

  const left = answersThree();
  const { wasLate, restore } = await looksLate(left);
  try {
    await press("three");
    await eventually("its end", () => isOver("three"));
  } finally {
    restore();
  }
  await letGo();
  assert.equal(wasLate(), true);
  assert.equal(left(), 0, "the turn before is not taken up again");
  assert.deepEqual(await told(), [["his", "failed: broke"], ["three", "done"]]);
  assert.equal(await budget(), "Budget: 900, 42 left");
});

void it("counts each death of a worker that dies at once at every start before Pi Roam has the act: it is let go and says that it was not started", async () => {
  exo = never;
  await press("one");
  await dieAtOnce(4);
  await isGivenUp(() => isOver("one"));
  assert.deepEqual(await told(), [["one", "failed: notStarted"]]);
  assert.equal(requests().length, 0);
});

/** Others take a hold on the session's worker, one after the other, while it is dead. Each makes every hold on it fail again. */
async function heldByOthers(): Promise<void> {
  const others = [];
  try {
    while (others.length < 5 && (await worker())?.status === "failed") {
      const other = server.host.hold(SessionControl, { session }, context);
      others.push(other);
      const states = await other.state.watch(context);
      await new Promise<void>((again) => { states.start(() => { again(); return Promise.resolve(); }); });
    }
  } finally {
    for (const other of others) other.release();
  }
}

void it("counts one death as one: with one just before the act came, and whoever else holds the dead worker", async () => {
  await server.host.root(async (ctx) => { await (await ctx.get(SessionControl, { session })).answer({}, ctx); }, context);
  await kill();
  const thinks = opensAt(1, CHANGE);
  await press("one");
  await heldByOthers();
  await endRest();
  await thinks;
  await accepted("one");
  await eventually("the job", isWatched);
  await kill();
  await heldByOthers();
  await endRest();
  await wentOn(3);
  assert.deepEqual(await told(), [["one", "done"]]);
  assert.equal(await budget(), "Budget: 900, 42 left");
});

void it("counts no worker that was stopped and asked for again as a death: its turn goes on and is done", async () => {
  await atWork();
  await accepted("one");
  const runner = await (await server.host.registry(ServerRuntime, context)).value.runner(context);
  for (let left = 3; left > 0; left -= 1) {
    await eventually("a worker that runs", async () => (await worker())?.status === "running");
    await runner?.stop(session);
    await sleep(400); // The hold fails and is looked at, longer than a look of dispatch.ts.
    if (left === 1) exo = ({ messages }) => (messages.at(-1)?.role === "user" ? { run: CHANGE } : { say: "" });
    runner?.retry(session);
  }
  await eventually("its end", () => isOver("one"));
  await letGo();
  assert.deepEqual(await told(), [["one", "done"]]);
  assert.equal(await budget(), "Budget: 900, 42 left");
});
