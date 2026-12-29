// A comment takes along what its person finished just before, in real browsers on a real Pi Roam server; only the model is scripted.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { changesIn } from "../demo/itinerary.ts";
import { commentedServer, screenOf } from "./comments/screen.ts";
import { insert, plain } from "./every-kind.ts";
import { storedTurns } from "./stored.ts";
import { clientOf, exoOf, personAt } from "./support.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
// Longer than the pause after a finished change (2.5 s), with the time a look takes to be kept.
const LOOKED = 5000;

/** Ann's screen with two lines, the first of them just changed and saved, and the field open for a comment on the second. */
async function changed() {
  const { server, session: start, close } = await commentedServer();
  try {
    const ann = await personAt(server, "Ann");
    const session = await start(ann);
    const exo = await clientOf(server, exoOf(session), session);
    assert.ok((await exo.act(insert("lunch", plain, { "": "Lunch at one" }), insert("tea", plain, { "": "Tea at five" }))).ok);
    const screen = await screenOf(server, ann, session);
    await screen.clickLine("lunch");
    await screen.browser.evaluate(`getSelection().collapse(document.activeElement.firstChild, 12)`);
    await screen.type(" sharp");
    while (!(await exo.read()).blocks.some(({ words }) => words[""] === "Lunch at one sharp")) await sleep(20);
    await screen.click("Comment on Tea at five");
    await screen.boxIs("Comment on “Tea at five”");
    return {
      exo, screen,
      /** The blocks each act kept for Exo tells as changed. */
      told: () => storedTurns(server.dataDir, session).map((words) => changesIn(words).map(({ ref }) => ref)),
      close: async () => {
        await screen.close();
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

void it("rule: a comment brings what was finished before it to Exo, in one turn, and no look follows", { skip }, async () => {
  const { screen, told, close } = await changed();
  try {
    await screen.type("With cake?");
    await screen.enter();
    await screen.shows("You: With cake?");
    await sleep(LOOKED);
    assert.deepEqual(told(), [["lunch"]]);
    assert.deepEqual(screen.errors(), []);
  } finally {
    await close();
  }
});

void it("rule: what a comment took along that is then refused, by the page after a reload, goes with the next look", { skip }, async () => {
  const { exo, screen, told, close } = await changed();
  try {
    await screen.browser.evaluate("globalThis.losesAnswers = true");
    assert.ok((await exo.act({ do: "remove", ref: "tea" })).ok);
    await screen.type("With cake?");
    await screen.enter();
    await screen.reload();
    await sleep(LOOKED);
    assert.deepEqual(told(), [["lunch"]]);
    assert.deepEqual(screen.errors(), []);
  } finally {
    await close();
  }
});
