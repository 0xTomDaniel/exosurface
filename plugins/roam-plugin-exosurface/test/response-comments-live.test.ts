// A response of Exo's with a comment, on the open surface of a real Pi Roam server in a real browser; only the model is scripted.
import assert from "node:assert/strict";
import { after, before, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { TOOLS } from "../demo/estimate.ts";
import { ROWS } from "../demo/surface-responses.ts";
import { screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { exoTurns } from "./exo-turns.ts";
import { foldingOn, heading } from "./folding-hands.ts";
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
