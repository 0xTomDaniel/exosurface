// The form in which Exo reads and writes blocks. This file alone knows it, so a later snapshot format replaces this file and
// leaves how a change is saved and how an act is kept. It judges nothing: the live document says what fits, in its own words.
import { arr, int, type JsonValue, lit, map, nullable, obj, oneOf, opt, type Schema, type Static, str, union, unknown } from "@earendil-works/pi-roam/v1";
// Types alone: the page has this file too (contract.ts), and that one runs on the server only.
import type { Start } from "../roam-page-code/built/live-sections.js";
import type { PartBack as MarkedPart, WrittenSection } from "../roam-page-code/built/live-write.js";
import type { Message } from "./editor/threads.ts";
import type { SurfaceEdit } from "./surfaces.ts";
import { whenOf } from "./when.ts";

/** Any JSON. Cast: Pi Roam has no schema of that name, and carries nothing else. */
const anyJson = unknown() as Schema<JsonValue>;
/** One block: a `BlockBody` of editor/blocks.ts with its ref, the words of each text it has, and its place. */
const Written = obj({
  ref: str(),
  type: str(),
  value: map(anyJson),
  words: map(str()),
  parent: opt(nullable(str())),
  before: opt(nullable(str())),
});
const Priority = oneOf("high", "medium", "low");
const revision = int({ min: 0 });
const path = arr(str());
/**
 * The most letters one answer to Exo has, as JSON: about 4,500 tokens. Pi Roam takes the middle out of what a script gives
 * back past 40,000 letters (10,000 tokens, four letters each), and one script may give back a read and a search.
 */
export const LETTERS = 18_000;
/** The letters of a search's answer that are left for what was said (`Said`); what stands on the surface has the rest. */
export const SAID_LETTERS = 6_000;
/** Those that are left for what stood on the surface once (`Stood`). */
export const STOOD_LETTERS = 4_000;
/** Where an answer goes on: the `next` of the part before. */
const after = opt(str());
/** What each part says of the whole: where it goes on, null at its end, and whether the surface changed since the first part, whose `revision` each part has. */
const on = { next: nullable(str()), changed: opt(lit(true)) };
/** Which section Exo reads: the one the block `ref` is in, a heading's own, or the one `from` is in, from there on; none for the index and what stands before the first heading. With `version` it is read in that version, and with neither all of it. */
export const Look = obj({ ref: opt(str()), from: opt(str()), version: opt(str()), after });
/** What `read` takes of Exo: a look, or with `versions` the list of them, from the last one of the `day` or before it on; `after` alone goes with it. */
export const LookOrList = obj({ ref: opt(str()), from: opt(str()), version: opt(str()), versions: opt(lit(true)), day: opt(str({ pattern: "^\\d{4}-\\d\\d-\\d\\d$" })), after });
/** One part of a section as Exo reads it, in reading order (`BlockRead` of live-sections.ts says what a piece of a block is), and without a `ref` or `from` of the index of all sections, or of all blocks of a `version`. */
export const Reading = obj({
  revision,
  version: opt(str()),
  section: obj({
    ref: nullable(str()), path, keep: arr(obj({ ref: str(), keep: oneOf("words", "value"), by: oneOf("person", "exo"), group: opt(str()), open: opt(oneOf("always", "untyped")) })),
    blocks: arr(obj({ ref: str(), type: str(), value: opt(map(anyJson)), valueText: opt(str()), parent: nullable(str()), priority: opt(Priority), words: map(str()), cut: opt(obj({ from: int(), to: int(), of: int() })) })),
  }),
  index: opt(arr(obj({ ref: nullable(str()), path, level: int() }))),
  /** For `write` alone: what this part says of itself when it comes back. A `version` has none, as it is not to be written back. */
  asRead: opt(str()),
  ...on,
});
/** The versions, the newest first: who made each and when, what it changed since the one before, and whose act it was for. `unreadable`: what is stored of it says neither. */
export const Listing = obj({
  versions: arr(obj({
    version: str(), unreadable: opt(lit(true)), who: opt(str()), at: opt(str()),
    did: opt(obj({ did: str(), many: int(), words: opt(str()) })), for: opt(obj({ kind: str(), name: str(), words: opt(str()) })),
  })),
  next: nullable(str()),
});
/** All that `read` answers Exo. */
export const ReadingOrListing = union([Reading, Listing]);
export const Search = obj({ words: str(), after });
/** Who did it and when. `by`: it was so by then, as nothing kept says when it was done. No `who`: nothing kept says it. */
const doing = { who: opt(str()), at: opt(str()), by: opt(str()) };
/** What stood on the surface and stands so no more, the last to go first: each text with the words sought, and what a block that has them now said before in any of its places. One for each text, however many versions have it, from the `first` to the `last`; `more`: so many others its place had. `unreadable`: some of what is kept could not be read, so there may be more. */
export const Stood = obj({
  found: arr(obj({ ref: str(), slot: str(), words: str(), first: str(), last: str(), wrote: obj(doing), gone: obj({ how: oneOf("changed", "removed"), ...doing }), more: opt(int()) })),
  unreadable: opt(lit(true)), next: nullable(str()),
});
const found = { revision, ...on, matches: arr(obj({ ref: str(), slot: opt(str()), section: nullable(str()), path, excerpt: str(), wrote: opt(obj(doing)) })), before: Stood };
export const Found = obj(found);
/** What was said here with the words sought, the newest first: `entry` is its number in Pi Roam's history, and a comment of Exo's has its `thread` instead. `question`: Exo's, which the words answered in its sheet; without `who` nothing kept says who did, and `by` stands for `at`. `some`: nothing has all the words, and these have the most of them. */
export const Said = obj({ found: arr(obj({ entry: opt(int()), thread: opt(str()), blockGone: opt(lit(true)), who: opt(str()), at: opt(str()), by: opt(str()), question: opt(str()), words: str() })), some: opt(lit(true)), next: nullable(str()) });
/** All that a search gives Exo: what the surface's live document found, and what its worker did. */
export const FoundAndSaid = obj({ ...found, said: Said });
/** Which act of the round a change is for, by the id Exo got it with. */
const answers = opt(str());
/** What a change comes with beside itself. */
const change = { answers, /** Why, in a few words for the person. */ why: opt(str()) };
export const Insert = obj({ revision, blocks: arr(Written, { min: 1 }), ...change });
export const Change = obj({
  revision,
  edits: arr(obj({ ref: str(), slot: opt(str()), old: str(), new: str() }), { min: 1 }),
  ...change,
});
export const Remove = obj({ revision, refs: arr(str(), { min: 1 }), ...change });
export const Move = obj({ revision, moves: arr(obj({ ref: str(), parent: opt(nullable(str())), before: opt(nullable(str())) }), { min: 1 }), ...change });
export const Value = obj({
  revision,
  edits: arr(obj({ ref: str(), field: str(), value: opt(anyJson), words: opt(arr(obj({ ref: opt(str()), slot: str(), text: str() }))) }), { min: 1 }),
  ...change,
});
/** One answer of `read`, handed back: `Reading` as it came, with the section's blocks as they are to be. Its `path`, `keep` and `index` say nothing here, and a block's `priority` is to be the one it was read with. */
const PartBack = obj({
  revision,
  version: opt(str()),
  asRead: opt(str()),
  section: obj({
    ref: nullable(str()), path: opt(path), keep: opt(arr(anyJson)),
    blocks: arr(obj({ ref: str(), type: str(), value: opt(map(anyJson)), valueText: opt(str()), words: map(str()), parent: opt(nullable(str())), priority: opt(nullable(Priority)), cut: opt(anyJson) })),
  }),
  index: opt(arr(anyJson)),
  next: opt(nullable(str())),
  changed: opt(anyJson),
});
export const Write = obj({ parts: arr(PartBack, { min: 1 }), ...change });
/** What is not named of a block stays; null takes it away. */
export const Mark = obj({ revision, marks: arr(obj({ ref: str(), keep: opt(nullable(oneOf("words", "value"))), priority: opt(nullable(Priority)) }), { min: 1 }), ...change });
export const Revised = obj({ revision });
export const Reply = obj({ thread: str(), text: str() });
export const Comment = obj({ ref: str(), text: str(), answers });
/** The thread the words are in. */
export const Replied = obj({ thread: str() });

export const insertEdits = ({ blocks }: Static<typeof Insert>): SurfaceEdit[] =>
  // Cast as surfaces.ts does it: whether a value fits its type is the document's to say.
  blocks.map(({ ref, type, value, words, parent = null, before = null }) =>
    ({ do: "insert", block: { ref, type, text: "" in words, value }, words, parent, before }) as SurfaceEdit);
export const changeEdits = ({ edits }: Static<typeof Change>): SurfaceEdit[] => edits.map((edit) => ({ do: "text", ...edit }));
export const removeEdits = ({ refs }: Static<typeof Remove>): SurfaceEdit[] => refs.map((ref) => ({ do: "remove", ref }));
export const moveEdits = ({ moves }: Static<typeof Move>): SurfaceEdit[] =>
  moves.map(({ ref, parent = null, before = null }) => ({ do: "move", ref, parent, before }));
export const valueEdits = ({ edits }: Static<typeof Value>): SurfaceEdit[] => edits.map((edit) => ({ do: "value", ...edit }));
/** Kept with its value, a block takes no priority from Exo: that Keep comes after the priority, any other before it. */
export const markEdits = ({ marks }: Static<typeof Mark>): SurfaceEdit[] =>
  marks.flatMap(({ ref, keep, priority }) => {
    const kept: SurfaceEdit[] = keep === undefined ? [] : [{ do: "keep", ref, keep }];
    const set: SurfaceEdit[] = priority === undefined ? [] : [{ do: "priority", ref, priority }];
    return keep === "value" ? [...set, ...kept] : [...kept, ...set];
  });
/**
 * The sections in `parts`, each put together from its own, with the oldest revision among them; or why they are none: a part
 * of a block or of a section is not the whole, and what is missing from it was not taken away.
 */
export function writtenBack(parts: Static<typeof Write>["parts"]): { readonly ok: true; readonly seen: number; readonly sections: readonly WrittenSection[]; readonly parts: readonly MarkedPart[] } | { readonly ok: false; readonly reason: string } {
  const sections = new Map<string | null, { blocks: WrittenSection["blocks"][number][]; next: string | null }>(), marked: MarkedPart[] = [];
  for (const { revision, version, asRead, section: { ref, blocks }, next = null } of parts) {
    if (version !== undefined) return { ok: false, reason: `This was read in the version ${version}, so it cannot be written back. Read what is there now, and write that as it is to be. Nothing was changed.` };
    if (asRead === undefined) return { ok: false, reason: "An answer comes back without its `asRead`: give each back as it came. Nothing was changed." };
    marked.push({ revision, section: ref, mark: asRead });
    const section = sections.get(ref) ?? { blocks: [], next };
    section.next = next;
    for (const { value, valueText, cut, ...block } of blocks) {
      if (cut !== undefined || valueText !== undefined || value === undefined)
        return { ok: false, reason: `The block ${block.ref} was read only in part, so it cannot be written back. Use change, value, move or remove for what is different here. Nothing was changed.` };
      section.blocks.push({ ...block, value });
    }
    sections.set(ref, section);
  }
  for (const [ref, { next }] of sections)
    if (next !== null) return { ok: false, reason: `${ref === null ? "What stands before the first heading" : `The section ${ref}`} was read only in part: read on with its \`next\`, and give back every part. Nothing was changed.` };
  return { ok: true, seen: Math.min(...parts.map(({ revision }) => revision)), sections: [...sections].map(([ref, { blocks }]) => ({ ref, blocks })), parts: marked };
}

/** Where an answer goes and how a turn ends: told with the surface in every request (view-now.ts), and in the guide. */
const ANSWER =
  "The person sees only the surface, never the Chat. Answer on the surface, a comment with reply; once it stands there, end the turn without any words.";
/** Whom to ask for what is long ago: told where `ANSWER` is, as Pi Roam's own words name only its history search, which lacks what a person said on a surface (#709). */
const FINDS = "search({words}): what stands or was ever said here, with dates.";
/** The letters beside what the server gives: what present.ts says first, `now` and the tags. */
const AROUND = 500;
/** The view as Exo reads it (view-now.ts gives it anew for each request): `start` in the letters that are left for it of one answer. */
export const starting = (start: (letters: number) => Start) => {
  const told = { answer: ANSWER, find: FINDS };
  return { ...told, ...start(LETTERS - AROUND - JSON.stringify(told).length) };
};

/** The versions as the server lists them (`versions` of contract.ts). */
interface Lines {
  readonly versions: readonly ({ readonly id: string; readonly unreadable: true } | {
    readonly id: string; readonly author: { readonly kind: "exo" } | { readonly kind: "person"; readonly name: string }; readonly time: string;
    readonly did: { readonly did: string; readonly many: number; readonly words: string | null } | null; readonly for: { readonly kind: string; readonly name: string; readonly words: string | null } | null;
  })[];
  readonly next: string | null;
}
/** That list as Exo reads it, as much as one answer holds. */
export function listed({ versions, next }: Lines): Static<typeof Listing> {
  const said = <T extends { readonly words: string | null }>({ words, ...one }: T) => ({ ...one, ...(words !== null && { words }) });
  const all = versions.map((one) => ("unreadable" in one ? { version: one.id, unreadable: true as const } : {
    version: one.id, who: one.author.kind === "exo" ? "Exo" : one.author.name, at: whenOf(Date.parse(one.time)), ...(one.did !== null && { did: said(one.did) }), ...(one.for !== null && { for: said(one.for) }),
  }));
  let left = LETTERS - 100;
  // At least one, however long.
  const cut = all.findIndex((one, at) => (left -= JSON.stringify(one).length + 1) < 0 && at > 0);
  // The name of the last one given is where the list goes on.
  return cut < 0 ? { versions: all, next } : { versions: all.slice(0, cut), next: all[cut - 1]?.version ?? null };
}

const byName = ({ author, text }: Message) => ({ by: author.kind === "exo" ? "Exo" : author.name, text });
/** What Exo reads with a comment: the messages of its thread before it, and how each other open thread on the block began. */
export const threadWritten = (before: readonly Message[], others: readonly Message[]) => ({
  messages: before.map(byName),
  others: others.map((first) => ({ thread: first.thread, ...byName({ ...first, text: first.text.split("\n", 1)[0] ?? "" }) })),
});

const PARTS =
  "An answer holds one part of what is long: while `next` is not null there is more, so ask the same again with `after` set to it. `changed`: the surface changed since the first part, so what you read of it may be old; `revision` stays the first part's.";
const REVISION = "`revision` is that of the answer that gave you the blocks you name here, the `<surface>` at the end of the request, a read or your own change, not of your latest answer and never of a search; the lowest when they are several, 0 on an empty surface.";
const ANSWERS = "`answers`: with several acts in your turn, the `act` in the `surface-act` of the one this is for; the first that is not over when left out.";
const WHY = "`why`: a few words for the person, at most 100 letters, when the reason is not plain from the change itself.";
const REFUSED = "One that is kept, gone or changed by someone since is refused, and then nothing is changed: read it anew, with read({from: ref}), for its words and a new `revision`.";
/** What Exo is told of each tool. */
export const SAYS = {
  read:
    "Reads one section as it is saved now: a heading and everything under it. `ref` is the heading's or any block's in it; `from` instead starts at that block, as for a match far down. With neither: `index`, every section's ref, heading path and level, then what stands before the first heading. " +
    "It answers the surface's revision, the blocks in reading order, each with its ref, type, value, parent, words and `priority` where it has one, and in `keep` what is kept among them or around them. " +
    `${PARTS} The same goes for each section in the \`<surface>\` at the end of the request, by its own \`next\` and \`ref\`, no \`ref\` where it is null, and for its index, by the \`next\` beside it and no \`ref\`. One with \`from\` starts at that block, which your act is about: a read without \`after\` gives it from its beginning. \`sectionsLeft\` is how many more there was no room for. \`changed\` in a row of that index: who else changed something there since your last turn, and when. ` +
    "Only a block too long for one answer, or the one your act is about where it is too long for its place in the `<surface>` at the end of the request, is cut inside: `cut` says how far of `of` this piece goes, and the next piece follows; `valueText` is a piece of its value as JSON. " +
    "`about` in a `surface-act` names the blocks the person selected: their words are about these. In a path \"…\" stands for what was left out; a heading's whole words are in its block. " +
    "`version` reads the surface as it once was instead: a `surface-changes` names the one its changes were recorded in. Alone it gives every block of it in reading order, with `ref` or `from` that section of it; it never changes, `keep` and `priority` are not in it, and it is no ground for a change, by its `revision` or by `write`: read what is there now first. " +
    "`versions` lists them instead, the newest first, or from the last one of a `day` (2026-07-08) or before it on, and `after` gives the next part: each with the name `version` takes, who made it, when, what it changed since the one before and whose act it was for.",
  search:
    "Finds words on the surface and in what was said here. `matches`: where they stand on the surface as it is saved now, one after the other as you wrote them, in headings and content, folded ones too, upper and lower case alike. Each match has the block's `ref`, the `section` it is in, its heading path, an excerpt and who `wrote` it as it stands, where that is kept; read({from: ref}) gives what stands there, and the `revision` to change it with: a search's is for no change. " +
    "`said`: what people said here, on the surface and before it in BB, and what you answered there in words or in comments and replies on the surface; also long ago, the newest first, each with who, `at` and an excerpt. `at` is the person's day and time then, by the clock of the machine Pi runs on, and its offset: tell them the day as it stands there, and the offset only when they ask. Each has all the words, anywhere and also inside longer ones; `some`: none has them all, these have the most. Only words as they were said are found: try others, also in the person's other language. tools.pi__context__tools__read({mode: \"items\", entries: [entry], around: 2}) gives what was said around it. A comment of yours has its `thread` in place of `entry`, and `blockGone` when its block is no longer on the surface; one that was taken back is not found. An answer to a question you asked with ask has the `question`; one that was declined is not found. `said` has its own `next`. " +
    "`before`: what stands so no more, the last to go first, each text once: those that had the words, and what the block of a match said earlier in any of its texts and values (`slot`), so a time is found by the words of its step. Each has who `wrote` it, who changed or removed it (`gone`), and the `first` and the `last` version that has it, which read({version, ref}) gives; `more`: its place had so many others, in older versions. `by` in place of `at`: it was so by then, and when it was done is not kept; without `who`, who did it is not kept. Only what stood when a version was made is there: words taken away before that are kept nowhere. `unreadable`: some older versions are damaged, so there may be more. It has its own `next` too. " + PARTS,
  insert:
    `Puts new blocks on the surface, all or none, each in the last place under \`parent\` (none: the surface itself) or before its child \`before\`. ${REVISION} ${ANSWERS} ${WHY} ` +
    "A block has a new ref (1 to 80 letters, digits, - or _), a type, a value, and in `words` each text it has by slot, \"\" for its main words; an empty text is \"\". " +
    'Types: text, value {as: "plain" | "caption" | "bullet"}, {as: "heading", level: 1 to 5} or {as: "callout", tone?, titled?: true with a "title" slot}. ' +
    'group, value {as: "stack" | "card" | "tab", or "toggle" with open}, and {as: "columns" | "tabs" | "divider"} without words. ' +
    'input, its label the main words, value {holds: "words"} with what is typed in the slot "value", {holds: "number", value, unit}, {holds: "time", value}, {holds: "check", value} or {holds: "choice", many, picked} holding option blocks, value {sends}. ' +
    'button, its label the main words, value {action, sends: the refs of the inputs whose values it offers, look: "default" | "primary" | "borderless"}. ' +
    'items, value {show, fields} with the slots "names" and "field:<id>", holding item blocks, value {fields}. diagram, value {}, its Mermaid source in the slot "source".',
  change: `Replaces exact words in blocks that are there, all or none: \`old\` must occur once in the text \`slot\` ("" when left out) of \`ref\`. For a text without words \`old\` is "", and \`new\` its first words. In a \`surface-changes\`, \`how: "taken back"\` is a change of yours that a person undid, \`before\` what you had made and \`act\` what it was for: do not make it again unless they ask. ${REVISION} ${ANSWERS} ${WHY}`,
  remove: `Removes blocks with all they hold, all or none; a person can put them back, with their comments. A line that asked you for something goes this way once you have done it. ${REFUSED} ${REVISION} ${ANSWERS} ${WHY}`,
  move: `Moves blocks, each with all it holds and a heading with its section, all or none: to the last place under \`parent\` (none: the surface itself) or before its child \`before\`. Ref, words and comments stay, so never remove and insert instead. ${REFUSED} ${REVISION} ${ANSWERS} ${WHY}`,
  value: `Sets one \`field\` of a block's value an edit, all or none; without \`value\` it takes the field away. An input's time, number or tick is the field "value", a choice's "picked"; an item's cell is "cell:<field>". Words are changed with change, also those typed in an input. \`words\`: the first ones of texts this adds. A block whose words are kept may still get a new time, number, tick, pick or state. ${REFUSED} ${REVISION} ${ANSWERS} ${WHY}`,
  write:
    "Writes whole sections back, for many changes at once; for one line change is better. `parts`: what `read` answered, each answer whole and as it came, but with `section.blocks` as you want them, in reading order. Only what is different changes, all or none: " +
    "a block at another place is moved, one with a new ref is new, one that is missing is removed. Give both sections when a block goes from one to the other. What you give back as you read it is left alone, also when someone typed in it since. Keep and `priority` are not changed here: use mark. " +
    `What is kept, gone or changed by someone since is refused, and then nothing is changed. After that, and after any change of your own, read each section again whole, with its \`ref\` and not with \`from\`, before you write it. ${ANSWERS} ${WHY}`,
  mark:
    "Keeps blocks and sets how much they matter, all or none; nothing moves. `keep`: \"words\" keeps a block's words and place, \"value\" its value too, null stops keeping it. Keep only what the person clearly relies on. " +
    `What a person kept is not yours to stop keeping: that is refused. \`priority\`: "high", "medium" or "low", null takes it away. What you leave out stays. ${REVISION} ${ANSWERS} ${WHY}`,
  comment: `Begins a new comment on the block \`ref\`, also a kept one: for what the person should know or decide there, not for a change you can make. It answers a finished change or a request, never a person's comment: use reply in its thread for that. A request about the whole surface names no block: begin it on the block nearest to what was asked, or insert the answer as a block. ${ANSWERS}`,
  reply: "Puts your answer in a comment thread, where the person asked. `thread` is the one named in the comment's `surface-act`: with several comments, reply in each one's own.",
} as const;

/**
 * How Exo is told to work here, beside its tools. At most 400 letters: Pi Roam leaves longer instructions out of what `api()`
 * shows and only names the call that gives them.
 */
export const GUIDE =
  `${ANSWER} search({words}): what was said. Make the smallest change that helps. When a finished change needs nothing, change nothing. Show, do not tell: table, timeline. ` +
  "Keep the person's words unless asked. read({ref}): section, read({}): index. Refused? Read.";
