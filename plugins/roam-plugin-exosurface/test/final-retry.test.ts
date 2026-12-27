// roam-page-turns#acceptance-final-retry: an answer Exo writes outside the surface gets one private correction in the same
// turn, and only its answer on the surface counts. Read from the requests the model received and from the open page.
import assert from "node:assert/strict";
import { globSync } from "node:fs";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { drawTotal, type Estimate, exo, openEstimate, PRESS } from "../demo/estimate.ts";
import { onSurface, outside, told, watchWords } from "../demo/outside.ts";
import { type Script, wordsOf } from "../demo/scripted-model.ts";
import { StoreObject } from "../surface-store.ts";
import { killWorker } from "./kill-worker.ts";
import { storedAct, storedRows } from "./stored.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** The answers kept for the visible fallback. */
const undelivered = ({ page, session }: Estimate, server = page.server) =>
  server.host.root(async (ctx) => (await (await ctx.get(StoreObject, {})).undelivered.ofSession.page({ session }, 10, ctx)).items, context);

/** How long the session's worker took to settle its last ending, in ms, as Pi Roam's own record of the task has it. */
function endingTook(dataDir: string, session: string): number {
  const [file = ""] = globSync(`**/workers/${session}/store.sqlite`, { cwd: dirname(dataDir) });
  const database = new DatabaseSync(join(dirname(dataDir), file), { readOnly: true });
  try {
    const last = `SELECT record FROM "pi.harness.durable:tasks" WHERE kind = 'exosurface.surfaces.ending' ORDER BY id DESC LIMIT 1`;
    const { startedAt, endedAt } = JSON.parse(String(database.prepare(last).get()?.["record"])) as { startedAt: number; endedAt: number };
    return endedAt - startedAt;
  } finally {
    database.close();
  }
}

/** Presses while Exo works, until Pi Roam has accepted the act to follow. Gives its cause. */
async function pressBehind(estimate: Estimate): Promise<string> {
  const before = (await estimate.delivered()).length;
  await estimate.press();
  await estimate.page.browser.wait("!document.querySelector('.exo-canvas').inert");
  const cause = (await estimate.delivered())[before] ?? "";
  const { page: { server }, session } = estimate;
  const end = Date.now() + 20_000;
  for (;;) {
    const acceptedAt = storedAct(server.dataDir, session, cause)?.["acceptedAt"] ?? undefined;
    if (acceptedAt !== undefined) return cause;
    assert.ok(Date.now() < end, "the press was not accepted within 20 s");
    await sleep(20);
  }
}

void it("corrects an answer outside the surface once, and the open page shows only the answer on it", { skip }, async () => {
  const wrong = outside("Six of them come to 42 in all.", onSurface);
  let exoDoes: "words" | "a change, then words" | "nothing" = "words";
  const estimate = await openEstimate("light", (request) => {
    const last = request.messages.at(-1);
    if (exoDoes === "nothing") return { say: "" };
    // Its answer is on the surface by then: a closing remark is no second answer.
    if (last?.role === "tool" && told(request).length > 0) return { say: "Done." };
    if (exoDoes === "a change, then words") {
      if (last?.role === "tool") return { say: "All of them come to 42 again." };
      if (last && PRESS.test(wordsOf(last))) return drawTotal("soon");
    }
    return wrong(request);
  });
  try {
    const { browser, server } = estimate.page;
    const words = await watchWords(estimate);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await estimate.total("42");
    await estimate.ended(3); // The drawing, the answer outside and the remark after the one on the surface.
    await estimate.rested();

    const corrections = told(estimate.model.requests.at(-1));
    assert.equal(corrections.length, 1, "one correction");
    assert.match(corrections[0] ?? "", /only on this surface/);
    assert.equal(estimate.turns().length, 3, "the drawing, the press and its correction: nothing sent again");

    exoDoes = "a change, then words";
    await estimate.press();
    await estimate.ended(4);
    await estimate.rested();
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction, also after a change on the surface");
    assert.equal(await estimate.shown(), "42");

    exoDoes = "nothing";
    await estimate.press();
    await estimate.ended(6);
    await estimate.rested();
    assert.equal(estimate.turns().length, 6, "no correction for a silent end");

    assert.deepEqual(await undelivered(estimate), [], "nothing is left for a fallback");
    assert.equal(await browser.evaluate("person.totals().length"), 1);
    const shown = await words();
    assert.match(shown, /42[^]*soon[^]*42/);
    assert.doesNotMatch(shown, /of them come|Done|only on this surface|error/i);
    assert.deepEqual(browser.errors, []);
    assert.deepEqual(server.errors, []);
  } finally {
    await estimate.close();
  }
});

void it("gives no second correction, also when the session's worker dies in between", { skip }, async () => {
  const asked = Promise.withResolvers<undefined>();
  const killed = Promise.withResolvers<undefined>();
  const again = `It is 42. ${"Every line of the reckoning, in full. ".repeat(2_000)}The end.`;
  const estimate: Estimate = await openEstimate("light", outside("Six of them come to 42 in all.", async () => {
    asked.resolve(undefined);
    await killed.promise;
    return { say: again };
  }));
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await asked.promise; // Exo has its correction and is answering it.
    await killWorker();
    killed.resolve(undefined);
    await estimate.ended(3);
    await estimate.rested();

    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    assert.equal(await estimate.shown(), "none yet", "nothing was drawn");
    const [kept, ...more] = await undelivered(estimate);
    assert.deepEqual(more, []);
    assert.equal(kept?.text, again, "the last words, whole");
    assert.deepEqual(kept.causes.length, 1);
    // The cause is the press's own: its dispatch row answers to it.
    const act = storedAct(estimate.page.server.dataDir, estimate.session, kept.causes[0] ?? "");
    assert.deepEqual([act?.["kind"], act?.["ref"]], ["press", '"go"']);
  } finally {
    await estimate.close();
  }
});

void it("keeps the words of a turn that gets no answer after them, each under its own press", { skip }, async () => {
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
  const estimate = await openEstimate("light", async (request) => {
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
  try {
    const texts = async () => (await undelivered(estimate)).map(({ text }) => text);
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await asked.promise;
    await pressBehind(estimate); // So Pi Roam goes on to it and takes no correction for the first.
    queued.resolve(undefined);
    await estimate.total("42");
    await estimate.rested();
    assert.deepEqual(await texts(), ["Answer 1"], "the second press was corrected and answered on the surface");

    await estimate.press();
    await estimate.ended(5);
    await estimate.rested();
    assert.deepEqual(await texts(), ["Answer 1", "Answer 3"], "the turn failed after its correction");

    asked = Promise.withResolvers();
    await estimate.press();
    await asked.promise;
    const { page: { server }, session } = estimate;
    await server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
    stopped.resolve(undefined);
    await estimate.rested();
    const kept = await undelivered(estimate);
    assert.deepEqual(kept.map(({ text }) => text), ["Answer 1", "Answer 3", "Answer 4"], "stopped after its correction");
    assert.equal(new Set(kept.flatMap(({ causes }) => causes)).size, 3, "each under its own press");
  } finally {
    await estimate.close();
  }
});

void it("corrects a turn that answers several presses once, and keeps its words under each of them", { skip }, async () => {
  const words = "Both come to 42.";
  let draws = false;
  const estimate = await openEstimate("light", outside(words, () => (draws ? drawTotal("42") : { say: "" })));
  try {
    const kept = async () => (await undelivered(estimate)).map(({ causes, text }) => ({ causes, text }));
    /** One press Exo works on and two behind it, which Pi Roam gives Exo as one turn. */
    const threePresses = async () => {
      const [asked, sent] = [estimate.turns().length, (await estimate.delivered()).length];
      const answer = estimate.model.hold();
      await estimate.press();
      await estimate.received(asked + 1);
      const behind = [await pressBehind(estimate), await pressBehind(estimate)];
      answer();
      await estimate.received(asked + 4); // The three presses and the one correction.
      await estimate.rested();
      assert.equal(estimate.turns().length, asked + 4, "one correction for the two presses");
      assert.equal(told(estimate.model.requests.at(-1)).length, 1);
      return { first: { causes: [(await estimate.delivered())[sent]], text: words }, both: { causes: behind, text: words } };
    };
    const { first, both } = await threePresses();
    assert.deepEqual(await kept(), [first, both], "the turn's words name both presses");

    draws = true;
    const answered = await threePresses();
    assert.equal(await estimate.shown(), "42");
    assert.deepEqual(await kept(), [first, both, answered.first], "one answer on the surface answers both");
    // The change names the first of the two; its round, the same as in the transcript, finds the other.
    const operations = [...storedRows(estimate.page.server.dataDir, estimate.session)].filter(([key]) => key.startsWith("operations exo"));
    const made = operations.map(([, body]) => JSON.parse(body) as { revision: number; round: number; cause: string | null });
    assert.deepEqual(made.map(({ revision, cause }) => ({ revision, cause })).sort((one, two) => one.revision - two.revision), [
      { revision: 1, cause: null }, // Drawn as the person's own chat asked.
      { revision: 2, cause: answered.both.causes[0] },
    ]);
  } finally {
    await estimate.close();
  }
});

void it("keeps the words and gives the correction once the server is back, when it goes away as a turn ends", { skip }, async () => {
  const pressed = Promise.withResolvers<undefined>();
  const leaving = Promise.withResolvers<undefined>();
  const corrected = Promise.withResolvers<undefined>();
  const answer = "Six of them come to 42 in all.";
  const estimate = await openEstimate("light", async (request) => {
    const last = request.messages.at(-1);
    if (last && PRESS.test(wordsOf(last))) {
      pressed.resolve(undefined);
      await leaving.promise;
    }
    return outside(answer, () => {
      corrected.resolve(undefined);
      return { say: "" };
    })(request);
  });
  let { server } = estimate.page;
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.press();
    await pressed.promise;
    const back = server.restart(context);
    leaving.resolve(undefined); // The worker gets Exo's words once its server has begun to close.
    server = await back;
    await corrected.promise;
    assert.ok(endingTook(server.dataDir, estimate.session) >= 1_000, "the server was away: the words waited to be sent again");
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    assert.deepEqual((await undelivered(estimate, server)).map(({ text }) => text), [answer]);
  } finally {
    await estimate.close();
    await server.close(context);
  }
});

void it("keeps the words of an Exo that may only read the surface, corrects it once and ends the turn", { skip }, async () => {
  const answer = "Six of them come to 42 in all.";
  const estimate = await openEstimate("light", outside(answer, () => ({ say: "" })));
  try {
    await estimate.role("exo", "viewer");
    await estimate.press();
    await estimate.ended(2); // The drawing and the answer outside.
    await estimate.rested();
    assert.deepEqual((await undelivered(estimate)).map(({ text }) => text), [answer]);
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    await estimate.ended(3);
  } finally {
    await estimate.close();
  }
});

void it("keeps a subagent from changing the surface, which it can read, and lets Exo change it", { skip }, async () => {
  const tool = "exosurface__surfaces__tools";
  const task = "Look at the estimate.";
  const helper = `const { revision } = await tools.${tool}__read({});
    let refused = "";
    try { await tools.${tool}__change({ revision, edits: [{ ref: "title", old: "Estimate", new: "Mine" }] }); } catch (error) { refused = error.message; }
    return { offersRead: "${tool}__read" in tools, offersChange: ["insert", "change"].some((name) => "${tool}__" + name in tools), revision, refused };`;
  let answer = "";
  const estimate = await openEstimate("light", (request) => {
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
  try {
    await estimate.press();
    await estimate.total("42");
    await estimate.rested();
    assert.match(answer, /offersRead\W+true/, answer);
    assert.match(answer, /offersChange\W+false/, answer);
    assert.match(answer, /revision\W+[1-9]/, "it read the surface");
    assert.match(answer, /refused\W+\w/, "it could not call change");
  } finally {
    await estimate.close();
  }
});
