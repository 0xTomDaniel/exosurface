// roam-page-turns#acceptance-final-late: what a helper of Exo's reports once the turn that sent it is over belongs to the acts of
// that turn. Real session workers and helpers on Pi Roam's offline test server; only the model is scripted, one request at a time.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { SurfaceReport } from "../contract.ts";
import { mainOf, TOOLS } from "../demo/estimate.ts";
import { follow } from "../demo/report-follower.ts";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { Answer } from "../demo/scripted-model.ts";
import { thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { moving } from "./support/roam-window.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { commenter } from "./comments/screen.ts";
import { personAt } from "./support.ts";
import { changes, ends, exoInSteps, type Kind, reads, replies } from "./exo-steps.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(() => exo.close());

type Surface = Awaited<ReturnType<typeof exo.surface>>;
type Step = Awaited<ReturnType<Surface["step"]>>;
const TASK = "HELPERTASK";
const sends = (name: string, then = "return {};"): Answer => ({ run: `await tools.pi__subagents__tools__spawn({ name: "${name}", task: "${TASK} ${name}" }); ${then}` });
const CORRECTION = "Not answered yet: ";
const UNASKED = "Nobody asked for an answer in this turn";
const isHelpers = (step: Step) => step.acts.length === 0 && step.words.some((words) => words.includes(TASK) && !words.includes("<sender kind=\"subagent\""));
/** What Exo was sent back with, in all it holds. */
const sentBack = (step: Step) => step.words.filter((words) => words.includes(CORRECTION) || words.includes(UNASKED));
/** The threads and blocks a correction says are not answered. */
const named = (step: Step): unknown => {
  const last = step.words.at(-1) ?? "";
  assert.ok(last.includes(CORRECTION), last);
  return JSON.parse(last.slice(last.indexOf(CORRECTION) + CORRECTION.length));
};
const left = async ({ report }: Surface) => (await report.hears("the report", () => true)).undelivered.map(({ cause, text }) => [cause, text]);
const rests = ({ report }: Surface) => report.hears("Exo at rest", ({ working, helpers = [] }) => !working && helpers.every(({ failed }) => failed !== undefined));
const isAskedNoMore = (surface: Surface) => assert.rejects(surface.step(1_500), /Exo's model is asked again/);

/** Exo answers `step` by sending a helper, which works, and has the next request of its own. */
async function helped(surface: Surface, step: Step, name = "scout"): Promise<{ readonly helper: Step; readonly own: Step }> {
  step.answer(sends(name));
  const both = [await surface.step(), await surface.step()];
  const helper = both.find(isHelpers), own = both.find((one) => !isHelpers(one));
  assert.ok(helper && own);
  return { helper, own };
}
/** The turn of one act is over, with an answer that is not the last word; its helper works. */
async function waits(surface: Surface, kind: Kind, cause: string, name?: string): Promise<Step> {
  await surface.act(kind, cause);
  const { helper, own } = await helped(surface, await surface.step(), name);
  if (kind === "comment") {
    own.answer(replies(`t ${cause}`, "I am having it looked up."));
    (await surface.step()).answer(ends);
  } else own.answer(ends);
  await surface.ended(cause);
  return helper;
}

for (const [kind, reports] of [["comment", { refuse: "out of order" }], ["comment", { say: "At ten." }], ["request", { refuse: "out of order" }], ["press", { say: "At ten." }]] as const)
  void it(`a ${kind}, its turn over, and its helper ${"say" in reports ? "reports" : "fails"}: Exo's words are sent back once, and kept for it when they stay outside`, async () => {
    const surface = await exo.surface();
    const helper = await waits(surface, kind, "ask");
    helper.answer(reports);
    (await surface.step()).answer({ say: "Late words." });
    const again = await surface.step();
    assert.equal(sentBack(again).length, 1);
    assert.deepEqual((named(again) as { kind: string }[]).map((one) => one.kind), [kind]);
    again.answer({ say: "Late words, again." });
    await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
    await isAskedNoMore(surface);
    assert.deepEqual([surface.states(), await left(surface)], [{ ask: "failed: undelivered" }, [["ask", "Late words, again."]]]);
  });

void it("sent back, Exo changes the surface for the request: that is its answer, and nothing is left", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "request", "ask");
  helper.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  (await surface.step()).answer(changes("tram", "one", "at ten"));
  (await surface.step()).answer(ends);
  await rests(surface);
  assert.deepEqual([(await surface.page.read()).blocks.find(({ ref }) => ref === "tram")?.words[""], await left(surface)], ["tram at ten", []]);
});

/** A comment whose turn sent two helpers and is over. */
async function twoHelpers(surface: Surface): Promise<readonly [Step, Step]> {
  await surface.act("comment", "ask");
  const one = await helped(surface, await surface.step(), "first");
  const two = await helped(surface, one.own, "second");
  two.own.answer(ends);
  await surface.ended("ask");
  return [one.helper, two.helper];
}
void it("two helpers of one comment report in turns of their own, and both answers stay outside: both are kept, the older first, also for who opens the surface later", async () => {
  const surface = await exo.surface();
  for (const [at, helper] of (await twoHelpers(surface)).entries()) {
    helper.answer({ say: "Done." });
    for (const words of ["Outside.", `Answer ${String(at)}.`]) (await surface.step()).answer({ say: words });
    await surface.report.hears("it kept", ({ working, undelivered }) => !working && undelivered.some(({ text }) => text.endsWith(`Answer ${String(at)}.`)));
  }
  await rests(surface);
  const both = [["ask", "Answer 0.\n\nAnswer 1."]];
  assert.deepEqual(await left(surface), both);
  const { undelivered } = await (await follow(exo.server, exo.ann, surface.session)).hears("the report", () => true);
  assert.deepEqual(undelivered.map(({ cause, text }) => [cause, text]), both);
});

void it("words of a late turn that were kept stay when a later report is answered in the comment: that answers its own report alone", async () => {
  const surface = await exo.surface();
  const [first, second] = await twoHelpers(surface);
  first.answer({ refuse: "out of order" });
  for (const words of ["Outside.", "Outside again."]) (await surface.step()).answer({ say: words });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  second.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  (await surface.step()).answer(replies("t ask", "It opens at ten."));
  (await surface.step()).answer(ends);
  await rests(surface);
  await isAskedNoMore(surface);
  assert.deepEqual([surface.states(), await left(surface)], [{ ask: "failed: undelivered" }, [["ask", "Outside again."]]]);
});

void it("the newest comment in the thread has words of its own outside: late words of an older one are put behind them", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  await surface.reply("newer", "t ask");
  for (const words of ["Outside.", "Its own."]) (await surface.step()).answer({ say: words });
  await surface.ended("newer");
  helper.answer({ refuse: "out of order" });
  for (const words of ["Outside.", "Late words."]) (await surface.step()).answer({ say: words });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.some(({ text }) => text.endsWith("Late words.")));
  await rests(surface);
  assert.deepEqual(await left(surface), [["newer", "Its own.\n\nLate words."]]);
});

/** A comment that Exo answered outside the surface alone, whose helper still works, is asked again. */
async function askedAgain(surface: Surface): Promise<{ readonly helper: Step; readonly step: Step }> {
  await surface.act("comment", "ask");
  const { helper, own } = await helped(surface, await surface.step());
  own.answer({ say: "Old words." });
  (await surface.step()).answer({ say: "Old words." });
  await surface.ended("ask");
  assert.deepEqual(await left(surface), [["ask", "Old words."]]);
  assert.equal((await surface.again("ask", "t ask", "Other words")).ok, false);
  assert.deepEqual(await left(surface), [["ask", "Old words."]], "a try again that is refused changes nothing");
  assert.deepEqual(await surface.again("ask", "t ask"), { ok: true });
  const step = await surface.step();
  assert.deepEqual(await left(surface), [], "it takes the place of the words");
  return { helper, step };
}
/** What the report has of these acts now. */
const listedIn = async ({ report }: Surface) => (await report.hears("the report", () => true)).causes.map(({ cause, state }) => [cause, typeof state === "string" ? state : state.failed]);

for (const [how, answer, at, listed] of [
  ["was answered", replies("t ask", "Soon."), "ask+", [["ask+", "undelivered"]]],
  ["failed", { refuse: "out of order" }, "ask", [["ask", "undelivered"], ["ask+", "broke"]]],
] as const)
  void it(`asked again in the thread, which ${how}: late words of the first act are kept once, without those of before`, async () => {
    const surface = await exo.surface();
    const { helper, step } = await askedAgain(surface);
    step.answer(answer);
    if (at === "ask+") (await surface.step()).answer(ends);
    await surface.ended("ask+");
    helper.answer({ say: "At ten." });
    for (const words of ["Outside.", "Late words."]) (await surface.step()).answer({ say: words });
    await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.length > 0);
    await isAskedNoMore(surface);
    assert.deepEqual([await left(surface), await listedIn(surface)], [[[at, "Late words."]], listed]);
  });

for (const isAnswered of [false, true])
  void it(`the report comes while Exo is at the try again, which it ${isAnswered ? "has answered before" : "answers outside too"}: the words are kept once`, async () => {
    const surface = await exo.surface();
    const { helper, step } = await askedAgain(surface);
    helper.answer({ say: "At ten." });
    await surface.report.hears("no helper at work", ({ helpers = [] }) => helpers.length === 0);
    step.answer(isAnswered ? replies("t ask", "Soon.") : reads);
    const both = await surface.step();
    assert.ok(both.words.join("\n").includes("At ten."), "one turn has both");
    both.answer({ say: "Outside." });
    (await surface.step()).answer({ say: "Late words." });
    await surface.ended("ask+");
    await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.length > 0);
    await isAskedNoMore(surface);
    assert.deepEqual(await left(surface), [[isAnswered ? "ask" : "ask+", "Late words."]]);
  });

void it("asked again while Exo is at the report, whose words end that turn: they are kept, and stay when the try again is answered", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "ask");
  const { helper, own } = await helped(surface, await surface.step());
  for (const step of [own, undefined]) (step ?? await surface.step()).answer({ say: "Old words." });
  await surface.ended("ask");
  helper.answer({ say: "At ten." });
  const late = await surface.step();
  assert.deepEqual(await surface.again("ask", "t ask"), { ok: true });
  late.answer({ say: "Late words." });
  const step = await surface.step();
  assert.deepEqual(await left(surface), [["ask", "Late words."]]);
  step.answer(replies("t ask", "Soon."));
  (await surface.step()).answer(ends);
  assert.equal((await surface.ended("ask+"))["ask+"], "answered");
  await rests(surface);
  assert.deepEqual(await left(surface), [["ask", "Late words."]]);
});

void it("a try again of a newer comment leaves the words of an older one that it does not repeat", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "ask");
  for (let times = 2; times > 0; times--) (await surface.step()).answer({ say: "Old words." });
  await surface.ended("ask");
  await surface.reply("newer", "t ask");
  (await surface.step()).answer({ refuse: "out of order" });
  await surface.ended("newer");
  assert.deepEqual(await surface.again("newer", "t ask"), { ok: true });
  (await surface.step()).answer(replies("t ask", "At six."));
  (await surface.step()).answer(ends);
  await surface.ended("newer+");
  assert.deepEqual(await left(surface), [["ask", "Old words."]]);
});

void it("two comments of a person in one thread and one turn: words outside for both are kept with the newer alone", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "ask");
  const step = await surface.step();
  await surface.reply("newer", "t ask");
  step.answer(reads);
  for (let times = 2; times > 0; times--) (await surface.step()).answer({ say: "For both." });
  await surface.ended("ask", "newer");
  assert.deepEqual(await left(surface), [["newer", "For both."]]);
});

/** Ann stops Exo in its chat. */
const stops = (surface: Surface) => exo.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
void it("the person stopped the request that sent the helper: it stays stopped, and Exo's late words go back once as unasked and are not kept", async () => {
  const surface = await exo.surface();
  await surface.act("request", "ask");
  const { helper } = await helped(surface, await surface.step());
  await stops(surface);
  assert.deepEqual(await surface.ended("ask"), { ask: "stopped" });
  helper.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  const again = await surface.step();
  assert.match(again.words.at(-1) ?? "", new RegExp(UNASKED));
  again.answer({ say: "It opens at ten." });
  await rests(surface);
  await isAskedNoMore(surface);
  assert.deepEqual([surface.states(), await left(surface)], [{ ask: "stopped" }, []]);
});

void it("the person stopped a newer comment in the thread: it stays stopped, and the late words are kept for the one that asked for them", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  await surface.reply("newer", "t ask");
  await surface.step();
  await stops(surface);
  assert.equal((await surface.ended("newer"))["newer"], "stopped");
  helper.answer({ say: "At ten." });
  for (const words of ["Outside.", "Late words."]) (await surface.step()).answer({ say: words });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  await rests(surface);
  assert.deepEqual([surface.states()["newer"], await left(surface)], ["stopped", [["ask", "Late words."]]]);
});

void it("what Exo did last, which a person can take back, is what the report's turn did, without what the request's own turn did before", async () => {
  const surface = await exo.surface();
  await surface.act("request", "ask");
  const { helper, own } = await helped(surface, await surface.step());
  own.answer(changes("museum", "one", "two"));
  (await surface.step()).answer({ run: `return await tools.${TOOLS}__comment({ ref: "dinner", text: "Is this late?" });` });
  (await surface.step()).answer(ends);
  await surface.ended("ask");
  const did = async () => {
    const told = await surface.document.round(context);
    assert.ok("rounds" in told);
    const { rounds, blocks, comments } = told;
    return [rounds.length, blocks.map(({ ref }) => ref), comments.map(({ text }) => text)];
  };
  assert.deepEqual(await did(), [1, ["museum"], ["Is this late?"]]);
  helper.answer({ say: "At ten." });
  (await surface.step()).answer(changes("tram", "one", "at ten"));
  (await surface.step()).answer(ends);
  await rests(surface);
  assert.deepEqual(await did(), [1, ["tram"], []]);
});

void it("a helper sent in a look at a finished edit: Exo's words go back once as unasked, and nothing is kept", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "look", "edit");
  const ended = surface.states();
  helper.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  const again = await surface.step();
  assert.match(again.words.at(-1) ?? "", new RegExp(UNASKED));
  again.answer({ say: "It opens at ten." });
  await rests(surface);
  await isAskedNoMore(surface);
  assert.deepEqual([surface.states(), await left(surface)], [ended, []]);
});

void it("two reports in one turn, one for a request and one for a look: asked, for the request alone", async () => {
  const surface = await exo.surface();
  const forEdit = await waits(surface, "look", "edit", "guide");
  const forRequest = await waits(surface, "request", "ask", "scout");
  forEdit.answer({ say: "By tram." });
  const own = await surface.step();
  forRequest.answer({ say: "At ten." });
  await surface.report.hears("no helper at work", ({ helpers = [] }) => helpers.length === 0);
  own.answer(reads);
  const both = await surface.step();
  assert.ok(["By tram.", "At ten."].every((words) => both.words.join("\n").includes(words)), "one turn has both");
  both.answer({ say: "By tram, at ten." });
  const again = await surface.step();
  assert.deepEqual(named(again), [{ kind: "request", ref: "tram" }]);
  again.answer({ say: "By tram, at ten." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  assert.deepEqual(await left(surface), [["ask", "By tram, at ten."]]);
});

/** Two comments in one turn, which sends a helper; Exo answers the first alone. */
async function twoComments(surface: Surface): Promise<Step> {
  await surface.act("comment", "one");
  const first = await surface.step();
  await surface.act("comment", "two");
  first.answer(reads);
  const { helper, own } = await helped(surface, await surface.step());
  assert.deepEqual(own.acts, ["one", "two"]);
  own.answer(replies("t one", "I am having it looked up."));
  (await surface.step()).answer(ends);
  await surface.ended("one", "two");
  return helper;
}
void it("several comments sent the helper: words outside go back, and stay, for the one without an answer alone", async () => {
  const surface = await exo.surface();
  const helper = await twoComments(surface);
  helper.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  const again = await surface.step();
  assert.deepEqual((named(again) as { thread: string }[]).map(({ thread }) => thread), ["t two"]);
  again.answer({ say: "It opens at ten." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  await rests(surface);
  assert.deepEqual([surface.states()["one"], await left(surface)], ["answered", [["two", "It opens at ten."]]]);
});
void it("several comments sent the helper: an answer in any of them settles its report for all", async () => {
  const surface = await exo.surface();
  const helper = await twoComments(surface);
  helper.answer({ say: "At ten." });
  (await surface.step()).answer(replies("t one", "It opens at ten."));
  (await surface.step()).answer({ say: "Done." });
  await rests(surface);
  await isAskedNoMore(surface);
  assert.deepEqual([surface.states()["one"], await left(surface)], ["answered", []]);
});

/** Kills the worker of Exo's turn at its open request, `times` in all, which Pi Roam starts again. Once, the turn goes on by itself; three times, it breaks, and Exo says nothing of its end. */
async function isKilled(surface: Surface, times: number): Promise<void> {
  for (let left = times; left > 0; left--) {
    const now = (await exo.server.workers(context))[surface.session];
    assert.ok(now?.status === "running", "its worker runs");
    process.kill(now.pid, "SIGKILL");
    if (left > 1) await surface.step();
  }
}
for (const [how, isWaiting, isAgain] of [
  ["as its worker was killed", false, false],
  ["as its worker was killed, and is tried again before the report", false, true],
  ["as its worker was killed, with Bob's waiting behind it", true, false],
  ["at the model", false, false],
] as const)
  void it(`Ann's comment broke ${how}; Bob's sent a helper and was answered: what Exo says late to the report is Bob's`, async () => {
    const surface = await exo.surface();
    const bob = await commenter(exo.server, surface.session, await personAt(exo.server, "Bob"));
    const asks = () => bob.add("his", "tram", "When does it go?");
    await surface.act("comment", "ask");
    const hers = await surface.step();
    if (isWaiting) await asks();
    if (how === "at the model") hers.answer({ refuse: "out of order" });
    else await isKilled(surface, 3);
    assert.equal((await surface.ended("ask"))["ask"], "failed: broke");
    if (!isWaiting) {
      // dispatch.ts stops the broken turn at the worker's last start, and what comes in just then is stopped with it. It lets the worker go after that.
      for (const over = Date.now() + 20_000; how !== "at the model" && (await exo.server.workers(context))[surface.session] !== undefined;) {
        assert.ok(Date.now() < over, "the worker is let go");
        await sleep(20);
      }
      await asks();
    }
    const { helper, own } = await helped(surface, await surface.step());
    own.answer(replies("t-his", "I am having it looked up."));
    (await surface.step()).answer(ends);
    await surface.ended("his");
    if (isAgain) {
      assert.deepEqual(await surface.again("ask", "t ask"), { ok: true });
      (await surface.step()).answer(replies("t ask", "Soon."));
      (await surface.step()).answer(ends);
      await surface.ended("ask+");
    }
    helper.answer({ say: "At ten." });
    for (const words of ["Outside.", "It goes at ten."]) (await surface.step()).answer({ say: words });
    await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.length > 0);
    assert.deepEqual(await left(surface), [["his", "It goes at ten."]]);
  });

/** Pi Roam has kept a part of the message that Exo writes. */
const hasPart = async (surface: Surface) => (await exo.server.client(exo.ann, context)).root(async (ctx) => {
  const { view } = withTicks(await mainOf(surface.session, ctx), "read") ?? assert.fail("she may not read there");
  await until(view, (now) => JSON.stringify((now as ConversationView | null)?.docs["pi.live"]?.["generation"] ?? null).includes("Let me see."), within("a part of the message", ctx));
}, context);
for (const [when, isIn, isWriting] of [
  ["once Bob's had come into it", true, false],
  ["once Bob's had come into it, as Exo wrote", true, true],
  ["before Bob's came into it, as Exo wrote", false, true],
] as const)
  void it(`the worker was killed in the turn of Ann's comment ${when}, and the turn went on: a report of its helper is for both`, async () => {
    const surface = await exo.surface();
    const bob = await commenter(exo.server, surface.session, await personAt(exo.server, "Bob"));
    await surface.act("comment", "ask");
    let step = await surface.step();
    const isCut = async () => {
      if (isWriting) { step.answer({ writes: "Let me see. ", rest: new Promise<never>(() => undefined) }); await hasPart(surface); }
      await isKilled(surface, 1);
      step = await surface.step();
    };
    if (!isIn) await isCut();
    await bob.add("his", "tram", "When does it go?");
    step.answer(reads);
    step = await surface.step();
    assert.deepEqual(step.acts, ["ask", "his"]);
    if (isIn) await isCut();
    const { helper, own } = await helped(surface, step);
    own.answer(replies("t-his", "I am having it looked up."));
    (await surface.step()).answer(ends);
    await surface.ended("ask", "his");
    helper.answer({ say: "At ten." });
    (await surface.step()).answer({ say: "Outside." });
    const again = await surface.step();
    assert.deepEqual((named(again) as { thread: string }[]).map(({ thread }) => thread), ["t ask"], "for Ann's, which has no answer");
    again.answer(replies("t-his", "It goes at ten."));
    (await surface.step()).answer(ends);
    await rests(surface);
    assert.deepEqual(await left(surface), [], "an answer to Bob's is one to the same report");
  });

for (const [how, run] of [
  ["sent a message to the helper of Ann's", `await tools.pi__subagents__tools__send({ to: "scout", message: "${TASK} again" });`],
  ["put the helper of Ann's away and began another of its name", `await tools.pi__subagents__tools__stop({ name: "scout", archive: true }); await tools.pi__subagents__tools__spawn({ name: "scout", task: "${TASK} anew" });`],
] as const)
  void it(`Bob's comment ${how}: what Exo says late to its report is Bob's`, async () => {
    const surface = await exo.surface();
    const first = await waits(surface, "comment", "ask");
    const isSent = how.startsWith("sent");
    if (isSent) {
      first.answer({ say: "At ten." });
      (await surface.step()).answer(replies("t ask", "It opens at ten."));
      (await surface.step()).answer(ends);
      await rests(surface);
    }
    await (await commenter(exo.server, surface.session, await personAt(exo.server, "Bob"))).add("his", "tram", "When does it go?");
    (await surface.step()).answer({ run: `${run} return {};` });
    const both = [await surface.step(), await surface.step()];
    const helper = both.find(isHelpers), own = both.find((one) => !isHelpers(one));
    assert.ok(helper && own);
    assert.ok(helper.words.some((words) => words.endsWith(`${TASK} ${isSent ? "again" : "anew"}`)));
    own.answer(replies("t-his", "I am having it looked up."));
    (await surface.step()).answer(ends);
    await surface.ended("his");
    // Of one that was put away nothing is heard any more.
    if (!isSent) first.answer({ say: "At nine." });
    helper.answer({ say: "At ten." });
    const late = await surface.step();
    assert.equal(late.words.join("\n").includes("At nine."), false);
    late.answer({ say: "Outside." });
    (await surface.step()).answer({ say: "It goes at ten." });
    await surface.report.hears("them kept", ({ working, undelivered }) => !working && undelivered.length > 0);
    assert.deepEqual(await left(surface), [["his", "It goes at ten."]]);
  });

void it("a newer comment in the thread was answered in between: the late words stand with it, where its person reads", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  await surface.reply("newer", "t ask");
  (await surface.step()).answer(replies("t ask", "Soon."));
  (await surface.step()).answer(ends);
  await surface.ended("newer");
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  (await surface.step()).answer({ say: "I do not know." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  await rests(surface);
  assert.deepEqual([surface.states()["newer"], await left(surface)], ["failed: undelivered", [["newer", "I do not know."]]]);
});

void it("a newer comment in the thread failed in between: it goes on saying so, and the late words are kept for the one that asked for them", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  await surface.reply("newer", "t ask");
  (await surface.step()).answer({ refuse: "out of order" });
  assert.equal((await surface.ended("newer"))["newer"], "failed: broke");
  helper.answer({ say: "At ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  (await surface.step()).answer({ say: "It opens at ten." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  await rests(surface);
  assert.deepEqual([surface.states()["newer"], await left(surface)], ["failed: broke", [["ask", "It opens at ten."]]]);
});

void it("the comment's block was removed in between: the words wait as for any answer", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  assert.ok((await surface.page.act({ do: "remove", ref: "lunch" })).ok);
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  (await surface.step()).answer({ say: "I do not know." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  assert.deepEqual(await left(surface), [["ask", "I do not know."]]);
});

void it("the thread was resolved in between: the words wait as for any answer, and open it for nobody", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "ask");
  const { helper, own } = await helped(surface, await surface.step());
  own.answer({ run: `return await tools.${TOOLS}__resolve({ thread: "t ask", resolved: true });` });
  (await surface.step()).answer(ends);
  await surface.ended("ask");
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  (await surface.step()).answer({ say: "I do not know." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  const { resolved } = await (await exo.server.client(exo.ann, context)).get(SurfaceThreads, { session: surface.session }, context);
  assert.deepEqual((await until(resolved, () => true, context)).map(({ thread }) => thread), ["t ask"]);
  assert.deepEqual(await left(surface), [["ask", "I do not know."]]);
});

void it("the surface is archived, as in Trash, while the helper works: Exo is asked nothing there; it is back, and with the next act the helper goes on and its report goes to the comment as ever", async () => {
  const surface = await exo.surface();
  await waits(surface, "comment", "ask");
  const { pi } = await thingsStore(exo.server.host, context);
  const isArchived = (archived: boolean) => moving(exo.server, exo.ann, pi, (move, ctx) => move.archiveWorkspace({ workspace: surface.session, archived }, ctx));
  await isArchived(true);
  await isAskedNoMore(surface);
  await isArchived(false);
  const report = await follow(exo.server, exo.ann, surface.session);
  // Pi Roam closed the session with the helper's request, and asks it anew once something happens there.
  await surface.act("request", "later");
  const both = [await surface.step(), await surface.step()];
  const helper = both.find(isHelpers), own = both.find((step) => !isHelpers(step));
  assert.ok(helper && own);
  own.answer(ends);
  await report.hears("the end of the later one", ({ causes }) => causes.some(({ cause, ended }) => cause === "later" && ended !== undefined));
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  (await surface.step()).answer({ say: "I do not know." });
  const { undelivered } = await report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  assert.deepEqual(undelivered.map(({ cause, text }) => [cause, text]), [["ask", "I do not know."]]);
});

void it("who asked may not read the surface any more as the helper reports: the late words do not reach them, and those who may read have them", async () => {
  const surface = await exo.surface();
  // The workers killed in the tests before left theirs.
  const earlier = exo.server.errors.length;
  const bob = await personAt(exo.server, "Bob");
  await (await commenter(exo.server, surface.session, bob)).add("ask", "lunch", "When does it open?");
  const { helper, own } = await helped(surface, await surface.step());
  own.answer(replies("t-ask", "I am having it looked up."));
  (await surface.step()).answer(ends);
  await surface.ended("ask");
  const his = await follow(exo.server, bob, surface.session);
  await his.hears("the answer", ({ causes }) => causes.some(({ ended }) => ended !== undefined));
  const by = { kind: "person", person: exo.ann.person } as const;
  await (await thingsStore(exo.server.host, context)).setRole({ workspace: surface.session, party: { kind: "person", person: bob.person }, role: "none", source: by, by }, context);
  const reads = async () => (await exo.server.client(bob, context)).get(SurfaceReport, { session: surface.session }, context);
  await assert.rejects(reads(), /no access/);
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  (await surface.step()).answer({ say: "I do not know." });
  await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
  await rests(surface);
  assert.deepEqual(await left(surface), [["ask", "I do not know."]]);
  assert.deepEqual(his.heard.flatMap(({ undelivered }) => undelivered), []);
  await assert.rejects(reads(), /no access/);
  // Exo goes on for the others.
  await surface.act("request", "later");
  (await surface.step()).answer(ends);
  await surface.ended("later");
  assert.deepEqual(exo.server.errors.slice(earlier), []);
});

void it("over a restart between the words and their correction they are sent back once, and paused Exo comes to rest", async () => {
  const surface = await exo.surface();
  const helper = await waits(surface, "comment", "ask");
  assert.deepEqual(await surface.pause(true), { ok: true });
  helper.answer({ refuse: "out of order" });
  (await surface.step()).answer({ say: "I do not know." });
  assert.equal(sentBack(await surface.step()).length, 1);
  await exo.restart();
  const again = await surface.step();
  assert.equal(sentBack(again).length, 1);
  again.answer({ say: "I do not know." });
  const report = await follow(exo.server, exo.ann, surface.session);
  const now = await report.hears("the pause", ({ working, paused, undelivered }) => paused && !working && undelivered.length > 0);
  assert.deepEqual(now.undelivered.map(({ cause, text }) => [cause, text]), [["ask", "I do not know."]]);
  await isAskedNoMore(surface);
});

void it("a turn with no act behind it, as the script that sent the helper was stopped and keeps no calls: Exo's words go back once as unasked, and nothing is kept", async () => {
  const surface = await exo.surface();
  await surface.act("request", "ask");
  // The script waits for a second helper, so that it can be stopped.
  (await surface.step()).answer(sends("scout", `await tools.pi__subagents__tools__spawn({ name: "slow", task: "${TASK} slow", wait: true });`));
  const both = [await surface.step(), await surface.step()];
  const helper = both.find(({ words }) => words.some((one) => one.endsWith(`${TASK} scout`)));
  assert.ok(helper && both.every(isHelpers));
  await exo.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
  await surface.ended("ask");
  const ended = surface.states();
  helper.answer({ say: "At ten." });
  const own = await surface.step();
  assert.match(own.words.at(-1) ?? "", /At ten/);
  own.answer({ say: "It opens at ten." });
  const again = await surface.step();
  assert.match(again.words.at(-1) ?? "", new RegExp(UNASKED));
  assert.equal(sentBack(again).length, 1);
  again.answer({ say: "It opens at ten." });
  await surface.report.hears("Exo at rest", ({ working }) => !working);
  await isAskedNoMore(surface);
  assert.deepEqual([surface.states(), await left(surface)], [ended, []]);
});

// Behind the restart above: these leave a helper at work, whose request would come again with it.
const SEND = "tools.pi__subagents__tools__send";
/** Longer than what Pi Roam keeps of a call's arguments, and before the name. */
const UNREAD = `{ message: "${TASK} again ${"and again ".repeat(30)}", to: "scout" }`;
for (const [how, run, isStopped] of [
  ["a long message before the helper's name", `await ${SEND}(${UNREAD}); return {};`, false],
  ["a script that was stopped", `await ${SEND}({ to: "scout", message: "${TASK} again" }); await tools.pi__subagents__tools__spawn({ name: "slow", task: "${TASK} slow", wait: true });`, true],
] as const)
  void it(`Bob's comment sent Ann's helper again, and the transcript does not tell it: ${how}: Exo's late words are never Ann's`, async () => {
    const surface = await exo.surface();
    const first = await waits(surface, "comment", "ask");
    first.answer({ say: "At ten." });
    (await surface.step()).answer(replies("t ask", "It opens at ten."));
    (await surface.step()).answer(ends);
    await rests(surface);
    await (await commenter(exo.server, surface.session, await personAt(exo.server, "Bob"))).add("his", "tram", "When does it go?");
    (await surface.step()).answer({ run });
    const both = [await surface.step(), await surface.step()];
    const helper = both.find(({ words }) => words.some((one) => one.includes(`${TASK} again`) && !one.includes("surface-act")));
    assert.ok(helper);
    if (isStopped) await stops(surface);
    else {
      both.find((one) => !isHelpers(one))?.answer(replies("t-his", "I am having it looked up."));
      (await surface.step()).answer(ends);
    }
    await surface.ended("his");
    const ended = surface.states();
    helper.answer({ say: "At eleven." });
    (await surface.step()).answer({ say: "It goes at eleven." });
    const again = await surface.step();
    assert.match(again.words.at(-1) ?? "", new RegExp(UNASKED));
    again.answer({ say: "It goes at eleven." });
    await surface.report.hears("Exo at rest", ({ working }) => !working);
    await isAskedNoMore(surface);
    assert.deepEqual([surface.states(), await left(surface)], [ended, []]);
  });

for (const [what, isNobodys] of [["sent another helper a message that the transcript does not tell", true], ["ran a script that sent nobody and was stopped", false]] as const)
  void it(`while Ann's helper works, Bob's comment ${what}: Exo's late words to her helper's report are ${isNobodys ? "nobody's" : "hers"}`, async () => {
    const surface = await exo.surface();
    const helper = await waits(surface, "comment", "ask");
    await (await commenter(exo.server, surface.session, await personAt(exo.server, "Bob"))).add("his", "tram", "When does it go?");
    if (isNobodys) {
      (await surface.step()).answer({ run: `await tools.pi__subagents__tools__spawn({ name: "guide", task: "${TASK} guide" }); await ${SEND}(${UNREAD.replace("scout", "guide")}); return {};` });
      const both = [await surface.step(), await surface.step()];
      both.find((one) => !isHelpers(one))?.answer(replies("t-his", "I am having it looked up."));
      (await surface.step()).answer(ends);
    } else {
      (await surface.step()).answer({ run: `for (;;) await tools.${TOOLS}__read({ ref: "museum" });` });
      await surface.report.hears("the script at work", ({ at }) => at?.ref === "museum");
      await stops(surface);
    }
    await surface.ended("his");
    helper.answer({ say: "At ten." });
    (await surface.step()).answer({ say: "It opens at ten." });
    const again = await surface.step();
    assert.match(again.words.at(-1) ?? "", new RegExp(isNobodys ? UNASKED : CORRECTION));
    again.answer({ say: "It opens at ten." });
    if (!isNobodys) await surface.report.hears("them kept", ({ undelivered }) => undelivered.length > 0);
    await surface.report.hears("Exo at rest", ({ working }) => !working);
    await isAskedNoMore(surface);
    assert.deepEqual(await left(surface), isNobodys ? [] : [["ask", "It opens at ten."]]);
  });

/** Ann writes to Exo in the chat itself. */
async function writes(surface: Surface, text: string): Promise<void> {
  const client = await exo.server.client(exo.ann, context);
  await client.root(async (ctx) => {
    const main = await mainOf(surface.session, ctx);
    await (withTicks(main, "send") ?? assert.fail("she may not write there")).submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, ctx);
  }, context);
}
/** Exo ends the turn of `step` with words, and is at rest after it, not sent back: sent back it would be at work still. */
async function endsUnasked(surface: Surface, step: Step, words: string): Promise<void> {
  await surface.report.hears("Exo at work", ({ working }) => working);
  step.answer({ say: words });
  await rests(surface);
  await isAskedNoMore(surface);
}
void it("a helper sent from the chat itself, and words a person wrote there beside a report: Exo's words are left alone", async () => {
  const surface = await exo.surface();
  await writes(surface, "When does it open?");
  const { helper, own } = await helped(surface, await surface.step());
  own.answer({ say: "I am having it looked up." });
  helper.answer({ say: "At ten." });
  await endsUnasked(surface, await surface.step(), "It opens at ten.");

  const asked = await waits(surface, "request", "ask", "guide");
  await writes(surface, "And how do I get there?");
  const step = await surface.step();
  asked.answer({ say: "Tram 22." });
  await surface.report.hears("no helper at work", ({ helpers = [] }) => helpers.length === 0);
  step.answer(reads);
  const both = await surface.step();
  assert.ok(["And how do I get there?", "Tram 22."].every((words) => both.words.join("\n").includes(words)), "one turn has both");
  await endsUnasked(surface, both, "By tram 22.");
  assert.deepEqual(await left(surface), []);
});
