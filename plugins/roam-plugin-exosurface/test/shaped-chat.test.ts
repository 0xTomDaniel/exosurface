// Ticket #680: the made-up chats of demo/big-chats have the shape that two counts of real ones printed. Numbers made up here.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { shapesIn, withSeen, writeShaped } from "../demo/shaped-chat.ts";

const COUNT = `chat 1: bytes 1, rows 117, longest row 700000, not readable 0, not on the last branch 0
  rows by kind (bytes of whole rows)
    tool result: 50, bytes 1300000, longest 700000, over 100000: 2
    exo: 48, bytes 90000, longest 4000, over 100000: 0
    person: 10, bytes 3850, longest 1185, over 100000: 0
    custom_message: 6, bytes 7110, longest 4185, over 100000: 0
    other: 2, bytes 9000, longest 5000, over 100000: 0
    session: 1, bytes 153, longest 153, over 100000: 0
  what is in them (bytes of that alone)
    result picture: 5, bytes 1000000, longest 400000, over 100000: 3
    result text: 52, bytes 100000, longest 9000, over 100000: 0
    result details: 20, bytes 30000, longest 5000, over 100000: 0
    tool call: 50, bytes 20000, longest 2000, over 100000: 0
    text: 38, bytes 14000, longest 4000, over 100000: 0
all: chats 1, bytes 1, rows not readable 0
`;
const SEEN = `custom_message, SHOWN in BB, not listed: 4, bytes 1, longest 1
  exo, ended by an error (its words shown in BB): 0, bytes 0, longest 0
message assistant: 48, bytes 1, longest 1
message toolResult: 50, bytes 1, longest 1
message user: 10, bytes 1, longest 1
  page card, drew (SHOWN in BB): 3, bytes 1, longest 1
  page card, edited (SHOWN in BB): 6, bytes 1, longest 1
  tool result, failed: 5, bytes 1, longest 1
chats 1, rows not readable 0
`;

void it("reads every line of the counts, or says which it does not know, and never what stands there", () => {
  assert.deepEqual(shapesIn(COUNT)[0]?.absent.includes("thinking"), true);
  assert.throws(() => shapesIn(COUNT.replace("    text: 38, bytes", "    text: 38; a secret")), { message: "the count's line 14 has no form that is known here" });
  assert.throws(() => shapesIn(COUNT.replace(/ {4}text: .*\n/, "")), /lacks: text$/);
  assert.throws(() => shapesIn(COUNT.replace(/ {4}custom_message: .*\n/, "")), /has 117 rows, and 111 by kind$/);
  assert.throws(() => shapesIn(COUNT.replace(/^all: .*\n/m, "")), /not whole/);
  const shapes = shapesIn(COUNT).map(({ shape }) => shape);
  assert.throws(() => withSeen(shapes, SEEN.replace("message user: 10,", "message user: ten,")), /line 5 has no form/);
  assert.throws(() => withSeen(shapes, SEEN.replace("chats 1,", "chats 2,")), /line 9 has no form/);
  assert.throws(() => withSeen(shapes, SEEN.replace("message user: 10", "message assistant: 10")), /line 5 has no form/);
  assert.throws(() => withSeen(shapes, SEEN.replace(/ {2}tool result, failed.*\n/, "")), /lacks: tool result, failed/);
});

void it("writes a chat with those numbers: whose the texts are, the page lines among the details, several pictures in the longest result", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "shaped-chat-"));
  t.after(() => { rmSync(folder, { recursive: true, force: true }); });
  const [shape] = withSeen(shapesIn(COUNT).map((one) => one.shape), SEEN);
  assert.ok(shape !== undefined);
  writeShaped(join(folder, "chat"), shape);
  interface Entry { type: string; display?: boolean; content?: string; message?: { role: string; content: string | { type: string; text?: string; data?: string }[]; isError?: boolean; details?: { cards?: { action: string }[] } } }
  const lines = readFileSync(join(folder, "chat"), "utf8").trimEnd().split("\n");
  const entries = lines.map((line) => JSON.parse(line) as Entry);
  const of = (role: string) => entries.flatMap(({ message }) => (message?.role === role ? [message] : []));
  const partsOf = (role: string, type: string) => of(role).map(({ content }) => (typeof content === "string" ? [] : content.filter((part) => part.type === type)));
  const results = of("toolResult");
  const cards = results.flatMap(({ details }) => details?.cards ?? []);
  const pictures = partsOf("toolResult", "image").map((all) => all.length);
  assert.deepEqual({
    rows: entries.length, people: of("user").length, answers: of("assistant").length, calls: partsOf("assistant", "toolCall").flat().length, results: results.length,
    ownTexts: partsOf("assistant", "text").flat().length, details: results.filter(({ details }) => details !== undefined).length,
    drew: cards.filter(({ action }) => action === "drew").length, cards: cards.length, failed: results.filter(({ isError }) => isError).length,
    shown: entries.filter(({ display }) => display).length, pictures: pictures.reduce((sum, one) => sum + one, 0), most: Math.max(...pictures),
  }, { rows: 117, people: 10, answers: 48, calls: 50, results: 50, ownTexts: 20, details: 20, drew: 3, cards: 9, failed: 5, shown: 4, pictures: 5, most: 2 });
  // A store may keep the same one only once.
  assert.equal(new Set(partsOf("toolResult", "image").flat().map(({ data }) => data)).size, 5);
  assert.ok(Math.abs(Math.max(...lines.map((line) => line.length)) / 700_000 - 1) < 0.02);
  const words = [...partsOf("user", "text"), ...partsOf("assistant", "text")].flat().reduce((sum, { text }) => sum + (text?.length ?? 0), 0) + entries.reduce((sum, { content }) => sum + (content?.length ?? 0), 0);
  assert.ok(Math.abs(words / 14_000 - 1) < 0.1, String(words));
});
