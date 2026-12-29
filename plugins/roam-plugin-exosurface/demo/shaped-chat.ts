// Chats made up from numbers alone, in the form BB's Exosurface keeps them: how many of each kind, how many bytes of it, and the longest.
// The numbers are those that a count of real chats prints; not a word, a name or a date of one is in them, or here.
import { closeSync, openSync, writeSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";
import { z } from "zod";

const number = z.string().regex(/^\d+$/).transform(Number);
const Many = z.strictObject({ count: number, bytes: number, longest: number });
/** What the generator makes, by the count's own names. A chat of any size has the first ones. */
const Kinds = z.strictObject({
  "person": Many, "exo": Many, "tool result": Many, "text": Many, "tool call": Many, "result text": Many,
  "result picture": Many.optional(), "result details": Many.optional(), "thinking": Many.optional(), "custom data": Many.optional(), "summary": Many.optional(),
  "custom": Many.optional(), "custom_message": Many.optional(), "other": Many.optional(), "compaction": Many.optional(),
  "context_edit": Many.optional(), "model_change": Many.optional(), "thinking_level_change": Many.optional(), "session": Many.optional(),
});
/** What the second count says of all chats together, by its names: how many a chat has is its share, as large as its share of what they stand in. */
const SEEN = {
  "  page card, drew (SHOWN in BB)": "drew",
  "  page card, edited (SHOWN in BB)": "edited",
  "  tool result, failed": "failed",
  "  exo, ended by an error (its words shown in BB)": "broke",
  "custom_message, SHOWN in BB, not listed": "report",
} as const;
type Counted = keyof z.output<typeof Kinds>;
type Kind = Counted | (typeof SEEN)[keyof typeof SEEN];
type Size = z.output<typeof Many>;
export type Shape = Readonly<Partial<Record<Kind, Size | undefined>>>;
/** Kinds the count has a line for in each chat that has one, which are the chat's own rows: together they are all of them. */
const ROWS: readonly Counted[] = ["person", "exo", "tool result", "custom", "custom_message", "other", "compaction", "context_edit", "model_change", "thinking_level_change", "session"];

/**
 * The shapes in what the count printed, each chat's in its order. It prints text alone, so each line is held against the forms it has: a
 * line of another form, or a kind that is not known here, is an error that names the line's number, never what stands there. The count leaves out a kind of which there is
 * none: `absent` names those, and rows that are missing altogether are an error.
 */
export function shapesIn(printed: string): { readonly shape: Shape; readonly absent: readonly string[] }[] {
  const chats: { readonly rows: number; readonly kinds: Record<string, unknown> }[] = [];
  let isOver = false;
  for (const [at, line] of printed.trimEnd().split("\n").entries()) {
    const head = /^chat \d+: bytes \d+, rows (\d+), longest row \d+, not readable \d+, not on the last branch \d+$/.exec(line);
    const [, kind = "", count, bytes, longest] = /^ {4}(\w[\w ]*): (\d+), bytes (\d+), longest (\d+), over \d+: \d+$/.exec(line) ?? [];
    const kinds = chats.at(-1)?.kinds;
    if (!isOver && head !== null) chats.push({ rows: Number(head[1]), kinds: {} });
    else if (!isOver && kinds !== undefined && Object.hasOwn(Kinds.shape, kind) && !Object.hasOwn(kinds, kind)) kinds[kind] = { count, bytes, longest };
    else if (isOver || !/^( {2}rows by kind \(bytes of whole rows\)| {2}what is in them \(bytes of that alone\)|all: chats \d+, bytes \d+, rows not readable \d+)$/.test(line)) throw unknown(at);
    isOver = line.startsWith("all: ");
  }
  if (!isOver) throw new Error("the count has no last line: it is not whole");
  return chats.map(({ rows, kinds }, at) => {
    const { data: shape, error } = Kinds.safeParse(kinds);
    if (shape === undefined) throw new Error(`the count of chat ${String(at + 1)} lacks: ${error.issues.map(({ path }) => path[0]).join(", ")}`);
    const counted = ROWS.reduce((sum, kind) => sum + (shape[kind]?.count ?? 0), 0);
    if (counted !== rows) throw new Error(`the count of chat ${String(at + 1)} has ${String(rows)} rows, and ${String(counted)} by kind`);
    return { shape, absent: Object.keys(Kinds.shape).filter((kind) => !Object.hasOwn(shape, kind)) };
  });
}
const unknown = (at: number) => new Error(`the count's line ${String(at + 1)} has no form that is known here`);
const NONE: Size = { count: 0, bytes: 0, longest: 0 };
const countOf = (shape: Shape, kind: Kind) => shape[kind]?.count ?? 0;
/** Answers that call nothing. */
const aloneOf = (shape: Shape) => Math.max(countOf(shape, "exo") - countOf(shape, "tool result"), 0);

/** The shapes with what the second count printed of the same chats: which page lines, failures, errors and reports BB showed. Together they have exactly its numbers. */
export function withSeen(shapes: readonly Shape[], printed: string): Shape[] {
  const lines = printed.trimEnd().split("\n");
  if (!new RegExp(`^chats ${String(shapes.length)}, rows not readable \\d+$`).test(lines.at(-1) ?? "")) throw unknown(lines.length - 1);
  const said = new Map<string, number>();
  for (const [at, line] of lines.slice(0, -1).entries()) {
    const [, kind, count] = /^((?: {2})?\w[\w.,() -]*): (\d+), bytes \d+, longest \d+$/.exec(line) ?? [];
    if (kind === undefined || said.has(kind)) throw unknown(at);
    said.set(kind, Number(count));
  }
  const numberOf = (kind: string) => {
    const count = said.get(kind);
    if (count === undefined) throw new Error(`the count lacks: ${kind.trim()}`);
    return count;
  };
  const sum = (of: (shape: Shape) => number) => shapes.reduce((all, shape) => all + of(shape), 0);
  for (const [kind, counted] of [["message user", "person"], ["message assistant", "exo"], ["message toolResult", "tool result"]] as const) if (numberOf(kind) !== sum((shape) => countOf(shape, counted))) throw new Error(`the two counts are not of the same chats: ${counted}`);
  const standIn: Readonly<Record<(typeof SEEN)[keyof typeof SEEN], (shape: Shape) => number>> = {
    drew: (shape) => countOf(shape, "result details"),
    edited: (shape) => countOf(shape, "result details"),
    // Apart from the page lines: one that failed has none.
    failed: (shape) => countOf(shape, "tool result") - countOf(shape, "result details"),
    broke: aloneOf,
    report: (shape) => countOf(shape, "custom_message"),
  };
  const shares = Object.entries(SEEN).map(([name, kind]) => {
    const [all, places] = [numberOf(name), sum(standIn[kind])];
    if (all > places) throw new Error(`the count has more than there is room for: ${name.trim()}`);
    let before = 0;
    return shapes.map((shape) => {
      const from = before;
      before += standIn[kind](shape);
      return [kind, { count: places === 0 ? 0 : Math.floor((before * all) / places) - Math.floor((from * all) / places), bytes: 0, longest: 0 }] as const;
    });
  });
  return shapes.map((shape, at) => ({ ...shape, ...Object.fromEntries(shares.flatMap((share) => share.slice(at, at + 1))) }));
}

/** The same mix and the same sizes, with `part` of the entries. The longest of a kind stays while there is one. */
export const scaled = (shape: Shape, part: number): Shape => Object.fromEntries(Object.entries(shape).flatMap(([kind, { count, bytes, longest } = NONE]) => {
  if (count === 0) return [];
  const fewer = Math.max(Math.round(count * part), 1);
  return [[kind, { count: fewer, longest, bytes: longest + (fewer - 1) * (count > 1 ? (bytes - longest) / (count - 1) : 0) }]];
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

/** A picture of noise, which takes `size` letters in base64. No two are the same: a store may keep the same one only once. */
function picture(size: number): string {
  const side = Math.max(Math.floor(Math.sqrt((size * 3) / 4 / 3)), 1);
  const [shift, turn] = [Math.floor(next() * NOISE.length), Math.floor(next() * 256)];
  const lines = Array.from({ length: side }, (_none, at) => Buffer.concat([Buffer.alloc(1), NOISE.subarray((shift + at * side * 3) % (NOISE.length - side * 3)).subarray(0, side * 3).map((byte) => byte ^ turn)]));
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

/** What a row of one text takes beside it. */
const BARE = 185;
const wordsIn = ({ count, bytes, longest }: Size): Size => ({ count, bytes: Math.max(bytes - count * BARE, count), longest: Math.max(longest - BARE, 1) });
/** Exo's own words: the count's "text" holds the person's and the reports' too, and one without a letter for each instruction. */
function exoWords(shape: Shape, person: Size, reports: Size): Size {
  const text = shape.text ?? NONE;
  const count = Math.max(text.count - person.count - reports.count - countOf(shape, "other"), 0);
  const bytes = Math.max(text.bytes - person.bytes - reports.bytes, count);
  // Its longest is known only when it is nobody else's. If not: a guess.
  const isAnothers = Math.max(person.longest, reports.longest) + BARE >= text.longest;
  return { count, bytes, longest: isAnothers ? Math.min(Math.ceil((4 * bytes) / Math.max(count, 1)), bytes) : text.longest };
}
/** The pictures of each result that has one: one, but in the middle as many as the longest row needs beside the longest picture. */
function picturesOf(shape: Shape): number[][] {
  const { count, bytes, longest } = shape["result picture"] ?? NONE;
  if (count === 0) return [];
  const room = (shape["tool result"]?.longest ?? 0) - longest;
  const more = room > 100_000 ? Math.min(Math.ceil(room / longest), count - 1) : 0;
  const together = [longest, ...Array.from({ length: more }, () => Math.min(Math.floor(room / more), longest))];
  const others = count - together.length;
  const average = (bytes - together.reduce((sum, one) => sum + one, 0)) / Math.max(others, 1);
  const each = Array.from({ length: others }, (_none, at) => [Math.min(longest, Math.max(100, Math.round(average * (at % 2 === 0 ? 0.5 : 1.5))))]);
  return each.toSpliced(Math.floor(others / 2), 0, together);
}

/** Writes a chat of that shape, line after line: no more than one is held. */
export function writeShaped(file: string, shape: Shape): void {
  const many = (kind: Kind) => shape[kind] ?? NONE;
  const [personWords, reportWords] = [wordsIn(many("person")), wordsIn(many("custom_message"))];
  const ownWords = exoWords(shape, personWords, reportWords);
  /** The size of the next one of its kind: the longest in the middle, the others half to one and a half times the rest's average. */
  const given = new Map<Size, number>();
  const sizeIn = (all: Size): number => {
    const { count, bytes, longest } = all;
    const at = given.get(all) ?? 0;
    given.set(all, at + 1);
    if (at === Math.floor(count / 2)) return longest;
    return Math.min(longest, Math.max(1, Math.round(((bytes - longest) / Math.max(count - 1, 1)) * (at % 2 === 0 ? 0.5 : 1.5))));
  };
  const size = (kind: Kind) => sizeIn(many(kind));
  /** Whether the `at`-th of `all` has one of `count` things that are spread evenly over them. */
  const falls = (at: number, count: number, all: number) => all > 0 && Math.floor(((at + 1) * count) / all) > Math.floor((at * count) / all);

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
  const alone = aloneOf(shape);
  const calling = answers - alone;
  const beside = Math.max(ownWords.count - alone, 0);
  const pictured = picturesOf(shape);
  const withPicture = pictured.length;
  const [detailed, pages] = [many("result details").count, many("drew").count + many("edited").count];
  let [asked, answered, called, withDetails, cards] = [0, 0, 0, 0, 0];
  // What the numbers of an answer's parts leave of its whole: mostly the seal that a model puts on a thought.
  const seal = Math.max(0, Math.round((many("exo").bytes - answers * 700 - many("thinking").bytes - many("tool call").bytes - ownWords.bytes) / Math.max(many("thinking").count, 1)));
  const answer = (text: string, more: readonly object[], broke = false) => {
    const thinks = falls(answered, Math.min(many("thinking").count, answers), answers);
    answered += 1;
    message({ role: "assistant", content: [...(thinks ? [{ type: "thinking", thinking: madeUp(size("thinking")), thinkingSignature: NOISE.toString("base64", answered, answered + Math.floor((seal * 3) / 4)) }] : []), ...(text === "" ? [] : [{ type: "text", text }]), ...more], api: "made-up", provider: "made-up", model: "made-up", usage, stopReason: more.length > 0 ? "toolUse" : broke ? "error" : "stop", ...(broke && { errorMessage: "the model was overloaded" }) });
  };
  /** The next call: whether its result has details, is a page that Exo drew or edited, or failed. */
  const nextCall = () => {
    const at = called;
    const hasDetails = falls(at, detailed, results);
    const isPage = hasDetails && falls(withDetails, pages, detailed);
    const isError = !hasDetails && falls(at - withDetails, many("failed").count, results - detailed);
    called += 1;
    if (hasDetails) withDetails += 1;
    return { at, id: `c${String(at)}`, name: isPage ? "update_exosurface" : "bash", hasDetails, isPage, isError };
  };
  const result = ({ at, id, name, hasDetails, isPage, isError }: ReturnType<typeof nextCall>) => {
    if (isPage) cards += 1;
    const content: object[] = Array.from({ length: falls(at, Math.max(many("result text").count - results, 0), results) ? 2 : 1 }, () => ({ type: "text", text: madeUp(size("result text")) }));
    if (falls(at, withPicture, results)) for (const letters of pictured.shift() ?? []) content.push({ type: "image", mimeType: "image/png", data: picture(letters) });
    message({ role: "toolResult", toolCallId: id, toolName: name, content, isError, ...(hasDetails && { details: { delta: madeUp(size("result details")), revision: cards, ...(isPage && { cards: [{ surface: "trip", action: falls(cards - 1, many("drew").count, pages) ? "drew" : "edited", revision: cards }] }) } }) });
  };
  const kinds = {
    person: () => {
      const text = asked === 0 ? FIRST : asked === Math.floor(people / 2) ? `And the ferry? ${madeUp(40)}` : madeUp(sizeIn(personWords));
      asked += 1;
      message({ role: "user", content: [{ type: "text", text }] });
    },
    alone: (at: number) => { answer(at === Math.floor(alone / 2) ? FARE : falls(at, ownWords.count, alone) || ownWords.count >= alone ? madeUp(sizeIn(ownWords)) : "", [], falls(at, many("broke").count, alone)); },
    calling: (at: number) => {
      // An answer may call twice: there are more results than answers in some chats.
      const calls = Array.from({ length: Math.floor(((at + 1) * results) / calling) - Math.floor((at * results) / calling) }, nextCall);
      answer(falls(at, beside, calling) ? madeUp(sizeIn(ownWords)) : "", calls.map(({ id, name }) => ({ type: "toolCall", id, name, arguments: { command: madeUp(size("tool call")) } })));
      for (const call of calls) result(call);
    },
    compaction: () => { add({ type: "compaction", summary: madeUp(size("summary")), firstKeptEntryId: last, tokensBefore: 90_000 }); },
    custom: () => { add({ type: "custom", customType: "exosurface-composition-commit", data: { made: madeUp(size("custom data")) } }); },
    custom_message: (at: number) => { add({ type: "custom_message", customType: "made-up", content: madeUp(sizeIn(reportWords)), display: falls(at, many("report").count, many("custom_message").count) }); },
    other: () => { message({ role: "system", content: "", instructions: madeUp(size("other")) }); },
    context_edit: () => { add({ type: "context_edit", edits: [] }); },
    model_change: () => { add({ type: "model_change", provider: "made-up", modelId: "made-up" }); },
    thinking_level_change: () => { add({ type: "thinking_level_change", thinkingLevel: "high" }); },
  };
  writeSync(out, `${JSON.stringify({ type: "session", version: 3, id: "made-up", timestamp: new Date(START).toISOString(), cwd: "/made/up" })}\n`);
  const order = (Object.keys(kinds) as (keyof typeof kinds)[]).flatMap((kind) => {
    const count = kind === "alone" ? alone : kind === "calling" ? calling : many(kind).count;
    // The person begins, and Exo has the last word.
    return Array.from({ length: count }, (_none, at) => ({ kind, at, where: kind === "person" ? at / count : (at + 0.5) / count }));
  }).sort((one, other) => one.where - other.where);
  for (const { kind, at } of order) kinds[kind](at);
  closeSync(out);
}
