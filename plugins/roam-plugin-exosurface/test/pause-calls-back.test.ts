// shared-page#acceptance-pause, T7: a look that Exo has not begun when Pause is pressed never comes, one that it has begun goes on to
// its end, and what a person asks comes as ever. Real session workers on Pi Roam's offline test server; only the model is
// scripted, one request at a time. What it received is what came.
import assert from "node:assert/strict";
import type { EventEmitter } from "node:events";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, withTicks } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { mainOf } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { BEGAN, type BeganArrival, FOUND, type Held, SENDS, type Sent } from "./ending-server.ts";
import { changes, ends, exoInSteps, reads } from "./exo-steps.ts";
import { storedAct } from "./stored.ts";
import { exoOf, opened, personAt } from "./support.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(() => exo.close());

type Surface = Awaited<ReturnType<typeof exo.surface>>;
const OK = { ok: true };
/** What the report says of each act now. A look that was called back is not in it. */
const told = async ({ session }: Surface) => {
  const { causes, paused, working } = await (await follow(exo.server, exo.ann, session)).hears("the report", () => true);
  return { paused, working, acts: Object.fromEntries(causes.map((act) => [act.cause, inWord(act)])) };
};
/** All that Pi Roam keeps of Exo's chat, and shows there. */
const chatOf = async ({ session }: Surface) => {
  const client = await exo.server.client(exo.ann, context);
  return JSON.stringify(await client.root(async (ctx) => {
    const chat = withTicks(await mainOf(session, ctx), "read");
    assert.ok(chat, "Ann may read the chat");
    return chat.entries({ limit: 100 }, ctx);
  }, context));
};
/** The worker is halted, as when the machine is busy; gives how it goes on. */
const halted = async (surface: Surface) => {
  const pid = await workerOf(surface);
  process.kill(pid, "SIGSTOP");
  return () => { process.kill(pid, "SIGCONT"); };
};
/** Long enough for a look to come, had it been sent: with a worker that is up it takes well under one second. */
const comesNot = async (surface: Surface) => { await assert.rejects(surface.step(3_000), /asked again/); };
/** The process of the surface's worker. */
const workerOf = async ({ session }: Surface): Promise<number> => {
  const worker = (await exo.server.workers(context))[session];
  assert.ok(worker?.status === "running");
  return worker.pid;
};

void it("a look that waits for Exo's next step as Pause is pressed is in no request, also not after Resume; the press and the comment behind it are in the next one, in their order", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  for (const [kind, cause] of [["look", "look"], ["press", "press"]] as const) await surface.act(kind, cause);
  assert.deepEqual(await surface.pause(true), OK);
  await surface.act("comment", "comment");
  one.answer(reads);
  const two = await surface.step();
  assert.deepEqual(two.acts, ["first", "press", "comment"]);
  two.answer(ends);
  // The comment has no answer on the surface, which is not what is asked here.
  await surface.ended("first", "press", "comment");
  assert.deepEqual(Object.keys((await told(surface)).acts).toSorted(), ["comment", "first", "press"]);
  assert.deepEqual(await surface.pause(false), OK);
  await comesNot(surface);
  await surface.act("request", "next");
  const next = await surface.step();
  assert.deepEqual(next.acts, ["first", "press", "comment", "next"]);
  assert.match(next.view, /late /, "what the look was about stands in Exo's view");
  assert.doesNotMatch(next.words.join("\n"), /stopped|finished a change/, "Exo is told nothing of the look");
  next.answer(ends);
  await surface.ended("next");
  const chat = await chatOf(surface);
  assert.match(chat, /Please do next/);
  assert.doesNotMatch(chat, /finished a change|"cause":"look"/, "nor is it in the chat");
});

void it("a look made during Exo's last answer begins no turn once Pause is pressed, nor after Resume; the next finished change does", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const last = await surface.step();
  await surface.act("look", "before");
  assert.deepEqual(await surface.pause(true), OK);
  last.answer(ends);
  await surface.ended("first");
  assert.deepEqual(await told(surface), { paused: true, working: false, acts: { first: "nothingToAdd" } });
  await comesNot(surface);
  assert.deepEqual(await surface.pause(false), OK);
  await comesNot(surface);
  await surface.act("look", "after");
  const step = await surface.step();
  assert.deepEqual(step.acts, ["first", "after"]);
  step.answer(ends);
  await surface.ended("after");
});

void it("a look that Exo has begun as Pause is pressed goes on to its end, with its change", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("look", "look");
  one.answer(reads);
  const two = await surface.step();
  assert.deepEqual(two.acts, ["first", "look"]);
  assert.deepEqual(await surface.pause(true), OK);
  two.answer(changes("tram", "one", "for the look", "look"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "look"), { first: "nothingToAdd", look: "done" });
});

for (const what of ["the worker", "the server"] as const) {
  void it(`a look that waited as Pause was pressed does not come when ${what} ends before it was taken back; the request behind it does`, async () => {
    const surface = await exo.surface();
    await surface.act("request", "first");
    await surface.step();
    await surface.act("look", "look");
    await surface.act("request", "second");
    // The worker hears nothing any more, so nothing can be taken back there.
    const pid = await workerOf(surface);
    process.kill(pid, "SIGSTOP");
    const pausing = surface.pause(true).catch(() => undefined);
    await surface.report.hears("the pause", ({ paused }) => paused);
    if (what === "the worker") process.kill(pid, "SIGKILL");
    else {
      const restarted = exo.restart();
      await sleep(500);
      process.kill(pid, "SIGKILL");
      await restarted;
    }
    await pausing;
    let next = await surface.step();
    if (next.acts.length === 1) {
      next.answer(reads);
      next = await surface.step();
    }
    assert.deepEqual(next.acts, ["first", "second"]);
    next.answer(ends);
    const report = await follow(exo.server, exo.ann, surface.session);
    const { causes, paused } = await report.hears("every end", ({ causes }) => ["first", "second"].every((cause) => causes.some((act) => act.cause === cause && act.ended !== undefined)));
    assert.equal(paused, true);
    assert.ok(causes.every(({ cause }) => cause !== "look"), JSON.stringify(causes));
    await comesNot(surface);
  });
}

void it("of a look and another person's Pause at about the same time, the look is begun and ends, or never comes, however far it is on its way", async () => {
  const bob = await personAt(exo.server, "Bob");
  const seen: string[] = [];
  for (const wait of [0, 30, 150, 400, 800, 1_200, 2_000]) {
    const surface = await exo.surface();
    const client = await exo.server.client(bob, context);
    await opened(client, surface.session, "Bob's page");
    const bobs = await client.get(SurfaceActs, { session: surface.session }, context);
    // Exo is asleep: the look wakes it, which takes a moment, and a Pause may come at any point of that.
    const looked = surface.sent("look", "look");
    await sleep(wait);
    assert.deepEqual(await bobs.pause({ page: "Bob's page", paused: true }, context), OK);
    assert.deepEqual(await looked, OK);
    const step = await surface.step(3_000).catch(() => undefined);
    if (step !== undefined) {
      assert.deepEqual(step.acts, ["look"]);
      step.answer(changes("tram", "one", "for the look", "look"));
      (await surface.step()).answer(ends);
      seen.push((await surface.ended("look"))["look"] ?? "none");
    } else {
      assert.deepEqual((await told(surface)).acts, {}, `after ${String(wait)} ms`);
      seen.push("never");
    }
    assert.deepEqual(await bobs.pause({ page: "Bob's page", paused: false }, context), OK);
    if (step === undefined) await comesNot(surface);
  }
  assert.deepEqual(new Set(seen), new Set(["done", "never"]), seen.join(", "));
});

void it("Resume right after Pause sends nothing of before, and a look kept after it comes", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("look", "before");
  const both = [surface.pause(true), surface.pause(false)];
  assert.deepEqual(await Promise.all(both), [OK, OK]);
  await surface.act("look", "after");
  one.answer(reads);
  const two = await surface.step();
  assert.deepEqual(two.acts, ["first", "after"]);
  two.answer(ends);
  await surface.ended("first", "after");
});

for (const what of ["is halted", "ends"] as const) {
  void it(`Resume is answered within seconds while the worker ${what}; the look of before the Pause does not come after it, and one kept after Resume does`, async () => {
    const surface = await exo.surface();
    await surface.act("request", "first");
    const one = await surface.step();
    await surface.act("look", "before");
    const goesOn = await halted(surface);
    const began = performance.now();
    assert.deepEqual(await surface.pause(true), OK);
    assert.deepEqual(await surface.pause(false), OK);
    assert.ok(performance.now() - began < 5_000, "Pause and Resume wait for no worker");
    assert.deepEqual(await told(surface), { paused: false, working: true, acts: { first: "taken" } });
    assert.deepEqual(await surface.sent("look", "after"), OK);
    if (what === "ends") process.kill(await workerOf(surface), "SIGKILL");
    else {
      goesOn();
      // Its own next step takes longer than what it was asked meanwhile.
      await sleep(500);
      one.answer(reads);
    }
    const seen: string[][] = [];
    for (let left = 3; left > 0 && !seen.at(-1)?.includes("after"); left--) {
      const step = await surface.step();
      seen.push([...step.acts]);
      step.answer(step.acts.includes("after") ? ends : reads);
    }
    assert.deepEqual(seen.at(-1), ["first", "after"], JSON.stringify(seen));
    await comesNot(surface);
    assert.deepEqual((await told(surface)).acts, { first: "nothingToAdd", after: "nothingToAdd" });
  });
}

void it("a look that is in a turn already as the worker is asked for it, its begin not told yet, counts as begun: Exo is at work, paused or resumed meanwhile, and its change is taken", async () => {
  for (const isResumed of [false, true]) {
    const surface = await exo.surface();
    await surface.act("request", "first");
    const one = await surface.step();
    await surface.act("look", "look");
    const goesOn = await halted(surface);
    try {
      assert.deepEqual(await surface.pause(true), OK);
      if (isResumed) assert.deepEqual(await surface.pause(false), OK);
      // The calls that the session's worker makes, in its place.
      const worker = await (await exo.server.client(exoOf(surface.session), context)).get(SurfaceActs, { session: surface.session }, context);
      assert.deepEqual(await worker.looksToCallBack({}, context), { looks: ["look"] });
      assert.deepEqual(await worker.looksFound({ back: [], begun: ["look"], over: [] }, context), { kept: true });
      assert.deepEqual(await told(surface), { paused: !isResumed, working: true, acts: { first: "taken", look: "taken" } });
      assert.deepEqual(await worker.looksToCallBack({}, context), { looks: [] });
    } finally {
      goesOn();
    }
    one.answer(reads);
    const two = await surface.step();
    assert.deepEqual(two.acts, ["first", "look"]);
    two.answer(changes("tram", "one", "for the look", "look"));
    (await surface.step()).answer(ends);
    assert.equal((await surface.ended("first", "look"))["look"], "done");
  }
});

/** What that server says, by name. */
interface Says { readonly [BEGAN]: BeganArrival; readonly [FOUND]: Held; readonly [SENDS]: Sent }
/** The same Exo on a server that lets the test hold what is on its way (ending-server.ts). */
async function withHeld(work: (its: Awaited<ReturnType<typeof exoInSteps>>, hears: <What extends keyof Says>(what: What, heard: (said: Says[What]) => void) => void) => Promise<void>): Promise<void> {
  const its = await exoInSteps([], { "server.ts": "./test/ending-server.ts" });
  const said: EventEmitter = process;
  const names = new Set<string>();
  try {
    await work(its, (what, heard) => { names.add(what); said.removeAllListeners(what).on(what, heard); });
  } finally {
    for (const name of names) said.removeAllListeners(name);
    await its.close();
  }
}

void it("a look that Exo is at, its begin not saved yet, goes on through Pause and Resume: its change stands and it ends once, as done, also when its begin is never saved", async () => {
  await withHeld(async (its, hears) => {
    for (const isSaved of [true, false]) {
      const surface = await its.surface();
      const { session } = surface;
      await surface.act("request", "first");
      const one = await surface.step();
      await surface.act("look", "look");
      const [begins, finds] = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
      hears(BEGAN, ({ goOn, notKept }) => { void begins.promise.then(isSaved ? goOn : notKept); });
      hears(FOUND, ({ goOn }) => { void finds.promise.then(goOn); });
      one.answer(reads);
      const two = await surface.step();
      assert.deepEqual(two.acts, ["first", "look"]);
      assert.deepEqual([await surface.pause(true), await surface.pause(false)], [OK, OK]);
      assert.equal(storedAct(its.server.dataDir, session, "look")?.["begun"], 0, "the server does not know that Exo is at it");
      two.answer(changes("tram", "one", "for the look", "look"));
      const three = await surface.step();
      assert.match(three.view, /tram for the look/, three.words.at(-1));
      const from = surface.report.heard.length;
      begins.resolve(undefined);
      three.answer(ends);
      assert.equal((await surface.ended("first", "look"))["look"], "done");
      // What the worker found is told last of all: it changes nothing any more.
      finds.resolve(undefined);
      await sleep(1_000);
      const ofLook = surface.report.heard.slice(from).flatMap(({ causes }) => causes.filter(({ cause }) => cause === "look").map(inWord));
      assert.deepEqual(ofLook.slice(ofLook.indexOf("done")).filter((word) => word !== "done"), [], "it has one end");
    }
  });
});

void it("a look that is on its way to Pi Roam through Pause and Resume does not come once it lands, and one kept after it does", async () => {
  await withHeld(async (its, hears) => {
    const surface = await its.surface();
    await surface.act("request", "first");
    const one = await surface.step();
    const sent = Promise.withResolvers<Sent>();
    hears(SENDS, (act) => { if (act.cause === "before") sent.resolve(act); else act.goOn(); });
    assert.deepEqual(await surface.sent("look", "before"), OK);
    const { goOn, landed } = await sent.promise;
    assert.deepEqual([await surface.pause(true), await surface.pause(false)], [OK, OK]);
    // Long enough for a server that gave the send up to have the worker look for it, and find nothing.
    await sleep(1_000);
    goOn();
    await landed;
    await surface.act("look", "after");
    const isListed = () => storedAct(its.server.dataDir, surface.session, "before")?.["listed"] !== 0;
    const over = Date.now() + 10_000;
    while (isListed()) {
      assert.ok(Date.now() < over, "the worker says what became of it");
      await sleep(20);
    }
    one.answer(reads);
    const two = await surface.step();
    assert.deepEqual(two.acts, ["first", "after"]);
    two.answer(ends);
    await surface.ended("first", "after");
  });
});
