// roam-page-turns#acceptance-return: what a person does right after Exo's turn was told as failed, since its worker died at every
// start, is answered once as any other, and the turn that failed is not begun again (#848). On Pi Roam's offline test server with the
// plugin's own server.ts and worker processes; only the model is scripted. The server holds the last start's end of the failed
// turn until the test lets it go, so that what comes meanwhile is there for certain.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId, until, withTicks } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { ExoConversation } from "../contract.ts";
import { mainOf } from "../demo/estimate.ts";
import { changes, ends, exoInSteps, type Kind } from "./exo-steps.ts";
import { ownPlacesOf, storedAct } from "./stored.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(async () => { await exo.close(); });

type Surface = Awaited<ReturnType<typeof exo.surface>>;
type Step = Awaited<ReturnType<Surface["step"]>>;
type Root = Parameters<Parameters<typeof exo.server.host.root>[0]>[0];

async function eventually(what: string, is: () => boolean | Promise<boolean>): Promise<void> {
  const over = Date.now() + 30_000;
  while (!(await is())) {
    assert.ok(Date.now() < over, `not within 30 s: ${what}`);
    await sleep(10);
  }
}
const worker = async (session: SessionId) => (await exo.server.workers(context))[session];
const control = <T>(session: SessionId, use: (its: Awaited<ReturnType<typeof controlIn>>, ctx: Root) => Promise<T>) => exo.server.host.root(async (ctx) => use(await controlIn(ctx, session), ctx), context);
const controlIn = (ctx: Root, session: SessionId) => ctx.get(SessionControl, { session });

/** From now on the last start of a worker does not get to end the failed turn until `free`. `isHeld`: it is at that; `ended`: it was let go and has its answer. */
async function holdsLastEnd(): Promise<{ free: () => void; isHeld: () => boolean; ended: Promise<undefined> }> {
  const runtime = (await exo.server.host.registry(ServerRuntime, context)).value;
  const { host } = runtime;
  const [freed, ended] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
  let isHeld = false;
  const root: typeof host.root = (run, ...rest) => host.root((own) => {
    const get = own.get.bind(own);
    let isWatch = false; // The run that watches a session's turn is the one that asks whether it is archived.
    const holding = async (...asked: Parameters<typeof get>) => {
      isWatch ||= asked[0].name === Things.name;
      const got = await get(...asked);
      if (!isWatch || (asked[0].name !== SessionControl.name && asked[0].name !== ExoConversation.name)) return got;
      return new Proxy(got, { get: (from, member) => {
        const call = Reflect.get(from, member, from) as unknown;
        if (typeof call !== "function") return call;
        if (member !== "stop" && member !== "endTurnOf") return call.bind(from) as unknown;
        return async (...how: unknown[]) => {
          isHeld = true;
          await freed.promise;
          const answer: unknown = await Reflect.apply(call, from, how);
          ended.resolve(undefined);
          return answer;
        };
      } });
    };
    Object.defineProperty(own, "get", { configurable: true, value: holding });
    return run(own);
  }, ...rest);
  Object.defineProperty(runtime, "host", { configurable: true, value: { root, hold: host.hold.bind(host) } });
  return { isHeld: () => isHeld, ended: ended.promise, free: () => { Object.defineProperty(runtime, "host", { configurable: true, value: host }); freed.resolve(undefined); } };
}

async function kill(session: SessionId): Promise<void> {
  let pid = 0;
  await eventually("a worker that runs", async () => { const now = await worker(session); pid = now?.status === "running" ? now.pid : 0; return pid !== 0; });
  await sleep(400); // Longer than a look of dispatch.ts.
  process.kill(pid, "SIGKILL");
  await eventually("its end", async () => { const now = await worker(session); return now === undefined || !("pid" in now) || now.pid !== pid; });
}
/** Pi Roam lets a dead worker rest for seconds; this ends the rest at once. */
const endRest = async (session: SessionId) => { (await (await exo.server.host.registry(ServerRuntime, context)).value.runner(context))?.retry(session); };
/** Exo's turn for the request "one" has just been told as failed: its worker was killed at every start, and is dead. */
async function failed(surface: Surface): Promise<void> {
  await surface.act("request", "one");
  await surface.step();
  for (let left = 3; left > 0; left -= 1) {
    await kill(surface.session);
    if (left > 1) { await sleep(400); await endRest(surface.session); }
  }
  await surface.report.hears("the failure", () => surface.states()["one"] === "failed: broke");
}
/** The next request of the model that has an act other than those of the failed turn, or words of the chat. */
async function nextOf(surface: Surface, is: (step: Step) => boolean): Promise<Step> {
  for (;;) {
    const step = await surface.step();
    if (is(step)) return step;
  }
}
const has = (cause: string) => (step: Step) => step.acts.includes(cause);
/** How many requests since `from` had `cause` as the newest act in it. */
const askedFor = (from: number, cause: string) => exo.model.requests.slice(from).filter(({ messages }) => JSON.stringify(messages.findLast(({ role }) => role === "user")).includes(`{\\"act\\":\\"${cause}\\"`)).length;
/** No run of the plugin's is left for the session, and no worker. */
const atRest = async (session: SessionId) => {
  await eventually("nobody to watch it", () => !ownPlacesOf(exo.server.dataDir, session).some((place) => place === "watching" || place === "sending"));
  await eventually("no worker", async () => (await worker(session)) === undefined);
};
const queued = (session: SessionId) => exo.server.client(exo.ann, context).then((client) => client.root(async (ctx) => {
  const main = withTicks(await mainOf(session, ctx), "read");
  const view = await until(main?.view ?? assert.fail("no conversation"), (now) => now !== null, within("the conversation", ctx));
  return JSON.stringify((view as ConversationView).docs["pi.inbox"] ?? null);
}, context));
const says = (session: SessionId, text: string) => control(session, (its, ctx) => its.send({ text, author: { kind: "person", person: exo.ann.person, name: "Ann" }, requestId: text }, ctx));

const CASES: Readonly<Record<string, readonly Kind[]>> = { "a comment": ["comment"], "a request": ["request"], "a press": ["press"], "a finished change": ["look"], "two at once": ["comment", "request"] };
for (const [what, kinds] of Object.entries(CASES))
  void it(`answers ${what} sent right after a turn was told as failed, once, and never goes back to that turn, also after the server starts again`, async () => {
    const surface = await exo.surface();
    const end = await holdsLastEnd();
    const sent = kinds.map((kind, at) => `${kind} ${String(at)}`);
    let from = 0;
    try {
      await failed(surface);
      from = exo.model.requests.length;
      await Promise.all(kinds.map((kind, at) => surface.sent(kind, sent[at] ?? "")));
      await endRest(surface.session);
      const step = await nextOf(surface, has(sent[0] ?? ""));
      await eventually("the last start at the failed turn", end.isHeld);
      end.free();
      await end.ended;
      step.answer(ends);
      for (const cause of sent.slice(1)) if (!step.acts.includes(cause)) (await nextOf(surface, has(cause))).answer(ends);
    } finally {
      end.free();
    }
    const states = await surface.ended(...sent);
    assert.deepEqual(sent.map((cause) => states[cause]), sent.map(() => "nothingToAdd"));
    await atRest(surface.session);
    // Two at once may be one turn: then the later one is the newest in its request.
    assert.deepEqual([askedFor(from, "one"), askedFor(from, sent.at(-1) ?? "")], [0, 1]);
    assert.ok(askedFor(from, sent[0] ?? "") <= 1);
    const before = exo.model.requests.length;
    await exo.restart();
    await control(surface.session, (its, ctx) => its.answer({}, ctx)); // Its worker is up, which takes up what is left.
    await sleep(1_000);
    assert.equal(exo.model.requests.length, before, "nothing is begun again");
    assert.equal(storedAct(exo.server.dataDir, surface.session, "one")?.["end"], "broke");
  });

void it("answers what was sent right after the failure also when the worker dies once more at its last start", async () => {
  const surface = await exo.surface();
  const end = await holdsLastEnd();
  try {
    await failed(surface);
    await surface.sent("request", "two");
    await endRest(surface.session);
    await nextOf(surface, has("two"));
    await eventually("the last start at the failed turn", end.isHeld);
    await kill(surface.session);
  } finally {
    end.free();
  }
  await endRest(surface.session);
  const states = await surface.ended("two");
  assert.deepEqual([states["one"], states["two"]], ["failed: broke", "failed: broke"]);
  await surface.sent("request", "three");
  (await nextOf(surface, has("three"))).answer(ends);
  assert.equal((await surface.ended("three"))["three"], "nothingToAdd");
  await atRest(surface.session);
});

void it("leaves a turn that a person began in Pi Roam's chat after the failure, which has no act at all", async () => {
  const surface = await exo.surface();
  const end = await holdsLastEnd();
  try {
    await failed(surface);
    await endRest(surface.session);
    await eventually("the last start at the failed turn", end.isHeld);
    await control(surface.session, (its, ctx) => its.stop({}, ctx));
    await says(surface.session, "How are you?");
    const step = await nextOf(surface, ({ words }) => words.at(-1)?.includes("How are you?") === true);
    end.free();
    await end.ended;
    assert.equal((await control(surface.session, (its, ctx) => its.answer({}, ctx))).state, "working");
    step.answer({ say: "Very well." });
  } finally {
    end.free();
  }
  await eventually("its answer", async () => (await control(surface.session, (its, ctx) => its.answer({}, ctx))).answers.some(({ text }) => text === "Very well."));
  await atRest(surface.session);
});

void it("comes to rest with words of Pi Roam's chat alone behind the failed turn, keeps them, and gives them to Exo once, with the next act", async () => {
  const surface = await exo.surface();
  await surface.act("request", "one");
  await surface.step();
  await says(surface.session, "How are you?");
  for (let left = 3; left > 0; left -= 1) { await kill(surface.session); await sleep(400); await endRest(surface.session); }
  await surface.ended("one");
  await atRest(surface.session);
  assert.match(await queued(surface.session), /How are you\?/);
  await atRest(surface.session);
  const from = exo.model.requests.length;
  await surface.sent("request", "two");
  const step = await nextOf(surface, has("two"));
  assert.equal(step.words.filter((words) => words.includes("How are you?")).length, 1);
  step.answer(ends);
  assert.equal((await surface.ended("two"))["two"], "nothingToAdd");
  await atRest(surface.session);
  assert.equal(exo.model.requests.length - from, 1, "one turn, and the failed one is not begun again");
  assert.doesNotMatch(await queued(surface.session), /How are you\?/);
});

void it("rule: a Pause right after the failure holds: a finished change starts nothing, and a request is answered", async () => {
  const surface = await exo.surface();
  const end = await holdsLastEnd();
  let from = 0;
  try {
    await failed(surface);
    from = exo.model.requests.length;
    await surface.sent("look", "look");
    await surface.pause(true);
    await surface.sent("request", "two");
    await endRest(surface.session);
    const step = await nextOf(surface, has("two"));
    await eventually("the last start at the failed turn", end.isHeld);
    end.free();
    await end.ended;
    step.answer(ends);
  } finally {
    end.free();
  }
  assert.equal((await surface.ended("two"))["two"], "nothingToAdd");
  await atRest(surface.session);
  assert.deepEqual([askedFor(from, "look"), askedFor(from, "one")], [0, 0]);
});

/** Kills the worker at each start until the act behind the turn under way is told as failed, and leaves it dead. */
async function killedUntilTold(surface: Surface, cause: string): Promise<void> {
  for (let left = 3; left > 0; left -= 1) {
    await kill(surface.session);
    if (left > 1) { await sleep(400); await endRest(surface.session); }
  }
  await surface.report.hears("the failure", () => surface.states()[cause] === "failed: broke");
}
/** The turn under way holds no act, and its worker dies at every start with a request behind it: an act sent then is answered once, and the next one too. */
async function goesOnWithout(surface: Surface): Promise<void> {
  await surface.act("request", "behind");
  await killedUntilTold(surface, "behind");
  await surface.sent("request", "third");
  await endRest(surface.session);
  // Exo is told in the same turn that the one behind is over, so only a change shows that it answered.
  (await nextOf(surface, has("third"))).answer(changes("tram", "one", "one, at nine", "third"));
  (await nextOf(surface, has("third"))).answer(ends);
  assert.equal((await surface.ended("third"))["third"], "done");
  await atRest(surface.session);
  assert.equal((await surface.page.read()).blocks.find(({ ref }) => ref === "tram")?.words[""], "tram one, at nine");
  assert.equal(surface.states()["behind"], "failed: broke");
  await surface.sent("request", "fourth");
  (await nextOf(surface, has("fourth"))).answer(ends);
  assert.equal((await surface.ended("fourth"))["fourth"], "nothingToAdd");
  await atRest(surface.session);
}

void it("ends a turn of Pi Roam's chat that its worker died in at every start, with a request behind it, and answers the next act", async () => {
  const surface = await exo.surface();
  await says(surface.session, "How are you?");
  await nextOf(surface, ({ words }) => words.at(-1)?.includes("How are you?") === true);
  await goesOnWithout(surface);
});

void it("ends a turn for a helper's report that its worker died in at every start, with a request behind it, and answers the next act", async () => {
  const surface = await exo.surface();
  await surface.act("request", "sends");
  (await surface.step()).answer({ run: `await tools.pi__subagents__tools__spawn({ name: "looker", task: "HELPERTASK" }); return {};` });
  const both = [await surface.step(), await surface.step()];
  const isHelpers = ({ acts, words }: Step) => acts.length === 0 && words.some((text) => text.includes("HELPERTASK"));
  both.find((step) => !isHelpers(step))?.answer(ends);
  assert.equal((await surface.ended("sends"))["sends"], "nothingToAdd");
  both.find(isHelpers)?.answer({ say: "The helper's news." });
  await nextOf(surface, ({ words }) => words.at(-1)?.includes("The helper's news.") === true);
  await goesOnWithout(surface);
});
