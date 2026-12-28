// The form in which Exo reads and writes blocks. This file alone knows it, so a later snapshot format replaces this file and
// leaves how a change is saved and how an act is kept. It judges nothing: the live document says what fits, in its own words.
import { arr, int, type JsonValue, map, nullable, obj, oneOf, opt, type Schema, type Static, str, unknown } from "@earendil-works/pi-roam/v1";
import type { IndexRow, Match, Section } from "../roam-page-code/built/live-sections.js";
import type { Message } from "./editor/threads.ts";
import type { SurfaceEdit } from "./surfaces.ts";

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
const revision = int({ min: 0 });
const path = arr(str());
/** Which section Exo reads: the one the block `ref` is in, a heading's own; none for what stands before the first heading. */
export const Look = obj({ ref: opt(str()) });
/** One section as Exo reads it, in reading order, and without a `ref` asked for the index of all sections. */
export const Reading = obj({
  revision,
  section: obj({ ref: nullable(str()), path, keep: arr(obj({ ref: str(), keep: oneOf("words", "value"), by: oneOf("person", "exo"), group: opt(str()), open: opt(oneOf("always", "untyped")) })), blocks: arr(Written) }),
  index: opt(arr(obj({ ref: nullable(str()), path, level: int() }))),
});
export const Search = obj({ words: str() });
export const Found = obj({ revision, matches: arr(obj({ ref: str(), slot: opt(str()), section: nullable(str()), path, excerpt: str() })) });
/** Which act of the round a change is for, by the id Exo got it with. */
const answers = opt(str());
export const Insert = obj({ revision, blocks: arr(Written, { min: 1 }), answers });
export const Change = obj({
  revision,
  edits: arr(obj({ ref: str(), slot: opt(str()), old: str(), new: str() }), { min: 1 }),
  answers,
});
export const Remove = obj({ revision, refs: arr(str(), { min: 1 }), answers });
export const Move = obj({ revision, moves: arr(obj({ ref: str(), parent: opt(nullable(str())), before: opt(nullable(str())) }), { min: 1 }), answers });
export const Value = obj({
  revision,
  edits: arr(obj({ ref: str(), field: str(), value: opt(anyJson), words: opt(arr(obj({ ref: opt(str()), slot: str(), text: str() }))) }), { min: 1 }),
  answers,
});
export const Revised = obj({ revision });
export const Reply = obj({ thread: str(), text: str() });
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

/** A section as Exo reads it: its blocks in their one written form, and what is kept in it and around it. */
const sectionWritten = ({ ref, path, blocks, keep }: Section): Static<typeof Reading>["section"] => ({
  ref, path, keep,
  blocks: blocks.map(({ ref, type, value, parent, words }) => ({ ref, type, value, parent, words })),
});
/** Where an answer goes and how a turn ends: told at the start of every turn an act on the surface began, and in the guide. */
const ANSWER =
  "The person sees only the surface, never the Chat. Answer on the surface, a comment with reply; once it stands there, end the turn without any words.";
/** What a turn starts with, as Exo reads it. */
export const starting = (revision: number, sections: readonly Section[], index: readonly IndexRow[]) =>
  ({ answer: ANSWER, revision, sections: sections.map(sectionWritten), index });
export const reading = (revision: number, section: Section, index?: IndexRow[]): Static<typeof Reading> =>
  ({ revision, section: sectionWritten(section), ...(index !== undefined && { index }) });
export const found = (revision: number, matches: Match[]): Static<typeof Found> => ({ revision, matches });

const byName = ({ author, text }: Message) => ({ by: author.kind === "exo" ? "Exo" : author.name, text });
/** What Exo reads with a comment: the messages of its thread before it, and how each other open thread on the block began. */
export const threadWritten = (before: readonly Message[], others: readonly Message[]) => ({
  messages: before.map(byName),
  others: others.map((first) => ({ thread: first.thread, ...byName({ ...first, text: first.text.split("\n", 1)[0] ?? "" }) })),
});

const REVISION = "`revision` is the one your turn started with or your last read, search or change answered, 0 on an empty surface.";
const ANSWERS = "`answers`: with several acts in your turn, the `act` in the `surface-act` of the one this is for; the first that is not over when left out.";
const REFUSED = "One that is kept, gone or changed by someone since is refused, and then nothing is changed.";
/** What Exo is told of each tool. */
export const SAYS = {
  read:
    "Reads one section as it is saved now: a heading and everything under it. `ref` is the heading's or any block's in it. Without it: what stands before the first heading, and `index`, every section's ref, heading path and level. " +
    "It answers the surface's revision, the section's blocks in reading order, each with its ref, type, value, parent and words, and in `keep` what is kept in the section or around it.",
  search:
    "Finds words anywhere on the surface as it is saved now, in headings and content, folded ones too, upper and lower case alike. Each match has the block's `ref`, the `section` to read for more, its heading path and an excerpt.",
  insert:
    `Puts new blocks on the surface, all or none, each in the last place under \`parent\` (none: the surface itself) or before its child \`before\`. ${REVISION} ${ANSWERS} ` +
    "A block has a new ref (1 to 80 letters, digits, - or _), a type, a value, and in `words` each text it has by slot, \"\" for its main words; an empty text is \"\". " +
    'Types: text, value {as: "plain" | "caption" | "bullet"}, {as: "heading", level: 1 to 5} or {as: "callout", tone?, titled?: true with a "title" slot}. ' +
    'group, value {as: "stack" | "card" | "tab", or "toggle" with open}, and {as: "columns" | "tabs" | "divider"} without words. ' +
    'input, its label the main words, value {holds: "words"} with what is typed in the slot "value", {holds: "number", value, unit}, {holds: "time", value}, {holds: "check", value} or {holds: "choice", many, picked} holding option blocks, value {sends}. ' +
    'button, its label the main words, value {action, sends: the refs of the inputs whose values it offers, look: "default" | "primary" | "borderless"}. ' +
    'items, value {show, fields} with the slots "names" and "field:<id>", holding item blocks, value {fields}. diagram, value {}, its Mermaid source in the slot "source".',
  change: `Replaces exact words in blocks that are there, all or none: \`old\` must occur once in the text \`slot\` ("" when left out) of \`ref\`. For a text without words \`old\` is "", and \`new\` its first words. ${REVISION} ${ANSWERS}`,
  remove: `Removes blocks with all they hold, all or none; a person can put them back, with their comments. A line that asked you for something goes this way once you have done it. ${REFUSED} ${REVISION} ${ANSWERS}`,
  move: `Moves blocks, each with all it holds and a heading with its section, all or none: to the last place under \`parent\` (none: the surface itself) or before its child \`before\`. Ref, words and comments stay, so never remove and insert instead. ${REFUSED} ${REVISION} ${ANSWERS}`,
  value: `Sets one \`field\` of a block's value an edit, all or none; without \`value\` it takes the field away. An input's time, number or tick is the field "value", a choice's "picked"; an item's cell is "cell:<field>". Words are changed with change, also those typed in an input. \`words\`: the first ones of texts this adds. A block whose words are kept may still get a new time, number, tick, pick or state. ${REFUSED} ${REVISION} ${ANSWERS}`,
  reply: "Puts your answer in a comment thread, where the person asked. `thread` is the one named in the comment's `surface-act`: with several comments, reply in each one's own.",
} as const;

/**
 * How Exo is told to work here, beside its tools. At most 400 letters: Pi Roam leaves longer instructions out of what `api()`
 * shows and only names the call that gives them.
 */
export const GUIDE =
  `${ANSWER} Make the smallest change that helps. When a finished change needs nothing, change nothing. Show, do not tell: a table, a timeline. ` +
  "Keep the person's words unless asked. read({ref}): a section, read({}): the index, search({words}). Refused? Read.";
