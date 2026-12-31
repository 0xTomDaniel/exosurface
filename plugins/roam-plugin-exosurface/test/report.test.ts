// roam-page-turns#acceptance-working: a page that has the report open once hears what becomes of each act, and of the
// session's own work only that Exo works. On a real Pi Roam server, with only the model scripted.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type Estimate, exo, notTheOwner, openEstimate, PRESS } from "../demo/estimate.ts";
import { follow, inWord, words } from "../demo/report-follower.ts";
import { type Answer, wordsOf } from "../demo/scripted-model.ts";
import { pressBehind } from "./press-behind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const followed = ({ page, session }: Estimate) => follow(page.server, page.as, session);

void it("tells an open page that a press is saved, taken when Exo begins and done, the same after a restart", { skip }, async () => {
  const estimate = await openEstimate("light", undefined, notTheOwner);
  try {
    const page = await followed(estimate);
    const { at, ...first } = page.heard.at(-1) ?? (await page.hears("anything", () => true));
    assert.deepEqual([at?.ref, at?.doing, first], ["total", "writing", { working: false, paused: false, causes: [], undelivered: [] }], "Exo drew the page, its last block the total");
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    const answer = estimate.model.hold();
    await estimate.press();
    await estimate.received(2);
    const taken = await page.hears("that Exo began", ({ working }) => working);
    const [cause = ""] = await estimate.delivered();
    assert.deepEqual(taken.causes.map((one) => [one.cause, one.kind, one.author, one.ref, one.state, one.ended]), [
      [cause, "press", { kind: "person", person: estimate.page.as.person, name: "Ann" }, "go", "taken", undefined],
    ]);
    answer();
    const done = await page.hears("the end", ({ causes }) => causes[0]?.ended !== undefined);
    assert.deepEqual([done.working, words(done)], [false, ["done"]]);
    assert.ok(Date.parse(done.causes[0]?.ended ?? "") > Date.parse(done.causes[0]?.saved ?? ""), "the time from saved to ended");
    const states = page.heard.flatMap(words);
    assert.deepEqual([...new Set(states)], ["saved", "taken", "done"], "every state, in this order");

    await estimate.rested();
    await estimate.restart();
    const later = await followed(estimate);
    assert.deepEqual(await later.hears("the report after a restart", () => true), done);
  } finally {
    await estimate.close();
  }
});

void it("gives each act of a turn its own state and end, says how the turn ended, and has the session's own work as work alone", { skip }, async () => {
  let does: "draws" | "nothing" | "breaks" | "words" = "draws";
  const estimate = await openEstimate("light", (request): Answer => {
    const last = request.messages.at(-1);
    if (last?.role === "user" && estimateAsked(last)) return exo(request);
    if (does === "words" && last?.role === "user") return { say: "It is 42." };
    if (last?.role !== "user" || !PRESS.test(wordsOf(last)) || does === "nothing") return { say: "" };
    return does === "breaks" ? { refuse: "the model is out of order" } : exo(request);
  });
  try {
    const page = await followed(estimate);
    const { model, session } = estimate;
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    /** Presses, and gives the report once that press has ended. */
    const pressed = async () => {
      const before = (await estimate.delivered()).length;
      await estimate.press();
      await estimate.deliveredAll(before + 1);
      const cause = (await estimate.delivered())[before];
      return page.hears("the end of a press", ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined));
    };

    // The session's own chat: Exo works, in a turn that no act here began.
    let free = model.hold();
    await estimate.chat("How are you?");
    await estimate.received(2);
    const behind = [await pressBehind(estimate), await pressBehind(estimate)];
    const waiting = await page.hears("two presses, and that Exo works", ({ working, causes }) => working && causes.length === 2);
    assert.deepEqual(words(waiting), ["saved", "saved"]);
    free();
    await page.hears("both taken", ({ working, causes }) => working && causes.every(({ state }) => state === "taken"));
    const both = await page.hears("both ended", ({ causes }) => causes.length === 2 && causes.every(({ ended }) => ended !== undefined));
    assert.deepEqual([both.working, words(both)], [false, ["nothingToAdd", "done"]], "Exo's one change names the second");
    assert.deepEqual(both.causes.map(({ cause }) => cause), behind);

    does = "nothing";
    assert.deepEqual(words(await pressed()), ["nothingToAdd"], "the newest ended one alone");
    await estimate.rested();

    free = model.hold();
    await estimate.press();
    await page.hears("that Exo began", ({ working }) => working);
    await estimate.page.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session })).stop({}, ctx), context);
    const stopped = await page.hears("the stop", ({ working }) => !working);
    assert.equal(words(stopped).at(-1), "stopped");
    free();
    await estimate.rested();

    does = "breaks";
    const broke = (await pressed()).causes.at(-1);
    assert.ok(broke && inWord(broke) === "failed: broke");
    assert.match(typeof broke.state === "object" ? broke.state.say : "", /Exo.*again/);
    assert.doesNotMatch(JSON.stringify(broke), /out of order/, "no tool output or working notes");
    await estimate.rested();

    does = "words";
    const left = await pressed();
    assert.deepEqual(words(left), ["failed: undelivered"], "the next press of the same person on the button clears the one that broke");
    assert.deepEqual(left.undelivered, [{ cause: left.causes[0]?.cause, text: "It is 42." }]);
    await estimate.rested();
    does = "nothing";
    assert.deepEqual(words(await pressed()), ["failed: undelivered", "nothingToAdd"], "an answer that is not on the surface stays");
  } finally {
    await estimate.close();
  }
});

const estimateAsked = (message: Parameters<typeof wordsOf>[0]) => wordsOf(message).includes("Draw an estimate.");
