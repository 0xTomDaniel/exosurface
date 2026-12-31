// shared-page#acceptance-own-turn: Exo works in a turn that no person's act began, as when a helper it did not wait for reports back:
// the report says so to its end; and paused, it says from the helper's work on that Exo is not at rest yet. Real session workers on
// Pi Roam's offline test server; only the model is scripted, one request at a time.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, idOf, ThingsList, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { follow } from "../demo/report-follower.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { NARROW, WIDE } from "../demo/surface-page.ts";
import { screenOf } from "./comments/screen.ts";
import { ends, exoInSteps, reads } from "./exo-steps.ts";
import { skip } from "./one-server.ts";
import { personAt } from "./support.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(() => exo.close());

type Surface = Awaited<ReturnType<typeof exo.surface>>;
type Step = Awaited<ReturnType<Surface["step"]>>;
const TASK = "HELPERTASK";
const SENDS = { run: `return await tools.pi__subagents__tools__spawn({ name: "scout", task: "${TASK}" });` };
const isHelpers = (step: Step) => step.acts.length === 0 && step.words.some((words) => words.includes(TASK));
const isOpen = ({ causes }: ExoOnSurface) => causes.some(({ ended }) => ended === undefined);
/** Something of Exo's goes on yet, its helpers' work too: what the page calls finishing in a pause. */
const finishes = ({ working, helpers = [] }: ExoOnSurface) => working || helpers.some(({ failed }) => failed === undefined);

/** Exo has sent a helper, which works, and has ended the turn that Ann's request began. */
async function helped(surface: Surface): Promise<Step> {
  await surface.act("request", "first");
  (await surface.step()).answer(SENDS);
  // The helper and Exo ask at about the same time.
  const both = [await surface.step(), await surface.step()];
  const helper = both.find(isHelpers), own = both.find((step) => !isHelpers(step));
  assert.ok(helper && own);
  own.answer(ends);
  await surface.ended("first");
  return helper;
}

void it("a helper's late report has Exo work in a turn that no act began: the report says so until its end", async () => {
  const surface = await exo.surface();
  const helper = await helped(surface);
  await surface.report.hears("Exo at rest", ({ working }) => !working);
  helper.answer({ say: "It opens at ten." });
  const own = await surface.step();
  assert.match(own.words.join("\n"), /It opens at ten/);
  assert.ok(!isOpen(await surface.report.hears("Exo at work", ({ working }) => working)), "no act is open");
  own.answer(reads);
  const last = await surface.step();
  // Longer than any wait for an act's begin or end.
  await sleep(2_500);
  assert.equal(surface.report.heard.at(-1)?.working, true, "still");
  last.answer(ends);
  await surface.report.hears("Exo at rest", ({ working }) => !working);
});

void it("paused, Exo is finishing while its helper works and through the turn that its report begins, with no break between; then it is paused, also on a page opened then", async () => {
  const surface = await exo.surface();
  const helper = await helped(surface);
  assert.deepEqual(await surface.pause(true), { ok: true });
  await surface.report.hears("the finishing", (now) => now.paused && finishes(now));
  await sleep(2_500);
  const from = surface.report.heard.length - 1;
  helper.answer({ say: "It opens at ten." });
  const own = await surface.step();
  await sleep(1_500);
  assert.ok(surface.report.heard.slice(from).every(finishes), JSON.stringify(surface.report.heard.slice(from)));
  const reloaded = await follow(exo.server, exo.ann, surface.session);
  await reloaded.hears("the finishing", finishes);
  own.answer(ends);
  for (const page of [surface.report, reloaded]) await page.hears("the pause", (now) => now.paused && !finishes(now));
  await sleep(2_500);
  assert.equal(finishes((await follow(exo.server, exo.ann, surface.session)).heard.at(-1) ?? await reloaded.hears("the report", () => true)), false);
});

void it("a helper that fails after Pause is told to Exo in a turn of its own, finishing until its end; then Exo is paused", async () => {
  const surface = await exo.surface();
  const helper = await helped(surface);
  assert.deepEqual(await surface.pause(true), { ok: true });
  await surface.report.hears("the finishing", (now) => now.paused && finishes(now));
  const from = surface.report.heard.length - 1;
  helper.answer({ refuse: "the helper's model is out of order" });
  const own = await surface.step();
  assert.ok(!isHelpers(own), "Exo is asked, not the helper again");
  assert.match(own.words.at(-1) ?? "", /scout[^]*fail[^]*out of order/i, own.words.at(-1));
  await sleep(1_500);
  assert.ok(surface.report.heard.slice(from).every(finishes), JSON.stringify(surface.report.heard.slice(from)));
  own.answer(ends);
  await surface.report.hears("the pause", (now) => now.paused && !finishes(now));
  await sleep(4_000);
  assert.equal(finishes(surface.report.heard.at(-1) ?? await surface.report.hears("the report", () => true)), false, "it stays paused");
});

/** Ann has the chat of Exo's one helper open, as Pi Roam has it, and writes there: what it answers goes to nobody else. Open, it keeps the session's worker awake. */
async function writesToHelper(surface: Surface, text: string): Promise<{ readonly closes: () => void }> {
  const client = await exo.server.client(exo.ann, context);
  const conversation = await client.root(async (ctx) => {
    const { list } = await ctx.get(ThingsList, { workspace: surface.session, kind: AgentKind.name, from: "" });
    const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
    const thing = row && idOf(AgentKind, row);
    assert.ok(thing);
    const { subagents } = await ctx.get(AgentKind.contract, { workspace: surface.session, thing });
    const [helper] = (await until(subagents, ({ rows }) => rows.length > 0, ctx)).rows;
    return helper?.conversation ?? assert.fail("no helper");
  }, context);
  const chat = await client.get(AgentConversation, { session: surface.session, conversation }, context);
  await (withTicks(chat, "send") ?? assert.fail("she may not write there")).submit({ parts: [text], whenBusy: "followUp", requestId: uuidv7() }, context);
  return { closes: () => { chat.release(); } };
}

void it("a helper that a person wrote to in its chat ends without a report to Exo: paused, the surface says finishing for 30 s at the most, then paused", async () => {
  const surface = await exo.surface();
  const helper = await helped(surface);
  helper.answer({ say: "It opens at ten." });
  (await surface.step()).answer(ends);
  await surface.report.hears("Exo at rest", ({ working, helpers }) => !working && helpers === undefined);
  assert.deepEqual(await surface.pause(true), { ok: true });
  const chat = await writesToHelper(surface, "And on Sunday?");
  const again = await surface.step();
  assert.match(again.words.at(-1) ?? "", /And on Sunday/);
  await surface.report.hears("the helper at work", ({ helpers = [] }) => helpers.length > 0);
  again.answer({ say: "At nine." });
  await surface.report.hears("the helper's end", ({ helpers }) => helpers === undefined);
  const endedAt = Date.now();
  for (;;) {
    const now = surface.report.heard.at(-1);
    if (now?.paused === true && !finishes(now)) break;
    assert.ok(Date.now() < endedAt + 32_000, "it is paused at last");
    await sleep(50);
  }
  await assert.rejects(surface.step(1_000), "Exo was never asked");
  assert.equal(finishes(surface.report.heard.at(-1) ?? assert.fail("no report")), false, "it stays paused");
  chat.closes();
});

void it("an open report keeps no worker awake and starts none; a turn whose worker is gone for good is not told as work for ever", async () => {
  const surface = await exo.surface();
  const helper = await helped(surface);
  helper.answer({ say: "It opens at ten." });
  await surface.step();
  await surface.report.hears("Exo at work", ({ working }) => working);
  const worker = async () => (await exo.server.workers(context))[surface.session];
  await (await (await exo.server.host.registry(ServerRuntime, context)).value.runner(context))?.stop(surface.session);
  await surface.report.hears("Exo at rest", ({ working, helpers }) => !working && helpers === undefined);
  await sleep(3_000);
  assert.equal(await worker(), undefined);
  assert.equal(surface.report.heard.at(-1)?.working, false);

  const rested = await exo.surface();
  await rested.act("request", "one");
  (await rested.step()).answer(ends);
  await rested.ended("one");
  for (const over = Date.now() + 60_000; (await exo.server.workers(context))[rested.session] !== undefined;) {
    assert.ok(Date.now() < over, "the worker goes to sleep while the report is open");
    await sleep(100);
  }
});

/** What the bar, the live line, a screen reader of it and the circle say. */
const VOICES = `[document.querySelector(".exo-bar [role=status]").textContent, document.querySelector(".asking .doing>p")?.innerText ?? null, document.querySelector(".asking .doing [role=status]").textContent, document.querySelector(".exo-circle [role=img]").ariaLabel]`;
const RESUME = `[...document.querySelectorAll(".exo-bar button")].some((one) => one.ariaLabel === "Resume Exo" && one.checkVisibility())`;

void it("on the open surface, at 1100 and 390 wide, the circle and the live line show such a turn as any other, and rest at its end; paused, bar, circle and screen reader say finishing from the helper's work on, also after a reload, with Resume there", { skip }, async () => {
  for (const viewport of [WIDE, NARROW]) {
    const surface = await exo.surface();
    const page = await screenOf(exo.server, await personAt(exo.server, "Bob"), surface.session, viewport);
    const say = async (...voices: readonly unknown[]) => {
      await page.wait(`JSON.stringify(${VOICES}) === ${JSON.stringify(JSON.stringify(voices))}`).catch(async (error: unknown) => {
        throw new Error(`they say ${JSON.stringify(await page.browser.evaluate(VOICES))}, not ${JSON.stringify(voices)}`, { cause: error });
      });
    };
    try {
      let helper = await helped(surface);
      const bar = await page.browser.evaluate<string>(`document.querySelector(".exo-bar [role=status]").textContent`);
      await say(bar, null, "Exo is at rest", "Exo is at rest");
      helper.answer({ say: "It opens at ten." });
      const own = await surface.step();
      await say(bar, "Working", "Exo is working", "Exo is working");
      own.answer(ends);
      await say(bar, null, "Exo is at rest", "Exo is at rest");

      await surface.act("request", "second");
      (await surface.step()).answer({ run: SENDS.run.replace("scout", "second") });
      const both = [await surface.step(), await surface.step()];
      helper = both.find(isHelpers) ?? assert.fail("no helper");
      both.find((step) => !isHelpers(step))?.answer(ends);
      await surface.ended("second");
      assert.deepEqual(await surface.pause(true), { ok: true });
      const [FINISHES, FINISHING] = ["Exo is finishing. Then it pauses.", "Exo is finishing"];
      await say(FINISHES, null, FINISHING, FINISHING);
      await page.browser.reload();
      await say(FINISHES, null, FINISHING, FINISHING);
      assert.equal(await page.browser.evaluate(RESUME), true);
      helper.answer({ say: "Tram 22." });
      const last = await surface.step();
      await say(FINISHES, "Finishing: Working", FINISHING, FINISHING);
      assert.equal(await page.browser.evaluate(RESUME), true);
      last.answer(ends);
      await say("Exo is paused. It still answers when you write @Exo.", null, "Exo is paused", "Exo is paused");
      assert.deepEqual(page.errors(), []);
    } finally {
      await page.close();
    }
  }
});
