// What the Removed list shows: from the document's removed blocks, the comments and this person's unsent words.
import assert from "node:assert/strict";
import { it } from "node:test";
import type { Ref } from "../editor/blocks.ts";
import { type Removed, removedEntries } from "../editor/removed-list.ts";
import type { Message, Replies, Threads } from "../editor/threads.ts";

const ANN = { kind: "person", person: "ann", name: "Ann" } as const;
const removed = (ref: Ref, words: string, held: Removed["held"] = []): Removed => ({ ref, block: { type: "text", value: { as: "plain" } }, words: { "": words }, held, when: "2026-12-27T10:00:00.000Z" });
const on = (block: Ref, ...texts: string[]): Message[] => texts.map((text, at) => ({ id: `${block}-${String(at)}`, thread: `t-${block}`, block, author: ANN, text, at: at + 1 }));
const threads = (...messages: Message[]): Threads => ({ messages, resolved: new Map(), readers: new Map(), acts: new Map() });
const list = (blocks: readonly Removed[], { standing = [], comments = threads(), drafts = {}, replies = new Map() }: { standing?: Ref[]; comments?: Threads; drafts?: Record<string, string>; replies?: Replies } = {}) =>
  removedEntries({ removed: blocks, standing: new Set(standing), threads: comments, drafts: new Map(Object.entries(drafts)), replies })
    .map(({ ref, words, threads: its, unsent }) => ({ ref, words, said: its.flatMap(({ messages }) => messages.map(({ text }) => text)), unsent }));

void it("each block with its words and every comment, also of what was inside it, in the document's order", () => {
  const group = removed("g", "Day 2", [{ ref: "in", type: "text", parent: "g", words: { "": "Museum" } }]);
  assert.deepEqual(list([group, removed("a", "Tram")], { comments: threads(...on("a", "When?", "At 9"), ...on("in", "Which one?")) }), [
    { ref: "g", words: "Day 2", said: ["Which one?"], unsent: [] },
    { ref: "a", words: "Tram", said: ["When?", "At 9"], unsent: [] },
  ]);
});

void it("one that stands again is not listed, and a blank line only for its comments", () => {
  assert.deepEqual(list([removed("a", "Tram"), removed("b", ""), removed("c", " ")], { standing: ["a"], comments: threads(...on("c", "Here?")) }), [
    { ref: "c", words: "Empty block", said: ["Here?"], unsent: [] },
  ]);
});

void it("all with comments, and the latest 50 without", () => {
  const many = Array.from({ length: 60 }, (_, n) => removed(`r${String(n)}`, `Line ${String(n)}`));
  const refs = list(many, { comments: threads(...on("r58", "Keep me")) }).map(({ ref }) => ref);
  assert.deepEqual([refs.length, refs[49], refs[50]], [51, "r49", "r58"]);
});

void it("words nobody sent are listed with the block they were written on", () => {
  const drafts = { [JSON.stringify({ newOn: "a" })]: "Not sent yet", [JSON.stringify({ replyTo: "t-a" })]: "Nor this", [JSON.stringify({ newOn: "here" })]: "Mine" };
  assert.deepEqual(list([removed("a", "Tram")], { standing: ["here"], comments: threads(...on("a", "When?")), drafts }), [
    { ref: "a", words: "Tram", said: ["When?"], unsent: ["Not sent yet", "Nor this"] },
  ]);
});

void it("comments and unsent words on a line that is in no list any more are still read, without a way back", () => {
  const drafts = { [JSON.stringify({ newOn: "lost" })]: "Unsent" };
  assert.deepEqual(list([removed("a", "Tram")], { comments: threads(...on("joined", "Where is it?")), drafts }), [
    { ref: "a", words: "Tram", said: [], unsent: [] },
    { ref: null, words: "Lines that are gone", said: ["Where is it?"], unsent: ["Unsent"] },
  ]);
});

void it("an unsent reply whose thread is gone is with its removed line, and without a line to lead there with the lines that are gone; on a standing line it is not here", () => {
  const drafts = Object.fromEntries(["one", "two", "three"].map((thread) => [JSON.stringify({ replyTo: thread }), `Reply ${thread}`]));
  assert.deepEqual(list([removed("a", "Tram")], { standing: ["here"], drafts, replies: new Map([["one", "a"], ["two", null], ["three", "here"]]) }), [
    { ref: "a", words: "Tram", said: [], unsent: ["Reply one"] },
    { ref: null, words: "Lines that are gone", said: [], unsent: ["Reply two"] },
  ]);
});
