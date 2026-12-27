// The plugin applied again, as `pi-roam apply` does, while a surface is open and typed in.
import assert from "node:assert/strict";
import { it } from "node:test";
import { lettersIn, typedThroughUpdates } from "./typed-through-updates.ts";

void it("rule: two people type in one line while the plugin is applied again: both go on without a reload, and every letter is saved once and in order", async () => {
  const { typed, refused, saved, shown, errors } = await typedThroughUpdates(2);
  assert.deepEqual(refused, [], "the new code runs");
  assert.deepEqual(lettersIn(saved), typed);
  assert.equal(shown, saved);
  assert.deepEqual(errors, []);
});
