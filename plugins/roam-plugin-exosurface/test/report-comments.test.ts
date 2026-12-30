// roam-page-turns#acceptance-working and #acceptance-denied for comments and requests: a page that has the report open hears
// what becomes of each act by itself, also when one turn answers several, and what clears one that failed. On Pi Roam's offline
// test server with the plugin's own server.ts and worker; only the model is scripted. No browser: the boxes are the editor's.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PagePerson } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { dataIn, startSession, TOOLS } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { limited } from "../demo/limits.ts";
import { type Script, scriptedModel, wordsOf } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { insert, plain } from "./every-kind.ts";
import { storedAct } from "./stored.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

/** What Exo does about an act, by its thread, or by its kind outside all threads. */
type Does = "replies" | "both" | "draws" | "nothing" | "words" | "breaks";

async function opened() {
  let does: Readonly<Record<string, Does>> = {};
  let isOutside = false;
  const exo: Script = ({ messages }) => {
    const from = messages.findLastIndex(({ role }) => role === "assistant" || role === "tool") + 1;
    const acts = messages.slice(from).flatMap((message) => (dataIn(wordsOf(message), "surface-act") as { act: string; kind: string; thread?: string } | null) ?? []);
    const what = acts.map(({ act: cause, kind, thread }) => ({ cause, thread, does: does[thread ?? kind] }));
    if (what.some((one) => one.does === "breaks")) return { refuse: "out of order" };
    if (what.length > 0) isOutside = what.some((one) => one.does === "words");
    const run = what.flatMap(({ cause, thread, does: act }) => [
      ...(act === "replies" || act === "both" ? [`await tools.${TOOLS}__reply({ thread: "${String(thread)}", text: "Yes" });`] : []),
      ...(act === "draws" || act === "both" ? [`const { revision } = await tools.${TOOLS}__read({}); await tools.${TOOLS}__insert({ revision, blocks: [{ ref: "advice", type: "text", value: { as: "plain" }, words: { "": "Go by train" } }], answers: "${cause}" });`] : []),
    ]);
    if (run.length > 0) return { run: run.join("\n") };
    return { say: isOutside ? "Outside." : "" };
  };
  const model = await scriptedModel(exo);
  const server = await startServer();
  const ann = await personAt(server, "Ann");
  const bob = await personAt(server, "Bob");
  const session = await startSession(server, ann, model);
  const drawn = await (await clientOf(server, exoOf(session), session)).act(insert("budget", plain, { "": "Budget: 900" }), insert("days", plain, { "": "Rome, then Bari" }));
  assert.ok(drawn.ok);
  const actsOf = async (who: PagePerson, name: string) => {
    await clientOf(server, who, session, context, name);
    const { comment, request } = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
    return {
      comment: async (cause: string, block: string, thread: string, isNew = true) => {
        assert.deepEqual(await comment({ cause, page: name, message: `m ${cause}`, text: "Hm", on: isNew ? { block, thread } : { thread } }, context), { ok: true });
      },
      request: async (cause: string) => { assert.deepEqual(await request({ cause, page: name, text: "Cheaper?", ref: null }, context), { ok: true }); },
    };
  };
  const page = await follow(server, ann, session);
  return {
    ann: await actsOf(ann, "Ann"), bob: await actsOf(bob, "Bob"), person: ann.person, page, model,
    will: (next: typeof does) => { does = next; },
    accepted: (...causes: string[]) => limited("Pi Roam to accept the acts", async () => {
      while (!causes.every((cause) => typeof storedAct(server.dataDir, session, cause)?.["acceptedAt"] === "number")) await new Promise((done) => setTimeout(done, 20));
    }),
    /** The state of each act listed, once `cause` has ended. */
    after: async (cause: string) => stateOf(await page.hears(`the end of ${cause}`, ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined))),
    close: async () => { try { await server.close(context); } finally { await model.close(); } },
  };
}
const stateOf = ({ causes }: ExoOnSurface) => Object.fromEntries(causes.map((one) => [one.cause, inWord(one)]));

void it("says of each act of one turn what became of it: a reply answers the comments in its thread and no other act", async () => {
  const { ann, bob, person, page, model, will, accepted, after, close } = await opened();
  try {
    will({ request: "draws", "t-budget": "replies", "t-days": "words" });
    const free = model.hold();
    await ann.request("the request");
    await page.hears("that Exo began", ({ working }) => working);
    // These wait for that turn, and are the next one together.
    await ann.comment("on the budget", "budget", "t-budget");
    await bob.comment("on the days", "days", "t-days");
    await accepted("on the budget", "on the days");
    free();
    assert.equal((await after("the request"))["the request"], "done");
    const said = await after("on the days");
    assert.deepEqual(said, { "the request": "done", "on the budget": "answered", "on the days": "failed: undelivered" });
    const now = page.heard.at(-1);
    assert.deepEqual(now?.causes.map(({ kind, ref, thread }) => [kind, ref, thread]), [["request", null, undefined], ["comment", "budget", "t-budget"], ["comment", "days", "t-days"]]);
    assert.deepEqual(now.causes[1]?.author, { kind: "person", person, name: "Ann" });
    assert.deepEqual(now.undelivered, [{ cause: "on the days", text: "Outside." }], "the words belong to the act that has no answer");
  } finally {
    await close();
  }
});

void it("clears a failed comment by the same person's next one in that thread, and by nobody else's and in no other thread", async () => {
  const { ann, bob, will, after, close } = await opened();
  try {
    will({ "t-one": "breaks" });
    await ann.comment("failed", "budget", "t-one");
    assert.deepEqual(await after("failed"), { failed: "failed: broke" });
    will({ "t-one": "replies", "t-two": "both" });
    await bob.comment("bob's", "budget", "t-one", false);
    assert.deepEqual(await after("bob's"), { failed: "failed: broke", "bob's": "answered" });
    await ann.comment("elsewhere", "budget", "t-two");
    assert.deepEqual(await after("elsewhere"), { failed: "failed: broke", "bob's": "answered", elsewhere: "done" }, "a change with a reply is done");
    await ann.comment("again", "budget", "t-one", false);
    assert.deepEqual(await after("again"), { "bob's": "answered", elsewhere: "done", again: "answered" });
  } finally {
    await close();
  }
});
