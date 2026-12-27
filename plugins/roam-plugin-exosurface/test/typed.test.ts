// What a person typed, read from the element it stands in: the edit, and its place in a text others changed meanwhile.
import assert from "node:assert/strict";
import { it } from "node:test";
import { editOf, placed } from "../editor/typed.ts";

const after = (text: string, { from, to, words }: ReturnType<typeof editOf>) => text.slice(0, from) + words + text.slice(to);

void it("reads the one edit between two texts, and of equal letters takes the one at the caret", () => {
  assert.deepEqual(editOf("pack bags", "pack my bags", 8), { from: 5, to: 5, words: "my " });
  assert.deepEqual(editOf("aa", "aaa", 1), { from: 0, to: 0, words: "a" });
  assert.deepEqual(editOf("aa", "aaa", 3), { from: 2, to: 2, words: "a" });
  assert.deepEqual(editOf("abc", "", 0), { from: 0, to: 3, words: "" });
  assert.deepEqual(editOf("one two", "one 2", 5), { from: 4, to: 7, words: "2" });
});

void it("rule: an edit made before others' letters came in leaves theirs and its own", () => {
  const texts = ["", "ab", "pack bags", "aaaa"];
  for (const shown of texts)
    for (let at = 0; at <= shown.length; at++)
      for (let theirs = 0; theirs <= shown.length; theirs++) {
        const now = `${shown.slice(0, theirs)}[X]${shown.slice(theirs)}`;
        const mine = placed(editOf(shown, `${shown.slice(0, at)}(y)${shown.slice(at)}`, at + 3), shown, now);
        const both = after(now, mine);
        assert.ok(both.includes("[X]") && both.includes("(y)"), `${both}: ${String(at)}, ${String(theirs)} in "${shown}"`);
        assert.equal(both.replace("[X]", "").replace("(y)", ""), shown);
      }
});

void it("rule: letters taken out while others wrote among them take none of theirs", () => {
  const shown = "pack bags";
  for (let from = 0; from < shown.length; from++)
    for (let to = from + 1; to <= shown.length; to++)
      for (let theirs = 0; theirs <= shown.length; theirs++) {
        const now = `${shown.slice(0, theirs)}[X]${shown.slice(theirs)}`;
        assert.ok(after(now, placed({ from, to, words: "" }, shown, now)).includes("[X]"));
      }
});
