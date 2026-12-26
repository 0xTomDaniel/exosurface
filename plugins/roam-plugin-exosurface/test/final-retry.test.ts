// roam-page-turns#acceptance-final-retry: an answer Exo writes outside the surface gets one private correction in the same
// turn, and only its answer on the surface counts. Read from the requests the model received and from the open page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { drawTotal, type Estimate, exo, openEstimate, PRESS } from "../demo/estimate.ts";
import { onSurface, outside, told, watchWords } from "../demo/outside.ts";
import { type Script, wordsOf } from "../demo/scripted-model.ts";
import { SurfaceStore } from "../store.ts";
import { killWorker } from "./kill-worker.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

/** The answers kept for the visible fallback. */
const undelivered = ({ page, session }: Estimate, server = page.server) =>
  server.host.root(async (ctx) => (await (await ctx.get(SurfaceStore, {})).undelivered.ofSession.page({ session }, 10, ctx)).items, context);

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
    assert.equal(await browser.evaluate("document.querySelectorAll('.exo-metric-value').length"), 1);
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
    // The cause is the press's own: its dispatch row answers to it, and the press is not taken again.
    const { page: { server, as }, session } = estimate;
    const act = await server.host.root(async (ctx) => {
      const press = { cause: kept.causes[0] ?? "", revision: 1, action: null };
      return (await ctx.get(SurfaceStore, {})).press({ session, person: as.person, name: as.name, press }, ctx);
    }, context);
    assert.deepEqual([act.kind, act.ref], ["press", "go"]);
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
    await estimate.press(); // Waits behind the first, so Pi Roam goes on to it and takes no correction for the first.
    await estimate.page.browser.wait("!document.querySelector('.exo-canvas').inert");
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
    leaving.resolve(undefined); // The worker gets Exo's words while its server closes.
    server = await server.restart(context);
    await corrected.promise;
    assert.equal(told(estimate.model.requests.at(-1)).length, 1, "one correction");
    assert.deepEqual((await undelivered(estimate, server)).map(({ text }) => text), [answer]);
  } finally {
    await estimate.close();
    await server.close(context);
  }
});

void it("keeps a subagent from changing the surface, which it can read, and lets Exo change it", { skip }, async () => {
  const tool = "exosurface__surfaces__tools";
  const task = "Look at the estimate.";
  const helper = `const { revision } = await tools.${tool}__read({});
    let refused = "";
    try { await tools.${tool}__update({ baseRevision: revision, delete: ["estimate"] }); } catch (error) { refused = error.message; }
    return { offersRead: "${tool}__read" in tools, offersUpdate: "${tool}__update" in tools, revision, refused };`;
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
    assert.match(answer, /offersUpdate\W+false/, answer);
    assert.match(answer, /revision\W+[1-9]/, "it read the surface");
    assert.match(answer, /refused\W+\w/, "it could not call update");
  } finally {
    await estimate.close();
  }
});
