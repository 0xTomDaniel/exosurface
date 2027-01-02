// demo/surface answers: two people comment on one surface, the scripted Exo answers, and each check of what they see is printed.
// The live tests of the receipt stand on the same surface.
import assert from "node:assert/strict";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import { SurfaceActs } from "../contract.ts";
import { screenOf } from "../test/comments/screen.ts";
import { insert, plain } from "../test/every-kind.ts";
import { clientOf, exoOf, personAt, startServer } from "../test/support.ts";
import { dataIn, startSession, TOOLS } from "./estimate.ts";
import { type Answer, scriptedModel, wordsOf } from "./scripted-model.ts";
import { NARROW, WIDE } from "./surface-page.ts";

const to60 = (answers?: string): string => `{ const { revision } = await tools.${TOOLS}__read({ ref: "taxi" }); await tools.${TOOLS}__change({ revision, edits: [{ ref: "taxi", old: "80", new: "60" }]${answers === undefined ? "" : `, answers: ${JSON.stringify(answers)}`} }); }`;
/** What goes along with the person's own words: the thread's earlier messages too. */
const DATA = /<(surface-[a-z]+)>.*?<\/\1>/gs;
/**
 * A trip in a new session of Ann's, and Exo on it. "change ..." has it make the taxi 60 and reply, "ask ..." only reply; while
 * `breaks` its model refuses, "after its change" once it has changed the taxi; while there is something it `says`, it ends in those words alone.
 */
export async function answeredTrip() {
  const does: { breaks: boolean | "after its change"; says?: string | undefined } = { breaks: false };
  const model = await scriptedModel(({ messages }): Answer => {
    if (does.says !== undefined) return { say: does.says };
    const asked = messages.slice(messages.findLastIndex(({ role }) => role !== "user") + 1).map(wordsOf);
    const acts = asked.flatMap((words) => {
      const { act, thread } = (dataIn(words, "surface-act") as { act: string; thread?: string } | null) ?? {};
      return act === undefined || thread === undefined ? [] : [{ act, thread, changes: /\bchange\b/i.test(words.replace(DATA, "")), three: /\bthree\b/i.test(words.replace(DATA, "")) }];
    });
    if (does.breaks === true && acts.length > 0) return { refuse: "the model is out of order" };
    if (does.breaks === "after its change") return acts.length === 0 ? { refuse: "the model is out of order" } : { run: to60() };
    if (acts.length === 0) return { say: "" };
    return { run: acts.map(({ act, thread, changes, three }) => (changes
      ? `${to60(act)} await tools.${TOOLS}__reply({ thread: "${thread}", text: "It is 60 now." });`
      : `await tools.${TOOLS}__reply({ thread: "${thread}", text: "${three ? "Three do not." : "Two fit."}" });`)).join("\n") };
  });
  const server = await startServer();
  const [ann, bob] = [await personAt(server, "Ann"), await personAt(server, "Bob")];
  const session: SessionId = await startSession(server, ann, model);
  const exo = await clientOf(server, exoOf(session), session);
  const lines = Array.from({ length: 30 }, (_, n) => insert(`line-${String(n)}`, plain, { "": `Line ${String(n)}` }));
  assert.ok((await exo.act(insert("taxi", plain, { "": "Taxi 80" }), insert("bags", plain, { "": "Pack bags" }), ...lines)).ok);
  const { commentByExo } = await (await server.client(exoOf(session), context)).get(SurfaceActs, { session }, context);
  return {
    server, model, session, ann, bob, does,
    /** A thread that Exo begins by itself. */
    begins: (ref: string, text: string) => commentByExo({ id: `begun ${ref}`, round: 1, asked: { ref, text } }, context),
    /** `last`: the server that runs now, after a restart. */
    close: async (last = server) => {
      try { await last.close(context); } finally { await model.close(); }
    },
  };
}
type Screen = Awaited<ReturnType<typeof screenOf>>;
const RECEIPTS = `[...document.querySelectorAll(".thread .rec")].map((one) => one.textContent)`;
/** Waits until the open comments show this one receipt. */
export const receipt = (on: Screen, words: string) => on.wait(`${RECEIPTS}.join("|") === ${JSON.stringify(words)}`);

export async function answers(pictures: string): Promise<void> {
  const trip = await answeredTrip();
  let checks = 0;
  const check = (what: string, id?: string) => { console.log(`ok ${String(++checks)}${id === undefined ? "" : ` shared-page#acceptance-${id}`}: ${what}`); };
  try {
    const [hers, his] = [await screenOf(trip.server, trip.ann, trip.session, WIDE), await screenOf(trip.server, trip.bob, trip.session, NARROW)];
    /** What `one` shows, at both widths. */
    const picture = async (name: string, one: Screen, own: Viewport) => {
      for (const viewport of [WIDE, NARROW]) {
        await one.browser.size(viewport);
        await one.browser.evaluate(`document.querySelector(".thread")?.scrollIntoView({ block: "center" })`);
        await one.browser.screenshot(join(pictures, `answers-${name}-${String(viewport.width)}.png`));
      }
      await one.browser.size(own);
    };
    try {
      let free = trip.model.hold();
      await hers.click("Comment on Taxi 80");
      await hers.type("Please change it to 60");
      await hers.enter();
      await receipt(hers, "Seen");
      check("Exo began: the receipt under Ann's comment says Seen");
      await picture("seen", hers, WIDE);
      free();
      await receipt(hers, "Done in under a minute");
      await hers.shows("You: Please change it to 60", "Exo: It is 60 now.New");
      check("Exo changed the line and replied in that thread: the receipt says Done with the time", "comment-receipt");
      await his.shows("Ann: Please change it to 60New", "Exo: It is 60 now.New");
      await sleep(1300);
      assert.deepEqual([await his.marks("taxi"), await his.box()], ["2 new 2", null]);
      check("Bob had nothing open: Exo's comment opened by itself, without the focus, and is unread", "comment-opens");
      await picture("done", hers, WIDE);
      await picture("opened-by-itself", his, NARROW);
      assert.equal(await his.marks("taxi"), "2 new 2");
      await his.clickLine("line-5");
      await his.shows();
      await sleep(700);
      assert.equal(await his.marks("taxi"), "2 new 2");
      check("Bob clicks another line: it closes, and the count stays", "comment-unread");

      free = trip.model.hold();
      await his.click("Comment on Pack bags");
      await his.type("How many fit?");
      await his.enter();
      await receipt(his, "Seen");
      await his.clickLine("line-3");
      const top = await his.top("line-3");
      await his.type("a");
      free();
      await his.marked("bags", "2 new 1");
      await his.type("b");
      assert.deepEqual(await his.texts(), []);
      await hers.marked("bags", "2 new 2");
      await sleep(1000);
      assert.deepEqual(await hers.under(), { after: "taxi", about: ["taxi"] });
      check("Ann reads the taxi's comments: they stay open, and the bags show unread", "comment-waits");
      await his.shows("You: How many fit?", "Exo: Two fit.New");
      assert.ok(Math.abs((await his.top("line-3")) - top) < 2);
      assert.equal(await his.browser.evaluate(`document.activeElement.closest(".b")?.dataset.id`), "line-3");
      check("Bob was typing: it opened after the pause, his cursor and his line where they were", "comment-end-typing");
      await his.clickLine("line-3");
      await his.shows();
      await his.end();
      assert.ok("thread" in await trip.begins("line-3", "Is that far?"));
      await his.marked("line-3", "1 new 1");
      await sleep(4000); // Longer than a comment waits for him.
      assert.deepEqual(await his.texts(), []);
      await his.enter();
      await his.wait(`document.activeElement.closest(".b")?.previousElementSibling?.dataset.id === "line-3"`);
      check("Exo began a comment on the line Bob's cursor is in: it stays closed and counts as new, and his next line stands right below", "comment-closed");
      await picture("stays-closed", his, NARROW);

      free = trip.model.hold();
      await hers.click("Comment on Line 1");
      await hers.type("Please ask");
      await hers.enter();
      await receipt(hers, "Seen");
      await his.click("Comment on Line 2");
      await his.type("And this?");
      await his.enter();
      await receipt(his, "Sent");
      check("Exo is busy with Ann's comment: Bob's says Sent");
      await picture("sent", his, NARROW);
      free();
      await his.shows("You: And this?", "Exo: Two fit.New");

      trip.does.breaks = true;
      await hers.click("New comment");
      await hers.type("Will this work?");
      await hers.enter();
      await hers.wait(`document.querySelector(".thread .failed button")?.textContent === "Try again"`);
      check("Exo's turn broke: the receipt says why and offers Try again");
      await picture("failed", hers, WIDE);
      trip.does.breaks = false;
      free = trip.model.hold();
      await hers.click("Try again");
      await hers.wait(`[...document.querySelectorAll(".th.on .rec")].at(-1)?.textContent === "Seen"`);
      check("Ann tries again: her words stand once, and the receipt says Seen");
      await picture("again", hers, WIDE);
      free();
      await hers.wait(`!document.querySelector(".thread .failed") && [...document.querySelectorAll(".th.on .msg")].at(-1)?.textContent.startsWith("Exo: Two fit.")`);
      check("Exo answers in the same thread");

      for (const [line, question] of [["Line 10", "How many in the first room?"], ["Line 11", "How many in the second room?"]] as const) {
        await hers.click(`Comment on ${line}`);
        await hers.type(question);
        await hers.enter();
        await hers.shows(`You: ${question}`, "Exo: Two fit.New");
        await hers.marked(line === "Line 10" ? "line-10" : "line-11", "2"); // She has read it.
      }
      free = trip.model.hold();
      await hers.click("Comments on Line 10");
      await hers.click("Reply");
      await hers.type("And three?");
      await hers.enter();
      await receipt(hers, "Seen");
      await hers.click("Comments on Line 11");
      const second = ["You: How many in the second room?", "Exo: Two fit."];
      await hers.shows(...second);
      const lines = `JSON.stringify([...document.querySelectorAll(".sheet .b .txt")].map((one) => one.textContent))`;
      const before = await hers.browser.evaluate<string>(lines);
      free();
      await hers.marked("line-10", "4 new 1");
      const said = "document.body.innerText.split('Three do not.').length - 1";
      assert.equal(await hers.browser.evaluate(said), 0, "nowhere on the page yet but as a count");
      assert.deepEqual([await hers.texts(), await hers.marks("line-11"), await hers.browser.evaluate(lines)], [second, "2", before], "nothing came to the second discussion, nor on the surface");
      await hers.click("Comments on Line 10, 1 new");
      await hers.shows("You: How many in the first room?", "Exo: Two fit.", "You: And three?", "Exo: Three do not.New");
      assert.equal(await hers.browser.evaluate(said), 1, "there, and nowhere else on the page");
      console.log(`ok ${String(++checks)} roam-page-turns#acceptance-answer-here: Ann asked in the first discussion and went to the second: the reply stands in the first alone, not in the second nor on the surface`);
      assert.deepEqual([hers.errors(), his.errors(), trip.server.errors], [[], [], []]);
    } finally {
      await hers.close();
      await his.close();
    }
  } finally {
    await trip.close();
  }
  console.log(`pictures: ${pictures}`);
  console.log(`ok: ${String(checks)} checks of how Exo's comments arrive`);
}
