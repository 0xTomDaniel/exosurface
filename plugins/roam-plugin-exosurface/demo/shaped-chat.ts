// Chats made up from numbers alone, in the form BB's Exosurface keeps them: how many of each kind, how many bytes of it, and the longest.
// The numbers are those that a count of real chats prints; not a word, a name or a date of one is in them, or here.
import { closeSync, openSync, writeSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

interface Many { readonly count: number; readonly bytes: number; readonly longest: number }
/** By the count's own names of kinds. */
export type Shape = Readonly<Record<string, Many>>;

/** The shapes in what the count printed, each chat's in its order. */
export function shapesIn(printed: string): Shape[] {
  return printed.split(/^chat \d+: .*$/m).slice(1).map((chat) => Object.fromEntries(
    [...chat.matchAll(/^ +(\w[\w ]*): (\d+), bytes (\d+), longest (\d+)/gm)].map(([, kind = "", count, bytes, longest]) => [kind, { count: Number(count), bytes: Number(bytes), longest: Number(longest) }]),
  ));
}
/** The same mix and the same sizes, with `part` of the entries. The longest of a kind stays while there is one. */
export const scaled = (shape: Shape, part: number): Shape => Object.fromEntries(Object.entries(shape).map(([kind, { count, bytes, longest }]) => {
  const fewer = Math.max(Math.round(count * part), 1);
  return [kind, { count: fewer, longest, bytes: longest + Math.max(fewer - 1, 0) * (count > 1 ? (bytes - longest) / (count - 1) : 0) }];
}));

/** The words nobody else says, by which a demo finds the first turn, and one that only the old chat answers. */
export const FIRST = "OLDWORDS the very first question";
export const FARE = "OLDWORDS The ferry to Cacilhas costs 1.40 euro.";

/** Numbers from 0 to 1 that look like chance and are the same in each run. */
function chance(seed: number): () => number {
  let state = seed;
  return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}
const next = chance(680);
const SOUNDS = ["ba", "den", "ko", "ri", "sul", "mo", "ta", "vel", "ni", "gor", "pe", "lum"];
const VOCABULARY = Array.from({ length: 4_000 }, () => Array.from({ length: 1 + Math.floor(next() * 4) }, () => SOUNDS[Math.floor(next() * SOUNDS.length)]).join(""));
const ENDS = [" ", " ", " ", " ", " ", " ", ", ", ". ", ".\n", "\n  ", ' "', "/", ": "];
const NOISE = Buffer.from(Array.from({ length: 6_000_000 }, () => Math.floor(next() * 256)));
/** New ones each time: a store that finds repeats would keep the same ones only once. */
export const madeUp = (size: number) => {
  let text = "";
  while (text.length < size) text += `${VOCABULARY[Math.floor(next() * VOCABULARY.length)] ?? ""}${ENDS[Math.floor(next() * ENDS.length)] ?? ""}`;
  return text.slice(0, size);
};

/** A picture of noise, which takes `size` letters in base64. */
function picture(size: number): string {
  const side = Math.max(Math.floor(Math.sqrt((size * 3) / 4 / 3)), 1);
  const lines = Array.from({ length: side }, (_none, at) => Buffer.concat([Buffer.alloc(1), NOISE.subarray((at * side * 3) % (NOISE.length - side * 3)).subarray(0, side * 3)]));
  const chunk = (name: string, data: Buffer) => {
    const named = Buffer.concat([Buffer.from(name), data]);
    const [length, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([length, named, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(side, 0);
  head.writeUInt32BE(side, 4);
  head.set([8, 2], 8);
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.concat(lines), { level: 0 })), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

/** Writes a chat of that shape, line after line: no more than one is held. */
export function writeShaped(file: string, shape: Shape): void {
  const many = (kind: string): Many => shape[kind] ?? { count: 0, bytes: 0, longest: 0 };
  /** The size of the next one of its kind: the longest in the middle, the others half to one and a half times the rest's average. */
  const given = new Map<string, number>();
  const size = (kind: string): number => {
    const { count, bytes, longest } = many(kind);
    const at = given.get(kind) ?? 0;
    given.set(kind, at + 1);
    if (at === Math.floor(count / 2)) return longest;
    return Math.min(longest, Math.max(1, Math.round(((bytes - longest) / Math.max(count - 1, 1)) * (at % 2 === 0 ? 0.5 : 1.5))));
  };
  /** Whether the `at`-th of `all` has one of `count` things that are spread evenly over them. */
  const falls = (at: number, count: number, all: number) => Math.floor(((at + 1) * count) / all) > Math.floor((at * count) / all);

  const out = openSync(file, "w", 0o600);
  let [lines, last]: [number, string | null] = [0, null];
  const START = Date.UTC(2020, 10, 3, 9);
  const add = (fields: Readonly<Record<string, unknown>>) => {
    const id = `e${String(lines)}`;
    writeSync(out, `${JSON.stringify({ ...fields, id, parentId: last, timestamp: new Date(START + lines * 60_000).toISOString() })}\n`);
    lines += 1;
    last = id;
  };
  const message = (fields: Readonly<Record<string, unknown>>) => { add({ type: "message", message: { ...fields, timestamp: START + lines * 60_000 } }); };
  const usage = { input: 1200, output: 300, cacheRead: 90_000, cacheWrite: 1000, totalTokens: 92_500, cost: { input: 0.01, output: 0.02, cacheRead: 0.03, cacheWrite: 0.01, total: 0.07 } };
  const [people, answers, results] = [many("person").count, many("exo").count, many("tool result").count];
  const alone = Math.max(answers - results, 0);
  const beside = Math.max(many("text").count - people - alone, 0);
  let [asked, answered] = [0, 0];
  // What the numbers of an answer's parts leave of its whole: mostly the seal that a model puts on a thought.
  const seal = Math.max(0, Math.round((many("exo").bytes - answers * 700 - ["thinking", "tool call", "text"].reduce((sum, kind) => sum + many(kind).bytes, 0)) / Math.max(many("thinking").count, 1)));
  const answer = (text: string, more: readonly object[]) => {
    const thinks = falls(answered, Math.min(many("thinking").count, answers), answers);
    answered += 1;
    const broke = more.length === 0 && answered % 40 === 0;
    message({ role: "assistant", content: [...(thinks ? [{ type: "thinking", thinking: madeUp(size("thinking")), thinkingSignature: NOISE.toString("base64", answered, answered + Math.floor((seal * 3) / 4)) }] : []), ...(text === "" ? [] : [{ type: "text", text }]), ...more], api: "made-up", provider: "made-up", model: "made-up", usage, stopReason: more.length > 0 ? "toolUse" : broke ? "error" : "stop", ...(broke && { errorMessage: "the model was overloaded" }) });
  };
  let cards = 0;
  const kinds: Readonly<Record<string, (at: number) => void>> = {
    person: () => {
      const text = asked === 0 ? FIRST : asked === Math.floor(people / 2) ? `And the ferry? ${madeUp(40)}` : madeUp(size("text"));
      asked += 1;
      message({ role: "user", content: [{ type: "text", text }] });
    },
    alone: (at) => { answer(at === Math.floor(alone / 2) ? FARE : madeUp(size("text")), []); },
    "tool result": (at) => {
      const [id, isPage] = [`c${String(at)}`, falls(at, Math.round(many("result details").count * 0.47), results)];
      const toolName = isPage ? "update_exosurface" : "bash";
      answer(falls(at, beside, results) ? madeUp(size("text")) : "", [{ type: "toolCall", id, name: toolName, arguments: { command: madeUp(size("tool call")) } }]);
      const parts = Math.max(1, falls(at, Math.max(many("result text").count - results, 0), results) ? 2 : 1);
      const content: object[] = Array.from({ length: parts }, () => ({ type: "text", text: madeUp(size("result text")) }));
      if (falls(at, many("result picture").count, results)) content.push({ type: "image", mimeType: "image/png", data: picture(size("result picture")) });
      const hasDetails = isPage || falls(at, many("result details").count, results);
      if (isPage) cards += 1;
      message({ role: "toolResult", toolCallId: id, toolName, content, isError: at % 26 === 25, ...(hasDetails && { details: { delta: madeUp(size("result details")), revision: cards, ...(isPage && { cards: [{ surface: "trip", action: cards % 3 === 0 ? "drew" : "edited", revision: cards }] }) } }) });
    },
    compaction: () => { add({ type: "compaction", summary: madeUp(size("summary")), firstKeptEntryId: last, tokensBefore: 90_000 }); },
    custom: () => { add({ type: "custom", customType: "exosurface-composition-commit", data: { made: madeUp(size("custom data")) } }); },
    custom_message: (at) => { add({ type: "custom_message", customType: "made-up", content: madeUp(size("custom_message") - 200), display: at % 5 !== 0 }); },
    other: () => { message({ role: "system", content: madeUp(size("other")) }); },
    context_edit: () => { add({ type: "context_edit", edits: [] }); },
    model_change: () => { add({ type: "model_change", provider: "made-up", modelId: "made-up" }); },
    thinking_level_change: () => { add({ type: "thinking_level_change", thinkingLevel: "high" }); },
  };
  writeSync(out, `${JSON.stringify({ type: "session", version: 3, id: "made-up", timestamp: new Date(START).toISOString(), cwd: "/made/up" })}\n`);
  const order = Object.keys(kinds).flatMap((kind) => {
    const count = kind === "alone" ? alone : many(kind).count;
    // The person begins, and Exo has the last word.
    return Array.from({ length: count }, (_none, at) => ({ kind, at, where: kind === "person" ? at / count : (at + 0.5) / count }));
  }).sort((one, other) => one.where - other.where);
  for (const { kind, at } of order) kinds[kind]?.(at);
  closeSync(out);
}
