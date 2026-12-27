// roam-page-turns#acceptance-denied: an act that was kept and then failed does not vanish without a word. A page that has the
// report open hears it in plain words, until a later act clears it. On real Pi Roam servers, with only the model scripted.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import { SurfaceActs } from "../contract.ts";
import { notTheOwner, openEstimate, PRESS, startSession } from "../demo/estimate.ts";
import { follow, inWord } from "../demo/report-follower.ts";
import { scriptedModel } from "../demo/scripted-model.ts";
import type { ExoOnSurface } from "../editor/exo-on-surface.ts";
import { insert, plain } from "./every-kind.ts";
import { pauseWorker } from "./kill-worker.ts";
import { clientOf, exoOf, personAt, startServer } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const LOST = "Exo did not get this: you no longer have the right to change this surface. Ask someone who manages it for that right, then try again.";
const saysOf = ({ causes }: ExoOnSurface) => causes.flatMap(({ state }) => (typeof state === "string" ? [] : [state.say]));

void it("tells the author on the open page why a kept press was dropped, still when they open it later, until they press again", { skip }, async () => {
  const estimate = await openEstimate("light", undefined, notTheOwner);
  try {
    const page = await follow(estimate.page.server, estimate.page.as, estimate.session);
    // Exo is at the first press and its worker then answers nothing for a while: the last press waits behind the second.
    const answer = estimate.model.hold();
    await estimate.press();
    await page.hears("that Exo began", ({ working }) => working);
    const goOn = await pauseWorker();
    await estimate.press();
    await estimate.press();
    await page.hears("all three", ({ causes }) => causes.length === 3);
    await estimate.role("person", "viewer");
    goOn();
    const last = (await estimate.delivered())[2];
    const dropped = await page.hears("the drop", ({ causes }) => causes.some((one) => one.cause === last && inWord(one) === "failed: notStarted"));
    answer();
    const lost = saysOf(dropped);
    assert.deepEqual([...new Set(lost)], [LOST]);
    assert.equal(await estimate.told(), LOST, "on the open page, with no new act and no reload");
    await estimate.rested();
    assert.deepEqual(saysOf(await page.hears("Exo at rest", ({ working }) => !working)), lost);
    assert.equal(estimate.turns().filter((asked) => PRESS.test(asked)).length, 3 - lost.length, "Exo did not get it");

    await estimate.comeBack();
    assert.equal(await estimate.told(), LOST);
    await estimate.role("person", "editor");
    await estimate.press();
    await page.hears("the drop cleared", ({ causes }) => causes.every(({ state }) => typeof state === "string"));
    await estimate.page.browser.wait(`!document.querySelector("[role=alert]")`);
  } finally {
    await estimate.close();
  }
});

const button = { type: "button", text: true, value: { action: "check", sends: [], look: "primary" } } as const;

void it("says when Pi Roam took an act of nobody, and clears a failure by the act that comes after it: a press by the same person's on that button, a finished change by anyone's", async () => {
  let breaks = false;
  const model = await scriptedModel(() => (breaks ? { refuse: "out of order" } : { say: "" }));
  const server = await startServer();
  try {
    const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
    /** Ann's and Bob's page of a new surface Exo drew, and the report as Ann's page follows it. */
    const surface = async (...blocks: ReturnType<typeof insert>[]) => {
      const session: SessionId = await startSession(server, ann, model);
      const exo = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
      await exo.insert({ id: "draws", round: 1, asked: { revision: 0, blocks: blocks.map(({ block: { ref, type, value }, words }) => ({ ref, type, value, words })) } as never }, context);
      const pageOf = async (who: typeof ann) => {
        const doc = await clientOf(server, who, session, context, who.name);
        const acts = await (await server.client(who, context)).get(SurfaceActs, { session }, context);
        const change = async (ref: string, old: string, to: string) => { assert.ok((await doc.act({ do: "text", ref, old, new: to })).ok); };
        return {
          press: async (cause: string, ref: string) => { assert.deepEqual(await acts.press({ cause, ref, page: who.name }, context), { ok: true }); },
          change,
          remove: async (ref: string) => { assert.ok((await doc.act({ do: "remove", ref })).ok); },
          look: async (cause: string, ...finished: string[]) => {
            assert.deepEqual(await acts.look({ cause, page: who.name, at: (await doc.read()).revision, finished }, context), { ok: true });
          },
        };
      };
      const page = await follow(server, ann, session);
      return {
        anns: await pageOf(ann), bobs: await pageOf(bob),
        /** The state of each act named, once `cause` has ended. */
        after: async (cause: string) =>
          Object.fromEntries((await page.hears(`the end of ${cause}`, ({ causes }) => causes.some((one) => one.cause === cause && one.ended !== undefined))).causes.map((one) => [one.cause, inWord(one)])),
        last: () => page.heard.at(-1),
      };
    };

    const long = await surface(insert("go", button, { "": "x".repeat(500_000) }));
    await long.anns.press("too long", "go"); // Its words come to more than Pi Roam takes for one turn.
    assert.deepEqual(await long.after("too long"), { "too long": "failed: notStarted" });
    assert.deepEqual(long.last()?.causes.map(({ state }) => (typeof state === "string" ? state : state.say)), ["Exo did not get this: Pi Roam did not take it. Try again."]);

    const trip = await surface(insert("a", plain, { "": "Pack bags" }), insert("b", plain, { "": "Book hotel" }), insert("go", button, { "": "Check" }), insert("other", button, { "": "Other" }));
    const { anns, bobs, after } = trip;
    breaks = true;
    await anns.press("ann go", "go");
    await after("ann go");
    await anns.change("a", "Pack", "Fill");
    await anns.look("ann edit", "a", "b");
    assert.deepEqual(await after("ann edit"), { "ann go": "failed: broke", "ann edit": "failed: broke" });
    assert.equal(trip.last()?.causes.at(-1)?.ref, "a", "the first block of those finished");
    breaks = false;
    await bobs.press("bob go", "go");
    assert.deepEqual(await after("bob go"), { "ann go": "failed: broke", "ann edit": "failed: broke", "bob go": "nothingToAdd" });
    await anns.press("ann other", "other");
    assert.deepEqual(await after("ann other"), { "ann go": "failed: broke", "ann edit": "failed: broke", "ann other": "nothingToAdd" });
    await bobs.change("b", "Book", "Cancel");
    await bobs.remove("a");
    await bobs.look("bob edit", "a", "b");
    assert.deepEqual(await after("bob edit"), { "ann go": "failed: broke", "bob edit": "nothingToAdd" }, "whoever sent the later one");
    assert.equal(trip.last()?.causes.at(-1)?.ref, null, "its first block is gone");
    await anns.press("ann again", "go");
    assert.deepEqual(await after("ann again"), { "ann again": "nothingToAdd" });
  } finally {
    try { await server.close(context); } finally { await model.close(); }
  }
});
