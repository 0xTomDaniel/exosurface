// A response of Exo's with a comment, on the open surface of a real Pi Roam server in a real browser; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SurfaceDocument } from "../document-contract.ts";
import { TOOLS } from "../demo/estimate.ts";
import { ROWS } from "../demo/surface-responses.ts";
import { commenter, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { exoTurns } from "./exo-turns.ts";
import { foldingOn, heading } from "./folding-hands.ts";
import { personAt } from "./support.ts";
import { line } from "./write-back-surfaces.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
let turns: Awaited<ReturnType<typeof exoTurns>>;
let surface: Awaited<ReturnType<typeof turns.surface>>;
let hers: Awaited<ReturnType<typeof screenOf>>;
before(async () => {
  if (skip !== false) return;
  turns = await exoTurns();
  surface = await turns.surface("Ann", line("museum", "Museum at nine"), line("tram", "Tram"), line("bags", "Pack bags"));
  hers = await screenOf(turns.server, surface.person, surface.session);
});
after(async () => {
  if (skip !== false) return;
  await hers.close();
  await turns.close();
});

void it("acceptance: Exo answers an edit by a comment alone; the edited line's comments tell it, Show lights the line it is on, and once someone answered it the page says that it stays", { skip }, async () => {
  const rows = (...wanted: string[]) => hers.wait(`JSON.stringify(${ROWS}) === ${JSON.stringify(JSON.stringify(wanted))}`);
  await hers.click("Comment on Museum at nine");
  await rows();
  const { look } = await surface.acts();
  const changed = await surface.page.act({ do: "text", ref: "museum", old: "nine", new: "ten" });
  assert.ok(changed.ok);
  await surface.during("a change", () => look({ cause: "a change", page: "a page", at: changed.revision, finished: ["museum"] }, context),
    [`return await tools.${TOOLS}__comment({ ref: "tram", text: "Leave at 9:30." });`]);
  await rows("Exo wrote 1 comment for Ann's edit of Museum at ten | Show | Take back");
  await hers.click("Show: Ann's edit of Museum at ten");
  await hers.lines("museum Museum at ten", "tram* Tram / Exo commented Leave at 9:30.", "bags Pack bags");
  const { comment } = await surface.acts();
  const [thread] = (await surface.comments()).map((one) => one.thread);
  assert.ok(thread);
  await surface.during("thanks", () => comment({ cause: "thanks", page: "a page", message: "m", text: "Thanks", on: { thread } }, context), []);
  await rows("Exo wrote 1 comment for Ann's edit of Museum at ten · 1 comment stays: someone answered it | Hide");
  assert.deepEqual([hers.errors(), turns.server.errors], [[], []]);
});

const THREAD_GONE = "This thread is gone. Your words are still here. Take the thread off to ask Exo instead.";
/** Ann's screen with a thread of Exo's on the tram, made for her comment on the museum. */
async function answeredBeside() {
  const trip = await turns.surface("Ann", line("museum", "Museum at nine"), line("tram", "Tram"));
  const acts = await trip.acts();
  await trip.during("far", () => acts.comment({ cause: "far", page: "a page", message: "m far", text: "Is it far?", on: { block: "museum", thread: "far" } }, context),
    [`return await tools.${TOOLS}__comment({ ref: "tram", text: "Ten minutes." });`]);
  const anns = await screenOf(turns.server, trip.person, trip.session);
  return {
    trip, anns,
    /** Another page of hers takes that response back, and the thread with it. */
    takeBack: async () => {
      const told = await (await (await turns.server.client(trip.person, context)).get(SurfaceDocument, { session: trip.session }, context)).responses({ ref: "museum" }, context);
      assert.ok(told.ok);
      const [response] = told.responses;
      assert.ok(response);
      assert.ok((await trip.page.act({ do: "undo", rounds: response.rounds, refs: [], cause: response.cause, comments: response.comments.map(({ id }) => id) })).ok);
    },
  };
}

void it("shared-page#acceptance-field-gone: a thread of Exo's that is taken back while someone replies in it leaves the words in the field, which says so; its pill can be taken off, and nothing is posted", { skip }, async () => {
  const { trip, anns, takeBack } = await answeredBeside();
  try {
    await anns.click("Comments on Tram");
    await anns.click("Reply");
    await anns.type("By foot?");
    assert.equal(await anns.has("Take the thread off"), false, "not while the thread is there");
    await takeBack();
    await anns.noted(THREAD_GONE);
    await anns.enter();
    assert.deepEqual(await anns.box(), { pill: "Reply to “Ten minutes.”", words: "By foot?", focused: true }, "Enter sends nothing");
    await anns.click("Take the thread off");
    await anns.noted(null);
    assert.deepEqual(await anns.box(), { pill: null, words: "By foot?", focused: true });
    assert.deepEqual([(await trip.comments()).map(({ text }) => text), (await trip.page.read()).blocks.length], [["Is it far?"], 2]);
    assert.deepEqual([anns.errors(), turns.server.errors], [[], []]);
  } finally {
    await anns.close();
  }
});

void it("shared-page#acceptance-field-gone, -draft: a thread taken back while the field is closed leaves the unsent reply as a draft on its line, also after a reload; pressed, the field says that the thread is gone; with the line gone too it is with the removed line", { skip }, async () => {
  const { trip, anns, takeBack } = await answeredBeside();
  const reply = { pill: "Reply to “a removed thread”", words: "By foot?", focused: true };
  try {
    await anns.click("Comments on Tram");
    await anns.click("Reply");
    await anns.type("By foot?");
    await anns.escape();
    await anns.marked("tram", "Draft, 1");
    await takeBack();
    await anns.marked("tram", "Draft");
    await anns.reload();
    await anns.click("Unsent comment on Tram");
    await anns.noted(THREAD_GONE);
    assert.deepEqual([await anns.box(), await anns.has("Take the thread off")], [reply, true]);
    await anns.escape();
    assert.ok((await trip.page.operate("gone", { do: "remove", ref: "tram" })).ok);
    await anns.click("Removed 1");
    await anns.click("Show Tram");
    await anns.wait(`document.querySelector(".gone")?.textContent.includes("By foot?")`);
    await anns.escape();
    assert.ok((await trip.page.act({ do: "undo", operation: "gone" })).ok);
    await anns.click("Unsent comment on Tram");
    await anns.click("Take the thread off");
    await anns.noted(null);
    assert.deepEqual([await anns.box(), await anns.marks("tram")], [{ ...reply, pill: null }, ""]);
    assert.deepEqual([anns.errors(), turns.server.errors], [[], []]);
  } finally {
    await anns.close();
  }
});

void it("shared-page#acceptance-draft: a thread is resolved, the last open one of its line, whose only unsent words are a reply to a thread that was taken back: the comments stay open", { skip }, async () => {
  const { trip, anns, takeBack } = await answeredBeside();
  try {
    await (await commenter(turns.server, trip.session, await personAt(turns.server, "Bob"))).add("which", "tram", "Which stop?");
    await anns.marked("tram", "2 new 1");
    await anns.click("Comments on Tram, 1 new");
    await anns.click("Reply: Ten minutes.");
    await anns.boxIs("Reply to “Ten minutes.”");
    await anns.type("By foot?");
    await anns.escape();
    await takeBack();
    // As the thread goes the button below it moves up: a press aimed before that lands on the empty page, which closes the comments.
    await anns.shows("Bob: Which stop?");
    await anns.click("Reply: Which stop?");
    await anns.escape();
    await anns.click("Resolve this thread");
    await anns.shows("Resolved by you · Which stop?");
    await anns.marked("tram", "Draft");
    assert.deepEqual((await anns.under()).about, ["tram"], "they are open");
    assert.deepEqual([anns.errors(), turns.server.errors], [[], []]);
  } finally {
    await anns.close();
  }
});

void it("Show opens the folded section where Exo took the last line out of a titled column: the faint line and its Put back are seen", { skip }, async () => {
  const column = (ref: string, words: string) => insert(ref, { type: "group", text: true, value: { as: "stack" } }, { "": words }, "ways");
  const trip = await turns.surface("Ann", line("lunch", "Lunch at one"), heading("travel", "Travel"), insert("ways", { type: "group", text: false, value: { as: "columns" } }, {}),
    column("there", "There"), insert("train", plain, { "": "Train" }, "there"), column("back", "Back"), insert("bus", plain, { "": "Bus" }, "back"));
  const acts = await trip.acts();
  const anns = await screenOf(turns.server, trip.person, trip.session);
  try {
    const changed = await trip.page.act({ do: "text", ref: "lunch", old: "one", new: "two" });
    assert.ok(changed.ok);
    await trip.during("later", () => acts.look({ cause: "later", page: "a page", at: changed.revision, finished: ["lunch"] }, context),
      [`return await tools.${TOOLS}__remove({ revision: (await tools.${TOOLS}__read({})).revision, refs: ["train"] });`]);
    const { fold, says } = foldingOn(anns.browser);
    await fold("travel");
    await says("travel", "1 line");
    await anns.click("Comment on Lunch at two");
    await anns.click("Show: Ann's edit of Lunch at two");
    await anns.wait(`((one) => one?.checkVisibility() && one.getBoundingClientRect().top > 60 && one.getBoundingClientRect().bottom < innerHeight && one.textContent.includes("Exo removed Train"))([...document.querySelectorAll(".went")].at(-1))`);
    await says("travel", "");
    await anns.click("Put back: Train");
    await anns.wait(`document.querySelector('.b[data-id="train"]')?.checkVisibility()`);
    assert.deepEqual([anns.errors(), turns.server.errors], [[], []]);
  } finally {
    await anns.close();
  }
});
