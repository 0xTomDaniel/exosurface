// Which buttons stand in Exo's bar and which wait under its three dots, by its width and by what is there.
import assert from "node:assert/strict";
import { it } from "node:test";
import { barOf } from "../editor/bar-buttons.ts";

const [PHONE, DESKTOP] = [358, 1068];

void it("a narrow bar has the first needed button beside the outline; the other needed ones wait under the dots, before the rest", () => {
  assert.deepEqual(barOf(["news", "find", "outline", "removed", "clear", "resume"], PHONE), { needed: "resume", waiting: ["news", "find"], rest: ["removed", "clear"] });
  assert.deepEqual(barOf(["find", "clear", "news", "pause", "undo", "outline"], PHONE), { needed: "undo", waiting: ["news", "find"], rest: ["clear", "pause"] });
  assert.deepEqual(barOf(["find", "outline", "versions", "clear", "pause"], PHONE), { needed: "find", waiting: [], rest: ["versions", "clear", "pause"] });
});

void it("with nothing needed a narrow bar has the outline and the dots alone, and no dots with nothing under them", () => {
  assert.deepEqual(barOf(["outline", "pause", "clear", "removed", "versions"], PHONE), { needed: null, waiting: [], rest: ["versions", "removed", "clear", "pause"] });
  assert.deepEqual(barOf(["outline"], PHONE), { needed: null, waiting: [], rest: [] });
});

void it("a bar with room for the whole set keeps every button in its own place, whatever is there", () => {
  assert.equal(barOf(["news", "find", "outline", "removed", "clear", "resume"], DESKTOP), null);
  assert.equal(barOf([], DESKTOP), null);
});
