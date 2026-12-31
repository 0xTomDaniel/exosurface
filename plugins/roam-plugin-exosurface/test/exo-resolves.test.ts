// Exo resolves a comment's thread and opens it again, with its own tool in real turns on Pi Roam's offline test server; only the
// model is scripted. What people see of it is read from their open pages, and what Exo is told from what its script gives back.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { TOOLS } from "../demo/estimate.ts";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { screenOf } from "./comments/screen.ts";
import { changes, ends, exoInSteps, reads, replies } from "./exo-steps.ts";
import { exoTurns, type Step } from "./exo-turns.ts";
import { resolvedAnew } from "./stored.ts";
import { personAt } from "./support.ts";
import { line } from "./write-back-surfaces.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let turns: Awaited<ReturnType<typeof exoTurns>>;
before(async () => {
  turns = await exoTurns();
  // The first turn and the first tool of a server are slow.
  await (await turns.surface("Zed", line("first", "First"))).ask("first", `await tools.${TOOLS}__read({}); return {};`);
});
after(() => turns.close());

/** Exo calls one tool; the script gives back what it answered, or why it was refused. */
const calls = (tool: string, asked: object) => `return await (async () => tools.${TOOLS}__${tool}(${JSON.stringify(asked)}))().catch((error) => ({ refused: String(error.message) }));`;
const resolves = (thread: string, resolved = true) => calls("resolve", { thread, resolved });

async function trip(name: string) {
  const surface = await turns.surface(name, line("museum", "Museum on Monday"), line("tram", "Tram"));
  const { session, person, page, acts, during } = surface;
  const held = await (await turns.server.client(person, context)).get(SurfaceThreads, { session }, context);
  return {
    ...surface,
    comment: async (cause: string, text: string, on: { block: string; thread: string } | { thread: string }, ...steps: Step[]) => {
      const { comment } = await acts();
      return during(cause, () => comment({ cause, page: "a page", message: `m ${cause}`, text, on }, context), steps);
    },
    /** The person changes the museum's line and leaves it. */
    edits: async (cause: string, old: string, to: string, ...steps: Step[]) => {
      const changed = await page.act({ do: "text", ref: "museum", old, new: to });
      assert.ok(changed.ok);
      const { look } = await acts();
      return during(cause, () => look({ cause, page: "a page", at: changed.revision, finished: ["museum"] }, context), steps);
    },
    /** The resolved threads and who resolved each, once they are so many. */
    resolved: async (count: number) =>
      (await until(held.resolved, (now) => now.length === count, within(`${String(count)} resolved`, context))).map(({ thread, by }) => [thread, by?.kind === "person" ? by.name : by?.kind]),
  };
}

void it("shared-page#acceptance-exo-takes-back: Exo's own remark no longer holds after an edit, and Exo resolves it: everyone sees one line that names Exo, and a person reopens it", { skip }, async () => {
  const { person, session, edits } = await trip("Ann");
  const [begun] = await edits("first", "Monday", "Sunday", calls("comment", { ref: "museum", text: "Closed on Sundays." }));
  const thread = begun?.thread ?? "";
  const hers = await screenOf(turns.server, person, session);
  const his = await screenOf(turns.server, await personAt(turns.server, "Bob"), session);
  try {
    // Bob opens the surface for the first time, so nothing there is new to him.
    await hers.click("Comments on Museum on Sunday, 1 new");
    await his.click("Comments on Museum on Sunday");
    for (const one of [hers, his]) await one.waitFor("Resolve this thread");
    assert.deepEqual(await edits("second", "Sunday", "Tuesday", resolves(thread)), [{ thread }]);
    for (const one of [hers, his]) {
      await one.marked("museum", "");
      await one.waitFor("Reopen this thread");
      await one.reload();
      await one.click("Comment on Museum on Tuesday, 1 resolved");
      await one.shows("Resolved by Exo · Closed on Sundays.");
      assert.equal(await one.browser.evaluate(`document.querySelector(".exo-bar [role=status]").textContent`), "Exo can edit here. A purple edge marks its changes.");
    }
    await hers.click("Resolved by Exo: Closed on Sundays.");
    await hers.click("Reopen this thread");
    for (const one of [hers, his]) await one.marked("museum", "1");
    await hers.click("Resolve this thread");
    await his.waitFor("Resolved by Ann: Closed on Sundays.");
  } finally {
    await Promise.all([hers.close(), his.close()]);
  }
});

void it("shared-page#acceptance-exo-resolve-asked: asked in the thread itself, Exo resolves what a person began, and its page names Exo", { skip }, async () => {
  const { person, session, comment } = await trip("Cleo");
  await comment("ask", "Is it far?", { block: "tram", thread: "far" });
  const hers = await screenOf(turns.server, person, session);
  try {
    await comment("close", "Settled, please close this.", { thread: "far" }, calls("reply", { thread: "far", text: "Closed." }), resolves("far"));
    await hers.marked("tram", "");
    await hers.click("Comment on Tram, 1 resolved");
    await hers.shows("Resolved by Exo · Is it far?");
  } finally {
    await hers.close();
  }
});

void it("shared-page#acceptance-exo-resolve-asked: a request is a person's word too, also one that comes in while Exo works on an edit, and after a restart; Exo opens the thread again the same way", async () => {
  const { comment, ask, resolved } = await trip("Dora");
  await comment("ask", "Is it far?", { block: "tram", thread: "far" });
  assert.deepEqual(await ask("close", resolves("far")), [{ thread: "far" }]);
  assert.deepEqual(await resolved(1), [["far", "exo"]]);
  assert.deepEqual(await ask("open", resolves("far", false)), [{ thread: "far" }]);
  assert.deepEqual(await resolved(0), []);

  const exo = await exoInSteps();
  try {
    const settled = await exo.surface();
    await settled.act("comment", "asked");
    (await settled.step()).answer({ run: resolves("t asked") });
    (await settled.step()).answer(ends);
    assert.deepEqual(await settled.ended("asked"), { asked: "answered" }, "to resolve it answers what was asked in the thread");

    const surface = await exo.surface();
    await surface.act("comment", "asked");
    (await surface.step()).answer(ends);
    await surface.ended("asked");
    await surface.act("look", "edit");
    const one = await surface.step();
    one.answer({ run: resolves("t asked") });
    const two = await surface.step();
    assert.match(two.words.at(-1) ?? "", /refused/);
    await surface.act("request", "close");
    two.answer(reads);
    const three = await surface.step();
    assert.deepEqual(three.acts.slice(-2), ["edit", "close"]);
    await exo.restart();
    // The turn goes on in the new worker, with the request that was open when it stopped.
    const four = await surface.step();
    four.answer({ run: calls("resolve", { thread: "t asked", resolved: true, answers: "close" }) });
    const five = await surface.step();
    assert.doesNotMatch(five.words.at(-1) ?? "", /refused/);
    five.answer(ends);
    const of = async () => (await (await exo.server.client(exo.ann, context)).get(SurfaceThreads, { session: surface.session }, context)).resolved;
    const [row] = await until(await of(), (now) => now.length === 1, within("the thread resolved", context));
    assert.deepEqual([row?.thread, row?.by?.kind], ["t asked", "exo"]);

    // An older plugin knows nothing of who: it opens the thread and resolves it again in its own table alone.
    resolvedAnew(exo.server.dataDir, surface.session, "t asked");
    await exo.restart();
    const [later] = await until(await of(), (now) => now.length === 1, within("the thread resolved by the older plugin", context));
    assert.deepEqual([later?.thread, later?.by, (later?.at ?? 0) > (row?.at ?? 0)], ["t asked", undefined, true]);
  } finally {
    await exo.close();
  }
});

void it("shared-page#acceptance-exo-resolve-refused: in a turn that nobody asked in, Exo is refused a thread with a person's words, with the reason, and it stays as it was; its own it may resolve and open", async () => {
  const { page, acts, during, comment, edits, resolved } = await trip("Eve");
  await comment("ask", "Is it far?", { block: "tram", thread: "far" });
  const [edited] = await edits("edit", "Monday", "Sunday", resolves("far"));
  assert.match(edited?.refused ?? "", /a person has written in this thread/);
  assert.ok((await page.act({ do: "insert", block: { ref: "go", type: "button", text: true, value: { action: "book", sends: [], look: "primary" } }, words: { "": "Book it" }, parent: null, before: null })).ok);
  const { press } = await acts();
  const [pressed] = await during("press", () => press({ cause: "press", page: "a page", ref: "go" }, context), [resolves("far")]);
  assert.match(pressed?.refused ?? "", /a person has written in this thread/);
  assert.deepEqual(await resolved(0), []);

  const [begun] = await edits("own", "Sunday", "Tuesday", calls("comment", { ref: "museum", text: "Closed on Sundays." }));
  const thread = begun?.thread ?? "";
  await edits("close", "Tuesday", "Friday", resolves(thread));
  assert.deepEqual(await resolved(1), [[thread, "exo"]]);
  await edits("open", "Friday", "Sunday", resolves(thread, false));
  assert.deepEqual(await resolved(0), []);
  await comment("answer", "We go anyway", { thread });
  const [answered] = await edits("again", "Sunday", "Monday", resolves(thread));
  assert.match(answered?.refused ?? "", /a person has written in this thread/);
  const [none] = await edits("none", "Monday", "Sunday", resolves("no such thread"));
  assert.match(none?.refused ?? "", /no longer there/);

  // A reply would open the thread, which is what was refused: Exo is not sent to one.
  await comment("close it", "Settled, please close this.", { thread: "far" }, resolves("far"));
  assert.deepEqual(await resolved(1), [["far", "exo"]]);
  const [reopened] = await edits("reopen", "Sunday", "Friday", resolves("far", false));
  assert.match(reopened?.refused ?? "", /a person has written in this thread.*Leave the thread as it is\.(?!.*reply)/s);
  assert.deepEqual(await resolved(1), [["far", "exo"]]);
});

void it("rule: to resolve or open a thread answers a finished change, and a comment only in that very thread; a request or a press it does not answer: Exo's words outside the surface go back all the same", async () => {
  const exo = await exoInSteps();
  try {
    const surface = await exo.surface();
    await surface.act("request", "first");
    (await surface.step()).answer({ run: calls("comment", { ref: "tram", text: "Full by ten." }) });
    const begun = await surface.step();
    const thread = /"thread":"([^"]+)"/.exec(begun.words.at(-1) ?? "")?.[1] ?? "";
    begun.answer(ends);
    await surface.ended("first");

    await surface.act("request", "second");
    (await surface.step()).answer({ run: resolves(thread) });
    (await surface.step()).answer({ say: "Ten minutes on foot." });
    const back = await surface.step();
    assert.match(back.words.at(-1) ?? "", /Not answered yet: .*"kind":"request"/);
    back.answer({ say: "Ten minutes, as I said." });
    assert.equal((await surface.ended("second"))["second"], "failed: undelivered");

    for (const [cause, kind, resolved, end] of [["opens", "look", false, "answered"], ["closes", "look", true, "answered"], ["asked", "request", false, "nothingToAdd"], ["pressed", "press", true, "nothingToAdd"]] as const) {
      await surface.act(kind, cause);
      (await surface.step()).answer({ run: resolves(thread, resolved) });
      const next = await surface.step();
      assert.doesNotMatch(next.words.at(-1) ?? "", /refused/);
      next.answer(ends);
      assert.equal((await surface.ended(cause))[cause], end);
    }
    for (const ref of ["dinner", "tram"]) {
      const told = await surface.document.responses({ ref }, context);
      assert.ok(told.ok);
      assert.deepEqual(told.responses.map((one) => one.cause), ref === "tram" ? ["first"] : [], "a thread resolved or opened is no response under a line");
    }
    // It is resolved already: that changes nothing.
    await surface.act("look", "again");
    (await surface.step()).answer({ run: resolves(thread) });
    (await surface.step()).answer(ends);
    assert.equal((await surface.ended("again"))["again"], "nothingToAdd");

    // Its words went back first, and it only opens or resolves the thread then: they reach the person as words that are not on the surface, until Exo says it there.
    for (const [cause, resolved, last, end, left] of [["silent", false, ends, "failed: undelivered", ["Ten minutes."]], ["said there", true, changes("tram", "one", "ten minutes"), "done", []]] as const) {
      await surface.act("request", cause);
      (await surface.step()).answer({ say: "Ten minutes." });
      (await surface.step()).answer({ run: resolves(thread, resolved) });
      const next = await surface.step();
      assert.doesNotMatch(next.words.at(-1) ?? "", /refused/);
      next.answer(last);
      if (last !== ends) (await surface.step()).answer(ends);
      assert.equal((await surface.ended(cause))[cause], end);
      assert.deepEqual(surface.report.heard.at(-1)?.undelivered.flatMap((one) => (one.cause === cause ? [one.text] : [])), left);
    }
  } finally {
    await exo.close();
  }
});

const BAR = `document.querySelector(".exo-bar [role=status]").textContent`;
void it("rule: Exo's reply to a finished change in a thread that nobody wrote in then is its answer, and the bar does not say that it had nothing to add; a look without one does", { skip }, async () => {
  const { person, session, comment, edits } = await trip("Finn");
  await comment("ask", "Is it far?", { block: "museum", thread: "far" }, calls("reply", { thread: "far", text: "Ten minutes." }));
  const hers = await screenOf(turns.server, person, session);
  try {
    /** The bar on a page that opens after the end, once it has the comments too. */
    const says = async (count: number) => {
      await hers.reload();
      await hers.wait(`document.querySelector('.b[data-id="museum"] .tail button')?.firstChild?.textContent === "${String(count)}"`);
      return hers.browser.evaluate<string>(BAR);
    };
    await edits("silent", "Monday", "Sunday");
    assert.equal(await says(2), "Exo looked and had nothing to add.");
    assert.deepEqual(await edits("replied", "Sunday", "Monday", calls("reply", { thread: "far", text: "Closed on Mondays." })), [{ thread: "far" }]);
    assert.equal(await says(3), "Exo can edit here. A purple edge marks its changes.");
    await edits("silent again", "Monday", "Friday");
    assert.equal(await says(3), "Exo looked and had nothing to add.");
  } finally {
    await hers.close();
  }
});

void it("rule: a reply answers a finished change only where it is no answer to a comment of that turn, and never a request or a press: their words go back to Exo all the same", async () => {
  const exo = await exoInSteps();
  try {
    const surface = await exo.surface();
    await surface.act("comment", "before");
    (await surface.step()).answer(replies("t before", "Yes."));
    (await surface.step()).answer(ends);
    await surface.ended("before");

    // Whichever of the two came first.
    for (const [first, second] of [["look", "comment"], ["comment", "look"]] as const) {
      await surface.act(first, `${first} first`);
      const one = await surface.step();
      await surface.act(second, `${second} second`);
      one.answer(reads);
      const both = await surface.step();
      assert.deepEqual(both.acts.slice(-2), [`${first} first`, `${second} second`]);
      both.answer(replies(first === "comment" ? "t comment first" : "t comment second", "Yes."));
      (await surface.step()).answer(ends);
      const now = await surface.ended(`${first} first`, `${second} second`);
      assert.deepEqual([now[`${first} first`], now[`${second} second`]], first === "look" ? ["nothingToAdd", "answered"] : ["answered", "nothingToAdd"]);
    }

    for (const kind of ["request", "press"] as const) {
      await surface.act(kind, kind);
      (await surface.step()).answer(replies("t before", "Closed on Mondays."));
      (await surface.step()).answer({ say: "It is closed." });
      const back = await surface.step();
      assert.ok((back.words.at(-1) ?? "").includes(`Not answered yet: [{"kind":"${kind}"`), back.words.at(-1));
      back.answer(ends);
      assert.equal((await surface.ended(kind))[kind], "failed: undelivered");
    }

    // Exo is paused after its reply, and goes on to the end.
    await surface.act("look", "paused");
    (await surface.step()).answer(replies("t before", "Closed on Mondays."));
    const last = await surface.step();
    await surface.pause(true);
    last.answer(ends);
    assert.equal((await surface.ended("paused"))["paused"], "answered");
    await surface.pause(false);

    for (const [cause, says, end] of [["stopped", reads, "stopped"], ["stopped after it", replies("t before", "Closed on Mondays."), "answered"]] as const) {
      await surface.act("look", cause);
      (await surface.step()).answer(says);
      await surface.step();
      await exo.server.host.root(async (ctx) => (await ctx.get(SessionControl, { session: surface.session })).stop({}, ctx), context);
      assert.equal((await surface.ended(cause))[cause], end);
    }
  } finally {
    await exo.close();
  }
});
