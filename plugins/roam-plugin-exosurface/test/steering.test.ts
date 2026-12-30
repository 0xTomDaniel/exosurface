// What a person does while Exo works reaches it at its next step, in the round under way; during its very last answer it begins
// a round of its own. Read from the requests the model received and from the report.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { changes, ends, exoInSteps, type Kind, KINDS, reads, replies } from "./exo-steps.ts";

let exo: Awaited<ReturnType<typeof exoInSteps>>;
before(async () => { exo = await exoInSteps(); });
after(() => exo.close());

void it("roam-page-turns#acceptance-queued-pages: an edit, a comment, a request, one about selected blocks and a press sent while Exo is between two steps are each in its next request, and end as acts of their own", async () => {
  const next: Partial<Record<Kind, unknown>> = {};
  const last: Partial<Record<Kind, unknown>> = {};
  for (const kind of KINDS) {
    const surface = await exo.surface();
    await surface.act("request", "first");
    const one = await surface.step();
    await surface.act(kind, "second");
    one.answer(reads);
    const two = await surface.step();
    next[kind] = two.acts;
    two.answer(ends);
    if (!two.acts.includes("second")) (await surface.step()).answer(ends);
    last[kind] = await surface.ended("first", "second");
  }
  const each = <T,>(value: T) => Object.fromEntries(KINDS.map((kind) => [kind, value]));
  assert.deepEqual(last, each({ first: "nothingToAdd", second: "nothingToAdd" }));
  assert.deepEqual(next, each(["first", "second"]), "the acts in the request after the step");
});

void it("roam-page-turns#acceptance-queued-pages: an edit, a comment, a request, one about selected blocks and a press sent during Exo's last answer each begin a round of their own, once", async () => {
  const seen: Partial<Record<Kind, unknown>> = {};
  for (const kind of KINDS) {
    const surface = await exo.surface();
    await surface.act("request", "first");
    (await surface.step()).answer(changes("museum", "one", "two"));
    const final = await surface.step();
    await surface.act(kind, "second");
    final.answer(ends);
    const own = await surface.step();
    own.answer(changes("tram", "one", "two"));
    (await surface.step()).answer(ends);
    const states = await surface.ended("first", "second");
    const { blocks, rounds } = await surface.page.round();
    seen[kind] = [own.acts, states, blocks.map(({ ref }) => ref), rounds.length];
  }
  assert.deepEqual(seen, Object.fromEntries(KINDS.map((kind) => [kind, [["first", "second"], { first: "done", second: "done" }, ["tram"], 1]])));
});

type Surface = Awaited<ReturnType<typeof exo.surface>>;
/** The words Exo said outside the surface that the page shows, by the act they are for. */
const outside = async ({ report }: Surface) => Object.fromEntries((await report.hears("the report", () => true)).undelivered.map(({ cause, text }) => [cause, text]));
/** What Exo is told last of its words outside the surface: the acts they were for. */
const sentBackFor = (words: readonly string[]) => [...(words.findLast((one) => one.includes("only on this surface")) ?? "").matchAll(/"ref":"([^"]+)"/g)].map(([, ref]) => ref);
/** What Exo did for each act on `ref`: the lines it changed and what it wrote in comments. */
const responses = async ({ document }: Surface, ref: string) => {
  const told = await document.responses({ ref }, context);
  assert.ok(told.ok, JSON.stringify(told));
  return Object.fromEntries(told.responses.map(({ cause, blocks, comments }) => [cause, [...blocks.map((block) => block.ref), ...comments.map(({ text }) => text)]]));
};

void it("roam-page-turns#acceptance-at-work: a comment and then a finished change, made between two steps, are both in Exo's next request, once each and in that order; Exo is shown at work on them, and each ends by itself", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("comment", "second");
  await surface.act("look", "third");
  one.answer(reads);
  const two = await surface.step();
  assert.deepEqual(two.acts, ["first", "second", "third"]);
  await surface.report.hears("Exo at work on all three", () => ["first", "second", "third"].every((cause) => surface.states()[cause] === "taken"));
  two.answer(replies("t second", "Answer to second"));
  (await surface.step()).answer(changes("tram", "one", "for first", "first"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second", "third"), { first: "done", second: "answered", third: "nothingToAdd" });
});

void it("shared-page#acceptance-steer: a correction made while Exo is at a draft of several lines is in the finished draft with all that was asked for first, and its comment has its own response", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  (await surface.step()).answer(changes("museum", "one", "drafted", "first"));
  const two = await surface.step();
  await surface.act("comment", "second"); // On lunch, which is not drafted yet.
  two.answer(changes("tram", "one", "drafted", "first"));
  const three = await surface.step();
  assert.deepEqual(three.acts, ["first", "second"]);
  three.answer(changes("lunch", "one", "corrected", "second"));
  (await surface.step()).answer(changes("dinner", "one", "drafted", "first"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "done" });
  const words = Object.fromEntries((await surface.page.read()).blocks.map((block) => [block.ref, block.words[""]]));
  assert.deepEqual(["museum", "lunch", "tram", "dinner"].map((ref) => words[ref]), ["museum drafted", "lunch corrected", "tram drafted", "dinner drafted"]);
  assert.deepEqual(await responses(surface, "lunch"), { second: ["lunch"] });
});

void it("rule: a reply that joins after Exo answered its thread is not answered by that answer", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer(replies("t first", "Answer to first"));
  const two = await surface.step();
  await surface.reply("second", "t first");
  two.answer(reads);
  (await surface.step()).answer({ say: "Answer to second, outside" });
  const back = await surface.step();
  assert.deepEqual(sentBackFor(back.words), ["lunch"]);
  back.answer(replies("t first", "Answer to second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "answered", second: "answered" });
  assert.deepEqual(await outside(surface), {});
});

void it("shared-page#acceptance-two-responses: of two comments in one thread each has its own reply and change", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer(replies("t first", "Answer to first"));
  const two = await surface.step();
  await surface.reply("second", "t first");
  two.answer(changes("museum", "one", "for first", "first"));
  (await surface.step()).answer(replies("t first", "Answer to second"));
  (await surface.step()).answer(changes("dinner", "one", "for second", "second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "done" });
  assert.deepEqual(await responses(surface, "lunch"), { first: ["museum", "Answer to first"], second: ["dinner", "Answer to second"] });
});

void it("shared-page#acceptance-two-responses: a change that names no act while two are open is refused with both, and what is then named for one is undone alone", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer(changes("museum", "one", "for first"));
  const two = await surface.step();
  await surface.act("request", "second");
  two.answer(reads);
  (await surface.step()).answer(changes("dinner", "one", "for second"));
  const refused = await surface.step();
  const said = refused.words.findLast((one) => one.includes("Nothing was changed")) ?? "";
  for (const part of ["Nothing was changed", "first", "comment, lunch", "second", "request, tram"]) assert.ok(said.includes(part), `${part} in ${said}`);
  refused.answer(changes("dinner", "one", "for second", "second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "done" });
  const told = await surface.document.responses({ ref: "lunch" }, context);
  const [response] = told.ok ? told.responses : [];
  assert.ok(response);
  await surface.page.act({ do: "undo", rounds: response.rounds, refs: response.blocks.map(({ ref }) => ref), cause: response.cause });
  const words = Object.fromEntries((await surface.page.read()).blocks.map((block) => [block.ref, block.words[""]]));
  assert.deepEqual([words["museum"], words["dinner"]], ["museum one", "dinner for second"]);
});

void it("shared-page#acceptance-two-responses: a request about two selected blocks that joins Exo's round is one act, with one end and one undo, and no comment", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer(changes("tram", "one", "for first"));
  const two = await surface.step();
  await surface.act("selection", "second");
  two.answer(reads);
  const joined = await surface.step();
  assert.deepEqual(joined.acts, ["first", "second"]);
  joined.answer(changes("museum", "one", "for second"));
  const refused = await surface.step();
  assert.match(refused.words.findLast((one) => one.includes("Nothing was changed")) ?? "", /request, museum and dinner/);
  refused.answer(changes("museum", "one", "for second", "second"));
  (await surface.step()).answer(changes("dinner", "one", "for second", "second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "done" });
  const { responses: told = [] } = await surface.page.round();
  assert.deepEqual(told.map(({ cause, blocks, comments }) => [cause, blocks.map(({ ref }) => ref), comments]), [["first", ["tram"], []], ["second", ["museum", "dinner"], []]]);
  const response = told[1];
  assert.ok(response);
  await surface.page.act({ do: "undo", rounds: response.rounds, refs: response.blocks.map(({ ref }) => ref), cause: response.cause });
  const words = Object.fromEntries((await surface.page.read()).blocks.map((block) => [block.ref, block.words[""]]));
  assert.deepEqual([words["museum"], words["dinner"], words["tram"]], ["museum one", "dinner one", "tram for first"]);
});

void it("keeps Exo's words for the act they were for when Exo then changes the surface for one that joined", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer({ say: "Answer to first, outside" });
  const back = await surface.step();
  await surface.act("request", "second");
  back.answer(reads);
  (await surface.step()).answer(changes("tram", "one", "two", "second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "failed: undelivered", second: "done" });
  assert.deepEqual(await outside(surface), { first: "Answer to first, outside" });
});

void it("sends Exo back once more for an act that joined later, and shows each act its own words", async () => {
  const surface = await exo.surface();
  await surface.act("comment", "first");
  (await surface.step()).answer({ say: "Answer to first, outside" });
  const back = await surface.step();
  assert.deepEqual(sentBackFor(back.words), ["lunch"]);
  await surface.act("request", "second");
  back.answer(reads);
  (await surface.step()).answer({ say: "Answer to second, outside" });
  const again = await surface.step();
  assert.deepEqual(sentBackFor(again.words), ["tram"]);
  again.answer({ say: "Answer to second, said again" });
  assert.deepEqual(await surface.ended("first", "second"), { first: "failed: undelivered", second: "failed: undelivered" });
  assert.deepEqual(await outside(surface), { first: "Answer to first, outside", second: "Answer to second, said again" });
});

void it("a round that breaks takes along what joined it, and the person's own words are asked again without typing them anew", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("comment", "second");
  one.answer(reads);
  (await surface.step()).answer({ refuse: "out of order" });
  assert.deepEqual(await surface.ended("first", "second"), { first: "failed: broke", second: "failed: broke" });
  const { comment } = await (await exo.server.client(exo.ann, context)).get(SurfaceActs, { session: surface.session }, context);
  assert.deepEqual(await comment({ cause: "again", page: "a page", message: "m second", text: "About second", on: { thread: "t second" } }, context), { ok: true });
  const step = await surface.step();
  assert.equal(step.acts.at(-1), "again");
  step.answer(replies("t second", "Answer to second"));
  (await surface.step()).answer(ends);
  assert.equal((await surface.ended("again"))["again"], "answered");
});

void it("an act that joined is neither lost nor done twice when the worker dies as Exo begins on it", async () => {
  const surface = await exo.surface();
  await surface.act("request", "first");
  const one = await surface.step();
  await surface.act("comment", "second");
  one.answer(reads);
  await surface.step();
  const worker = (await exo.server.workers(context))[surface.session];
  assert.ok(worker?.status === "running");
  process.kill(worker.pid, "SIGKILL");
  const again = await surface.step();
  assert.deepEqual(again.acts, ["first", "second"]);
  again.answer(changes("tram", "one", "two", "first"));
  (await surface.step()).answer(replies("t second", "Answer to second"));
  (await surface.step()).answer(ends);
  assert.deepEqual(await surface.ended("first", "second"), { first: "done", second: "answered" });
});

for (const where of ["waiting for Exo's next step", "in the turn already"]) {
  void it(`roam-page-turns#acceptance-restart: a press, a comment and a finished change that are ${where} when the server ends are neither lost nor done twice, and each has its own end`, async () => {
    const surface = await exo.surface();
    const all = ["first", "press", "comment", "look"];
    await surface.act("request", "first");
    const one = await surface.step();
    for (const kind of ["press", "comment", "look"] as const) await surface.act(kind, kind);
    if (where === "in the turn already") {
      one.answer(reads);
      assert.deepEqual((await surface.step()).acts, all);
    }
    await exo.restart();
    let next = await surface.step();
    if (next.acts.length === 1) {
      next.answer(reads);
      next = await surface.step();
    }
    assert.deepEqual(next.acts, all);
    next.answer(changes("museum", "one", "for the press", "press"));
    (await surface.step()).answer(replies("t comment", "Answer to the comment"));
    (await surface.step()).answer(changes("tram", "one", "for the request", "first"));
    const last = await surface.step();
    assert.deepEqual(last.acts, all);
    last.answer(ends);
    const report = await follow(exo.server, exo.ann, surface.session);
    const { causes } = await report.hears("every end", ({ causes }) => all.every((cause) => causes.some((act) => act.cause === cause && act.ended !== undefined)));
    assert.deepEqual(Object.fromEntries(causes.map((act) => [act.cause, inWord(act)])), { first: "done", press: "done", comment: "answered", look: "nothingToAdd" });
  });
}
