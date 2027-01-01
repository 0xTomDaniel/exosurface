// #771: an act that comes just as a surface's model has failed, or was given up, and before its turn went on with the start model. At the
// calls a page makes, on Pi Roam's offline test server with real session workers; only the models are scripted. The test holds the
// moment itself (settling-server.ts), so how fast the machine is decides nothing.
import assert from "node:assert/strict";
import { type EventEmitter, once } from "node:events";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { limited } from "../demo/limits.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { SENDS, type Sent } from "./ending-server.ts";
import { insert, plain } from "./every-kind.ts";
import { setArchived } from "./removal.ts";
import { eventually } from "./rounds.ts";
import { CHOSEN, SETTLES, type Settling } from "./settling-server.ts";
import { PACKAGE, pluginsWith } from "./start-server.ts";
import { storedAct } from "./stored.ts";
import { clientOf } from "./support.ts";
import { inserts, twoModels } from "./support/two-models.ts";
import { workerClock } from "./support/worker-clock.ts";

const MINUTE = 60_000;
const folder = await pluginsWith({ "server.ts": "./test/settling-server.ts" });
const limit = join(folder, PACKAGE, "way-back/silent-ms.ts");
await writeFile(limit, `export const SILENT_MS = ${String(60 * MINUTE)};\n`);
const clock = await workerClock(limit);
const roam = await twoModels({ folder });
after(() => roam.close());

const NO: Answer = { refuse: "No such model." };
const WENT = { why: "failed", from: "other", to: "start" };
type Told = Settling & Sent;
/** The next time the server says `what`, and waits. */
const next = (what: string) => {
  const said = once(process as EventEmitter, what) as Promise<[Told]>;
  return () => limited(what, async () => (await said)[0], undefined, 30_000);
};

/** A surface whose Exo is at its second request for the act "a", after one change; its model has not answered. */
async function atSecond() {
  const surface = await roam.surfaceOn("other");
  const page = await clientOf(roam.server, roam.tom, surface.session);
  const from = roam.model.requests.length;
  const second = Promise.withResolvers<Answer>();
  roam.answers["other"] = [inserts("one"), second.promise];
  roam.answers["start"] = [];
  let report = await follow(roam.server, roam.tom, surface.session);
  const reports = [report];
  const acts = async () => (await roam.server.client(roam.tom, context)).get(SurfaceActs, { session: surface.session }, context);
  await surface.ask("a");
  await eventually("the second request", () => surface.asked().length === 2);
  const heard = (cause: string) => reports.flatMap((one) => one.heard).flatMap(({ causes }) => causes.filter((one) => one.cause === cause));
  return {
    ...surface, acts, page,
    fails: () => { second.resolve(NO); },
    isTaken: (cause: string) => typeof storedAct(roam.server.dataDir, surface.session, cause)?.["acceptedAt"] === "number",
    worker: async () => {
      const now = (await roam.server.workers(context))[surface.session];
      assert.ok(now?.status === "running");
      return now.pid;
    },
    /** The report as a page that opens now has it, with what was heard before. */
    followAnew: async () => { report = await follow(roam.server, roam.tom, surface.session); reports.push(report); },
    /** How each of these acts ended, once all have; each ended in one way. */
    ends: async (...causes: readonly string[]) => {
      await eventually(`the end of ${causes.join()}`, () => causes.every((cause) => heard(cause).some(({ ended }) => ended !== undefined)));
      return causes.map((cause) => [...new Set(heard(cause).filter(({ ended }) => ended !== undefined).map(inWord))].join());
    },
    /** The model of each request and the acts in it, in the order Exo reads them. */
    requests: () => roam.model.requests.slice(from).map(({ model, messages }) =>
      [model, [...new Set(messages.filter(({ role }) => role === "user").flatMap((message) => [...wordsOf(message).matchAll(/<surface-act>\{"act":"([^"]+)"/g)].map(([, act]) => act)))].join()].join(" ")),
  };
}
type Surface = Awaited<ReturnType<typeof atSecond>>;

/** Each way of a person's to Exo, as the act `cause`. */
const WAYS = {
  request: (surface: Surface, cause: string) => surface.ask(cause),
  comment: async (surface: Surface, cause: string) => {
    assert.deepEqual(await (await surface.acts()).comment({ cause, page: "a page", message: `m ${cause}`, text: "And this?", on: { block: "first", thread: `t ${cause}` } }, context), { ok: true });
  },
  press: async (surface: Surface, cause: string) => {
    assert.ok((await surface.page.act(insert("go", { type: "button", text: true, value: { action: "go", sends: [], look: "primary" } }, { "": "Go" }))).ok);
    assert.deepEqual(await (await surface.acts()).press({ cause, page: "a page", ref: "go" }, context), { ok: true });
  },
  "finished edit": async (surface: Surface, cause: string) => {
    const done = await surface.page.act(insert("mine", plain, { "": "Mine" }));
    assert.ok(done.ok);
    assert.deepEqual(await (await surface.acts()).look({ cause, page: "a page", at: done.revision, finished: ["mine"] }, context), { ok: true });
  },
};
/** Its turn ended well: the scripted Exo adds nothing for it. */
const answered = (end: string | undefined) => { assert.equal(end, "nothingToAdd"); };
/** Leaves an act the time to get to Pi Roam, were it not held back. */
const heldBack = async (surface: Surface, ...causes: readonly string[]) => {
  await sleep(300);
  assert.deepEqual(causes.filter(surface.isTaken), [], "held back until the first has gone on");
};

for (const [moment, when] of [[SETTLES, "before the start model is chosen"], [CHOSEN, "once it is chosen"]] as const)
  for (const way of moment === SETTLES ? ["request", "comment", "press", "finished edit"] as const : ["request"] as const)
    void it(`a ${way} that comes after the failure, ${when}: the first act goes on with the start model and both are answered once, with one line`, async () => {
      const surface = await atSecond();
      const held = next(moment);
      surface.fails();
      const { goOn } = await held();
      await WAYS[way](surface, "b");
      await heldBack(surface, "b");
      goOn();
      const [a, b] = await surface.ends("a", "b");
      assert.equal(a, "done");
      answered(b);
      // It joins the turn, or has the next one.
      assert.match(surface.requests().join("; "), /^other a; other a; start a(?:; start a,b)+$/u);
      assert.ok((await surface.lines()).filter((ref) => ref === "one").length === 1);
      assert.deepEqual(await surface.told(), [WENT]);
    });

void it("two acts that come after the failure land in their order, each answered once", async () => {
  const surface = await atSecond();
  const held = next(SETTLES);
  surface.fails();
  const { goOn } = await held();
  await surface.ask("b");
  await WAYS.comment(surface, "c");
  await heldBack(surface, "b", "c");
  goOn();
  const [a, b, c] = await surface.ends("a", "b", "c");
  assert.equal(a, "done");
  answered(b);
  answered(c);
  assert.match(surface.requests().join("; "), /^other a; other a; start a(?:; start a,b)*(?:; start a,b,c)+$/u);
  assert.deepEqual([await surface.lines(), await surface.told()], [["one"], [WENT]]);
});

void it("an act that comes after a person had enough of a silent model waits for the first to go on", async () => {
  const surface = await atSecond();
  await clock.pass(61 * MINUTE, await surface.worker());
  const model = await surface.held();
  const silent = await until(model.silent, (now) => now !== null, within("the silence", context));
  const held = next(SETTLES);
  const pressed = model.goOn({ task: silent?.task ?? 0 }, context);
  const { goOn } = await held();
  await surface.ask("b");
  await heldBack(surface, "b");
  goOn();
  assert.deepEqual(await pressed, { went: true });
  const [a, b] = await surface.ends("a", "b");
  assert.equal(a, "done");
  answered(b);
  assert.deepEqual([await surface.lines(), await surface.told()], [["one"], [{ ...WENT, why: "silent" }]]);
});

for (const [what, happens] of [
  ["its worker is killed", async (surface: Surface) => { process.kill(await surface.worker(), "SIGKILL"); }],
  ["the server is restarted", () => roam.restart()],
] as const)
  for (const moment of [SETTLES, CHOSEN])
    void it(`while an act waits for the decision ${what} (${moment === SETTLES ? "before" : "after"} the start model is chosen): both are answered once, in their order, with one line`, async () => {
      const surface = await atSecond();
      const held = next(moment);
      surface.fails();
      const { goOn } = await held();
      await surface.ask("b");
      await heldBack(surface, "b");
      await happens(surface);
      goOn();
      await surface.followAnew();
      const [a, b] = await surface.ends("a", "b");
      assert.equal(a, "done");
      answered(b);
      assert.match(surface.requests().join("; "), /^other a; other a(?:; start a)+(?:; start a,b)+$/u);
      assert.deepEqual([await surface.lines(), await surface.told()], [["one"], [WENT]]);
    });

void it("Pause in that moment: what was asked is answered, and a finished change that waits is called back", async () => {
  const surface = await atSecond();
  const held = next(SETTLES);
  surface.fails();
  const { goOn } = await held();
  await surface.ask("b");
  await WAYS["finished edit"](surface, "c");
  assert.deepEqual(await (await surface.acts()).pause({ page: "a page", paused: true }, context), { ok: true });
  await heldBack(surface, "b", "c");
  goOn();
  const [a, b] = await surface.ends("a", "b");
  assert.equal(a, "done");
  answered(b);
  await eventually("the look to be called back", () => storedAct(roam.server.dataDir, surface.session, "c")?.["waiting"] === 0);
  assert.ok(surface.requests().every((request) => !request.includes("c")));
  assert.deepEqual(await surface.told(), [WENT]);
});

void it("archived in that moment: Exo is asked nothing there; once it is back the first goes on and both are answered once", async () => {
  const surface = await atSecond();
  const held = next(SETTLES);
  surface.fails();
  const { goOn } = await held();
  await surface.ask("b");
  await heldBack(surface, "b");
  const { pi } = await thingsStore(roam.server.host, context);
  await setArchived(roam.server, surface.session, pi);
  goOn();
  await sleep(1_000);
  assert.deepEqual(surface.requests(), ["other a", "other a"]);
  await setArchived(roam.server, surface.session, pi, false);
  await surface.followAnew();
  await clientOf(roam.server, roam.tom, surface.session);
  const [a, b] = await surface.ends("a", "b");
  assert.equal(a, "done");
  answered(b);
  assert.match(surface.requests().join("; "), /^other a; other a; start a(?:; start a,b)+$/u);
  assert.deepEqual([await surface.lines(), await surface.told()], [["one"], [WENT]]);
});

/** The act "b" is on its way to Pi Roam, which the worker has just said has no failure, when the model fails: it lands in the moment `moment`. */
async function inGap(moment: string, answers: Readonly<Record<string, Answer[]>> = {}) {
  const surface = await atSecond();
  const sends = next(SENDS);
  await surface.ask("b");
  const sent = await sends();
  const held = next(moment);
  surface.fails();
  const { goOn } = await held();
  Object.assign(roam.answers, answers);
  sent.goOn();
  await sent.landed;
  await eventually("the request of the second act", () => surface.asked().length === 3);
  return { surface, goOn };
}

void it("known limit: a model that fails just as another act is landing: the first is told as failed, to be tried again, and the second is answered; the surface says so when the model changed", async () => {
  const chosen = await inGap(CHOSEN);
  chosen.goOn();
  const [a, b] = await chosen.surface.ends("a", "b");
  assert.equal(a, "failed: broke");
  answered(b);
  assert.deepEqual([chosen.surface.requests(), await chosen.surface.lines(), await chosen.surface.told()], [["other a", "other a", "start a,b"], ["one"], [WENT]]);

  // Before the start model is chosen the second act asks the failing one too, and goes on by itself.
  const before = await inGap(SETTLES, { other: [NO] });
  before.goOn();
  const [first, second] = await before.surface.ends("a", "b");
  assert.equal(first, "failed: broke");
  answered(second);
  assert.deepEqual([before.surface.requests(), await before.surface.lines(), await before.surface.told()], [["other a", "other a", "other a,b", "start a,b"], ["one"], [WENT]]);
});

void it("the same when the server stops once the start model is chosen: the line is there, once", async () => {
  const { surface, goOn } = await inGap(CHOSEN);
  await roam.restart();
  goOn();
  await surface.followAnew();
  const [a, b] = await surface.ends("a", "b");
  assert.equal(a, "failed: broke");
  answered(b);
  await until((await surface.held()).lines, (lines) => lines.length > 0, within("the line", context));
  assert.deepEqual(await surface.told(), [WENT]);
});
