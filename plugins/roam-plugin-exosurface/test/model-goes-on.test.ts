// #710: a surface whose model fails, or says nothing for too long, goes on with the start model and stays on it. At the calls a
// page and Exo make, on Pi Roam's offline test server with real session workers; only the models are scripted, and a copy of
// the plugin takes an hour for too long, by a clock that the test moves on, so how fast the machine is decides nothing.
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import { follow, inWord, words } from "../demo/report-follower.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { WayBack } from "../way-back/server.ts";
import { SurfaceActs } from "../contract.ts";
import { insert, plain } from "./every-kind.ts";
import { eventually } from "./rounds.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { putLine, storedAct, storedRows } from "./stored.ts";
import { providerOf } from "./support/compaction.ts";
import { gone, removeSession, SENDING } from "./removal.ts";
import { clientOf } from "./support.ts";
import { inserts, isOver, twoModels } from "./support/two-models.ts";
import { workerClock } from "./support/worker-clock.ts";

const MINUTE = 60_000;
let roam: Awaited<ReturnType<typeof twoModels>>;
let clock: Awaited<ReturnType<typeof workerClock>>;
before(async () => {
  const folder = await pluginsWith({});
  const limit = join(folder, PACKAGE, "way-back/silent-ms.ts");
  await writeFile(limit, `export const SILENT_MS = ${String(60 * MINUTE)};\n`);
  clock = await workerClock(limit);
  roam = await twoModels({ folder });
});
after(() => roam.close());

type Surface = Pick<Awaited<ReturnType<typeof roam.surfaceOn>>, "session" | "asked" | "held">;
/** Moves the clock of the surface's worker on. */
async function pass(surface: Surface, minutes: number) {
  const now = (await roam.server.workers(context))[surface.session];
  assert.ok(now?.status === "running");
  await clock.pass(minutes * MINUTE, now.pid);
}
/** What is told of the surface's request number `count` once its model has been silent for too long. `before`: the task of a silence that may still be told. */
async function silenceOf(surface: Surface, count: number, before?: number) {
  await eventually(`request ${String(count)}`, () => surface.asked().length === count);
  await pass(surface, 61);
  return until((await surface.held()).silent, (now) => now !== null && now.task !== before, within("the silence", context));
}

const NO: Answer = { refuse: "No such model." };
/** Waits until Pi Roam offers the model `id`, or no longer. */
const offered = (id: string, is: boolean) => roam.server.host.root(async (ctx) => {
  const { pi } = await thingsStore(roam.server.host, context);
  const models = await ctx.get(SessionModels, { workspace: pi, agents: "new" });
  await eventually(`the list ${is ? "with" : "without"} ${id}`, async () => (await models.list?.({}, ctx) ?? []).some((row) => row.models.some((one) => one.model === id)) === is);
}, context);

void it("a turn whose model fails after a change ends well with the start model, which the surface says and stays on", async () => {
  const surface = await roam.surfaceOn("other");
  const page = await follow(roam.server, roam.tom, surface.session);
  roam.answers["other"] = [inserts("one"), NO];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  assert.deepEqual(words(await page.hears("the end", isOver("a"))), ["done"]);
  assert.ok(page.heard.every((now) => !words(now).some((word) => word.startsWith("failed"))), "it was never told as failed");
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  assert.deepEqual(await surface.told(), [{ why: "failed", from: "other", to: "start" }]);
  await surface.ask("b");
  await surface.ends("b");
  assert.deepEqual(surface.asked().slice(4), ["start"]);
});

/** Exo puts a line at the end for the act `answers`, which it names. */
const insertsFor = (ref: string, answers: string): Answer => ({
  run: `const { revision } = await tools.${TOOLS}__read({}); return await tools.${TOOLS}__insert({ revision, answers: "${answers}", blocks: [{ ref: "${ref}", type: "text", value: { as: "plain" }, words: { "": "${ref}" } }] });`,
});
/** The act "a" at its second request, whose model has not answered; Tom's comment "b" has come in meanwhile, and Pi Roam has it. */
async function joinedAt(second: Promise<Answer>) {
  const surface = await roam.surfaceOn("other");
  const page = await follow(roam.server, roam.tom, surface.session);
  const from = roam.model.requests.length;
  roam.answers["other"] = [inserts("one"), second];
  await surface.ask("a");
  await eventually("the second request", () => surface.asked().length === 2);
  const client = await roam.server.client(roam.tom, context);
  const { comment } = await client.get(SurfaceActs, { session: surface.session }, context);
  assert.deepEqual(await comment({ cause: "b", page: "a page", message: "m", text: "And b?", on: { block: "first", thread: "t" } }, context), { ok: true });
  await eventually("b with Pi Roam", () => typeof storedAct(roam.server.dataDir, surface.session, "b")?.["acceptedAt"] === "number");
  return {
    ...surface, page,
    /** The acts in each request, in the order Exo reads them. */
    acts: () => roam.model.requests.slice(from).map(({ messages }) => messages.filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/<surface-act>\{"act":"([^"]+)"/g)].map(([, act]) => act)).join()),
    /** All that was ever told of how each act stands, once both have their end. */
    states: async () => {
      await page.hears("both ends", ({ causes }) => ["a", "b"].every((cause) => causes.some((one) => one.cause === cause && one.ended !== undefined)));
      const of = (cause: string) => [...new Set(page.heard.flatMap(({ causes }) => causes.filter((one) => one.cause === cause).map(inWord)))];
      return { a: of("a"), b: of("b") };
    },
    /** What Exo did for each act: the lines it put there and its comments. */
    responses: async () => {
      const { responses = [] } = await (await clientOf(roam.server, roam.tom, surface.session)).round();
      return responses.map(({ cause, blocks, comments }) => [cause, blocks.map(({ ref }) => ref), comments.map(({ text }) => text)]);
    },
  };
}

void it("roam-page-turns#acceptance-queued-pages: a comment that joins while the model fails goes on with the round, once, and each act has its own end and response", async () => {
  const { promise, resolve } = Promise.withResolvers<Answer>();
  const surface = await joinedAt(promise);
  roam.answers["start"] = [insertsFor("two", "b"), { run: `return await tools.${TOOLS}__reply({ thread: "t", text: "And b." });` }, insertsFor("three", "a")];
  resolve(NO);
  const { a, b } = await surface.states();
  assert.deepEqual([a.at(-1), b.at(-1)], ["done", "done"]);
  assert.ok([...a, ...b].every((state) => !state.startsWith("failed")), JSON.stringify({ a, b }));
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start", "start", "start"]);
  assert.deepEqual(surface.acts(), ["a", "a", "a,b", "a,b", "a,b", "a,b"]);
  assert.deepEqual(await surface.responses(), [["a", ["one", "three"], []], ["b", ["two"], ["And b."]]]);
  assert.deepEqual(await surface.told(), [{ why: "failed", from: "other", to: "start" }]);
});

void it("a comment that joins while the model is silent goes on with the round by one press, and words Exo ends with then are kept for that comment alone", async () => {
  const surface = await joinedAt(new Promise<Answer>(() => undefined));
  roam.answers["start"] = [{ say: "Outside, for b." }, { say: "Outside again, for b." }];
  const held = await surface.held();
  const silent = await silenceOf(surface, 2);
  assert.deepEqual(await held.goOn({ task: silent?.task ?? 0 }, context), { went: true });
  const { a, b } = await surface.states();
  assert.deepEqual([a.at(-1), b.at(-1)], ["done", "failed: undelivered"]);
  assert.deepEqual(surface.acts(), ["a", "a", "a,b", "a,b"]);
  assert.deepEqual((await surface.page.hears("the report", () => true)).undelivered.map(({ cause, text }) => [cause, text]), [["b", "Outside again, for b."]]);
  assert.deepEqual(await surface.told(), [{ why: "silent", from: "other", to: "start" }]);
});

void it("a surface that says which model it went on with is deleted while someone has it open, and nothing of it is left", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [{ refuse: "No such model." }];
  await surface.ask("a");
  await surface.ends("a");
  assert.equal((await surface.told()).length, 1);
  await removeSession(roam.server, surface.session);
  await gone(roam.server, surface.session, SENDING);
  assert.deepEqual(roam.server.errors, []);
});

void it("a deleted surface is no longer known as one whose model is silent", async () => {
  const { session } = await roam.surfaceOn("other");
  const isKnown = () => roam.server.host.root(async (ctx) => (await ctx.get(WayBack, {})).silent.value[session] !== undefined, context);
  await roam.server.host.root(async (ctx) => (await ctx.get(WayBack, {})).silence({ session, round: 1, task: 1, is: true }, ctx), context);
  assert.equal(await isKnown(), true);
  await removeSession(roam.server, session);
  await eventually("nothing known of its silence", async () => !(await isKnown()));
});

void it("a model that is no longer in the Pi's list leaves no surface without Exo", async () => {
  const surface = await roam.surfaceOn("other");
  await roam.offers("start");
  try {
    await offered("other", false);
    roam.answers["start"] = [inserts("one")];
    await surface.ask("a");
    assert.deepEqual(words(await surface.ends("a")), ["done"]);
    assert.deepEqual(surface.asked(), ["start", "start"]);
    assert.deepEqual(await surface.told(), [{ why: "failed", from: "other", to: "start" }]);
  } finally {
    await roam.offers("other", "start");
    await providerOf(roam.server, "other");
  }
});

for (const said of ["the link closed", "the host is closed"]) void it(`a request that the closing server cut goes on with the surface's own model, and nobody is told: ${said}`, async () => {
  const surface = await roam.surfaceOn("other");
  // Pi Roam's own words for it, which it gives as the request's failure.
  roam.answers["other"] = [inserts("one"), { refuse: said }, inserts("two")];
  await surface.ask("a");
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.deepEqual(surface.asked(), ["other", "other", "other", "other"]);
  assert.deepEqual([await surface.lines(), await surface.told()], [["one", "two"], []]);
});

void it("a start model that fails too is told as it always was, and is not tried a third time", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [NO];
  roam.answers["start"] = [NO];
  await surface.ask("a");
  assert.deepEqual(words(await surface.ends("a")), ["failed: broke"]);
  assert.deepEqual(surface.asked(), ["other", "start"]);
  roam.answers["start"] = [NO];
  await surface.ask("b");
  assert.deepEqual(words(await surface.ends("b")).at(-1), "failed: broke");
  assert.deepEqual(surface.asked(), ["other", "start", "start"]);
});

void it("a silent model is told, and one press of a person ends its request and goes on with the start model, once", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [inserts("one"), promise];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await silenceOf(surface, 2);
  assert.deepEqual({ from: silent?.from, to: silent?.to }, { from: "other", to: "start" });
  assert.deepEqual(surface.asked(), ["other", "other"]);
  const task = silent?.task ?? 0;
  assert.deepEqual((await Promise.all([held.goOn({ task }, context), held.goOn({ task }, context)])).map(({ went }) => went).sort(), [false, true]);
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  resolve({ say: "Too late." });
  assert.deepEqual(surface.asked(), ["other", "other", "start", "start"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  assert.deepEqual(await surface.told(), [{ why: "silent", from: "other", to: "start" }]);
  assert.deepEqual(await held.goOn({ task }, context), { went: false });
});

void it("a silent start model is tried again by a press, and one that begins to answer is silent no more", async () => {
  const surface = await roam.surfaceOn("start");
  const [first, second] = [Promise.withResolvers<Answer>(), Promise.withResolvers<Answer>()];
  roam.answers["start"] = [first.promise, second.promise];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await silenceOf(surface, 1);
  assert.equal(silent?.from, silent?.to);
  assert.deepEqual(await held.goOn({ task: silent?.task ?? 0 }, context), { went: true });
  await silenceOf(surface, 2, silent?.task);
  second.resolve(inserts("one"));
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  await surface.ends("a");
  assert.deepEqual(await surface.lines(), ["one"]);
  first.resolve({ say: "" });
});

void it("the tries Pi Roam makes by itself count as one silence", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [async () => { await pass(surface, 40); return { refuse: "Too busy.", status: 503 }; }, promise];
  const held = await surface.held();
  const heard: (number | undefined)[] = [];
  until(held.silent, (now) => { if (heard.at(-1) !== now?.task) heard.push(now?.task); return false; }, context).catch(() => undefined);
  await surface.ask("a");
  await eventually("the second try", () => surface.asked().length === 2);
  await pass(surface, 40);
  const silent = await until(held.silent, (now) => now !== null, within("the silence", context));
  resolve({ say: "" });
  await surface.ends("a");
  await until(held.silent, (now) => now === null, within("the end of the silence", context));
  assert.deepEqual(heard, [undefined, silent?.task, undefined].slice(heard[0] === undefined ? 0 : 1));
  assert.deepEqual(surface.asked(), ["other", "other"]);
});

/** Every silence that is told on the surface from now on. */
async function silences(surface: Awaited<ReturnType<typeof roam.surfaceOn>>) {
  const heard = new Set<unknown>();
  until((await surface.held()).silent, (now) => { if (now !== null) heard.add(now); return false; }, context).catch(() => undefined);
  return heard;
}
/** Moves the clock on, and leaves a silence that is wrongly told the time to be heard. However long that takes, it is no hour. */
const passUnheard = async (surface: Surface, minutes: number) => { await pass(surface, minutes); await sleep(200); };
/** A healthy model takes a while: less than a silence, though two such answers take longer than one. */
const after40 = (surface: Surface, answer: Answer) => async () => { await passUnheard(surface, 40); return answer; };

void it("a tool at work is no silent model, nor is the healthy request after it", async () => {
  const surface = await roam.surfaceOn("other");
  const page = await clientOf(roam.server, roam.tom, surface.session);
  // At work from its line "one" until the page has the line "go".
  const { run } = inserts("one") as { run: string };
  roam.answers["other"] = [
    { run: `await (async () => { ${run} })(); for (;;) if ((await tools.${TOOLS}__read({})).section.blocks.some(({ ref }) => ref === "go")) return 1;` },
    after40(surface, { say: "" }),
  ];
  const heard = await silences(surface);
  await surface.ask("a");
  await eventually("the tool at work", async () => (await surface.lines()).includes("one"));
  await passUnheard(surface, 90);
  assert.deepEqual(surface.asked(), ["other"], "the tool was at work for longer than a silence");
  assert.ok((await page.act(insert("go", plain, { "": "go" }))).ok);
  await surface.ends("a");
  assert.deepEqual(surface.asked(), ["other", "other"]);
  assert.deepEqual([...heard], []);
});

void it("a turn of many short steps that takes longer than a silence is no silent model", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [...Array.from({ length: 6 }, () => after40(surface, { run: "return 1;" })), after40(surface, { say: "" })];
  const heard = await silences(surface);
  await surface.ask("a");
  await surface.ends("a");
  assert.equal(surface.asked().length, 7);
  assert.deepEqual([...heard], []);
});

void it("a silent start model that a surface has think at its own level is tried again at that level", async () => {
  const surface = await roam.surfaceOn("start", "low");
  roam.answers["start"] = [new Promise<Answer>(() => undefined), inserts("one")];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await silenceOf(surface, 1);
  assert.equal(silent?.from, silent?.to);
  assert.deepEqual(await held.goOn({ task: silent?.task ?? 0 }, context), { went: true });
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.deepEqual([surface.asked(), surface.thinking()], [["start", "start", "start"], ["low", "low", "low"]]);
});

void it("a start model that is no longer offered is not what a silent one goes on with: the surface's own is tried again", async () => {
  await roam.offers("other");
  try {
    await offered("start", false);
    const surface = await roam.surfaceOn("other");
    roam.answers["other"] = [new Promise<Answer>(() => undefined), inserts("one")];
    await surface.ask("a");
    const held = await surface.held();
    const silent = await silenceOf(surface, 1);
    assert.deepEqual([silent?.from, silent?.to], ["other", "other"]);
    assert.deepEqual(await held.goOn({ task: silent?.task ?? 0 }, context), { went: true });
    assert.deepEqual(words(await surface.ends("a")), ["done"]);
    assert.deepEqual(surface.asked(), ["other", "other", "other"]);
  } finally {
    await roam.offers("other", "start");
    await offered("start", true);
  }
});

void it("a person who stops Exo and one who presses the button at the same moment end the request once, and the act has one end", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [new Promise<Answer>(() => undefined)];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await silenceOf(surface, 1);
  const stop = () => roam.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
  const [{ went }] = await Promise.all([held.goOn({ task: silent?.task ?? 0 }, context), stop()]);
  const end = words(await surface.ends("a"));
  // Stopped after it went on, it is stopped all the same.
  assert.ok(end.length === 1 && (went ? ["nothing to add", "stopped"] : ["stopped"]).includes(end[0] ?? ""), JSON.stringify({ went, end }));
  if (!went) assert.deepEqual([surface.asked(), await surface.told()], [["other"], []]);
});

void it("a server that stops between the end of a silent request and going on goes on with it at its next start, once", async () => {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [inserts("one"), new Promise<Answer>(() => undefined)];
  // The worker of the server that stops may take an answer with it, so the next has it too.
  const two = { run: `const { revision, section } = await tools.${TOOLS}__read({}); return section.blocks.some(({ ref }) => ref === "two") || await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "two", type: "text", value: { as: "plain" }, words: { "": "two" } }] });` };
  roam.answers["start"] = [two, two, two];
  await surface.ask("a");
  const held = await surface.held();
  const silent = await silenceOf(surface, 2);
  const before = roam.model.givenUp();
  held.goOn({ task: silent?.task ?? 0 }, context).catch(() => undefined);
  await eventually("the request to be given up", () => roam.model.givenUp() > before);
  await roam.restart();
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  await until((await surface.held()).lines, (lines) => lines.length > 0, within("the line", context));
  assert.deepEqual(await surface.told(), [{ why: "silent", from: "other", to: "start" }]);
});

/** A silent surface on which a server died between the row of a person's press and the end of the request; it runs again, and the model is silent still. */
async function diedOnPress(next: Promise<Answer>) {
  const surface = await roam.surfaceOn("other");
  roam.answers["other"] = [new Promise<Answer>(() => undefined), next];
  await surface.ask("a");
  const { task = 0 } = (await silenceOf(surface, 1)) ?? {};
  // A worker that stands still ends no request: the press has its row and nothing more.
  const now = (await roam.server.workers(context))[surface.session];
  assert.ok(now?.status === "running");
  process.kill(now.pid, "SIGSTOP");
  (await surface.held()).goOn({ task }, context).catch(() => undefined);
  const isKept = () => storedRows(roam.server.dataDir, surface.session).has(`lines model ${String(task)}`);
  await eventually("the row of the press", isKept);
  process.kill(now.pid, "SIGKILL");
  await roam.restart();
  return { surface, isKept, again: await until((await surface.held()).silent, (now) => now !== null, within("the silence", context)) };
}

void it("a server that stops between a press and the end of the silent request leaves a button that works", async () => {
  const { surface, again } = await diedOnPress(new Promise(() => undefined));
  assert.deepEqual([again?.from, again?.to], ["other", "start"]);
  assert.deepEqual(await (await surface.held()).goOn({ task: again?.task ?? 0 }, context), { went: true });
  await surface.ends("a");
  assert.deepEqual(await surface.told(), [{ why: "silent", from: "other", to: "start" }]);
});

void it("a person's Stop after such a death stays a Stop", async () => {
  const { surface, isKept } = await diedOnPress(new Promise(() => undefined));
  await roam.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
  assert.deepEqual(words(await surface.ends("a")), ["stopped"]);
  // The other model may be asked anew or not: a Stop can come while the view of the surface is made for it.
  assert.deepEqual([surface.asked().includes("start"), await surface.told(), isKept()], [false, [], false]);
});

void it("a request that failed on a surface without a model, whose server of an earlier build stopped before it gave it the first by name, goes on with none", async () => {
  // Only its failure counts here, and that of the start model is final.
  const surface = await roam.surfaceOn("start");
  const answer = Promise.withResolvers<Answer>();
  roam.answers["start"] = [answer.promise];
  await surface.ask("a");
  const { task = 0 } = (await silenceOf(surface, 1)) ?? {};
  answer.resolve(NO);
  const failed = words(await surface.ends("a"));
  const line = `model ${String(task)}`;
  putLine(roam.server.dataDir, surface.session, line, { do: "wentOn", why: "changing", round: 1, task, from: "", to: { provider: await providerOf(roam.server, "other"), model: "other", thinking: "medium" } });
  await roam.restart();
  await eventually("the row to be settled", () => !storedRows(roam.server.dataDir, surface.session).has(`lines ${line}`));
  await sleep(2_000);
  assert.deepEqual([failed, words(await surface.ends("a")), surface.asked(), await surface.told()], [["failed: broke"], ["failed: broke"], ["start"], []]);
  await surface.ask("b");
  await surface.ends("b");
  assert.equal(surface.asked().at(-1), "start", "its model is as it was");
});

void it("after such a death a turn that is answered leaves nothing open, and later starts leave the surface its model", async () => {
  const answer = Promise.withResolvers<Answer>();
  const { surface, isKept } = await diedOnPress(answer.promise);
  answer.resolve(inserts("one"));
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.equal(isKept(), false);
  await roam.restart();
  await roam.restart();
  await surface.ask("b");
  await surface.ends("b");
  assert.deepEqual([surface.asked().at(-1), await surface.told()], ["other", []]);
});

void it("a turn whose worker dies as its model fails goes on all the same, and what the surface says outlives a restart until it is hidden", async () => {
  const surface = await roam.surfaceOn("other");
  const { promise, resolve } = Promise.withResolvers<Answer>();
  roam.answers["other"] = [inserts("one"), promise, NO, NO];
  roam.answers["start"] = [inserts("two")];
  await surface.ask("a");
  await eventually("the second request", () => surface.asked().length === 2);
  resolve(NO);
  const now = (await roam.server.workers(context))[surface.session];
  assert.ok(now?.status === "running");
  process.kill(now.pid, "SIGKILL");
  assert.deepEqual(words(await surface.ends("a")), ["done"]);
  assert.deepEqual(await surface.lines(), ["one", "two"]);
  await roam.restart();
  const held = await surface.held();
  const [line] = await until(held.lines, (lines) => lines.length > 0, within("the line", context));
  assert.deepEqual(line, { id: line?.id, do: "wentOn", why: "failed", from: "other", to: "start" });
  await held.hide({ id: line.id }, context);
  await until(held.lines, (lines) => lines.length === 0, within("the line to go", context));
});
