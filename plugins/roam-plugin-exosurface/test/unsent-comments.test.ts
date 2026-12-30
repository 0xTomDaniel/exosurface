// The comments a device keeps until Roam has them: what a browser stored is read back whole or not at all, and a refused one
// gives its words back also after that. No browser: the slot is read by the rule Pi Roam reads it by.
import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { type SentComment, takenBack, type Unsent, UnsentSlot } from "../unsent-comments.ts";

const sent: SentComment = { cause: "c1", message: "m1", thread: "t1", block: "lunch", first: true, text: "Does one work?" };
const words = { '{"newOn":"tea"}': "Two is\nbetter" };

/** What Pi Roam makes of a stored value; undefined: refused. */
function readBack(value: unknown): unknown {
  const schema = UnsentSlot.stored?.schema;
  assert.ok(schema);
  const kept: unknown = JSON.parse(JSON.stringify(value));
  return checkValue(schema, kept) === undefined ? kept : undefined;
}

void it("rule: unsent comments a browser stored are read back with every word, those from before finished changes went along too", () => {
  for (const good of [{ words: {}, sent: [] }, { words: { '{"replyTo":"t1"}': "By foot?" }, on: { t1: "tea" }, sent: [] }, { words, sent: [sent] }, { words, sent: [sent, { ...sent, cause: "c2", finished: ["tea", "lunch"] }] }]) assert.deepEqual(readBack(good), good);
});

void it("rule: a damaged record of unsent comments is refused, so that it cannot break the page", () => {
  for (const damaged of [null, { words: null, sent: [] }, { words: { a: 1 }, sent: [] }, { words, sent: [null] }, { words, sent: [{ ...sent, text: undefined }] }, { words, sent: [{ ...sent, finished: "tea" }] }])
    assert.equal(readBack(damaged), undefined, JSON.stringify(damaged));
});

void it("rule: a refused comment gives its words back also when its record was read from the browser again", () => {
  const reread = readBack({ words: {}, sent: [sent] }) as Unsent;
  assert.deepEqual(takenBack(reread, sent), { words: { '{"newOn":"lunch"}': "Does one work?" }, sent: [] });
});

void it("rule: the refused reply to a thread that is gone stays a reply, on the line it was sent from", () => {
  assert.deepEqual(takenBack({ words: {}, sent: [{ ...sent, first: false }] }, { ...sent, first: false }), { words: { '{"replyTo":"t1"}': "Does one work?" }, on: { t1: "lunch" }, sent: [] });
});
