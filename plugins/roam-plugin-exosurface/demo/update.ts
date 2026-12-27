// Two people type in one line while the plugin is applied again twice, on Pi Roam's offline test server: how many letters
// each typed, how many batches were sent again, and the line as saved. A letter missing, double or out of order, or an
// update that Pi Roam refused, ends it with an error.
import assert from "node:assert/strict";
import { lettersIn, typedThroughUpdates } from "../test/typed-through-updates.ts";

const say = (step: string, what: string) => { process.stdout.write(`${step}: ${what}\n`); };

const { typed, sentAgain, refused, saved, shown, errors } = await typedThroughUpdates(2);
say("Ann typed", `${String(typed.ann.length)} letters`);
say("Bob typed", `${String(typed.bob.length)} letters`);
say("sent again", `${String(sentAgain)} batches`);
say("the line as saved", saved);
assert.deepEqual(refused, [], "both updates were taken");
assert.deepEqual(lettersIn(saved), typed, "every letter is saved once and in order");
assert.equal(shown, saved, "the page shows the line as saved");
assert.deepEqual(errors, []);
say("ok", "the plugin was applied again twice and nobody reloaded");
