// A conversation with Exo on a model of each vendor, on one whose window is smaller than its point and on one without a point:
// what the model says the context takes, and how often Pi Roam compacted it, just below the point and past it; then Exo looks
// for words that only the history still has. Any step that is not as it should be ends it with an error.
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { countingModel, EARLY, has, longTalk, offer, recall } from "../test/support/compaction.ts";
import { startRoam } from "../test/support/roam-window.ts";
import { personAt } from "../test/support.ts";
import { wordsOf } from "./scripted-model.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };
const tokens = (count: number) => `${count.toLocaleString("en-US")} tokens`;
/** Room for the words a turn adds to what the model said it took. */
const TURN = 2_000;
const MODELS = [
  { what: "openai", from: "reseller", id: "openai/gpt-next", window: 1_000_000, begins: 240_000 },
  { what: "anthropic", from: "anthropic", id: "claude-next", window: 1_000_000, begins: 367_000 },
  { what: "google", from: "reseller", id: "google/gemini-next", window: 1_000_000, begins: 512_000 },
  { what: "openai, a window smaller than the point: Pi Roam's own bound", from: "reseller", id: "openai/small", window: 100_000, begins: 50_848 },
  { what: "no point: Pi Roam's own bound", from: "reseller", id: "mistral/next", window: 200_000, begins: 150_848 },
] as const;

const model = await countingModel();
const server = await startRoam({ everything: true }); // Pi Roam's history tools are among it.
try {
  await offer(server, model, MODELS);
  const ann = await personAt(server, "Ann");
  for (const choice of MODELS) {
    const { what, id, window, begins } = choice;
    say(what, `${id}, a window of ${tokens(window)}, compacts past ${tokens(begins)}`);
    const talk = await longTalk(server, ann, model, choice, begins - TURN);
    const tell = async (used: number, expected: number) => {
      const count = (await talk.compactions()).length;
      say(`  a context of ${tokens(used)}`, `${String(count)} compactions`);
      assert.equal(count, expected);
    };
    await talk.say("Go on.", { say: "Noted.", used: begins + 1 });
    await tell(begins - TURN, 0);
    await talk.say("And on.");
    await tell(begins + 1, 1);
    const { requests } = await talk.say("What was the hotel called?", recall("Quirinale"));
    assert.deepEqual(requests.map((request) => has(request).summary), [true, true]);
    assert.deepEqual(requests.map((request) => has(request).early), [false, true]);
    say("  the next request", "has the summary, and not the first words");
    const found = wordsOf(requests[1]?.messages.at(-1) ?? { role: "" });
    assert.ok(found.includes(EARLY), found);
    say("  Exo searches the history and reads", `"${EARLY}"`);
    talk.release();
  }
  say("ok", "each compacted past its point and not below it, and nothing said before was lost");
} finally {
  try { await server.close(context); } finally { await model.close(); }
}
