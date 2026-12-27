// The form in which Exo reads and writes blocks. This file alone knows it, so a later snapshot format replaces this file and
// leaves how a change is saved and how an act is kept. It judges nothing: the live document says what fits, in its own words.
import { arr, int, type JsonValue, map, nullable, obj, opt, type Schema, type Static, str, unknown } from "@earendil-works/pi-roam/v1";
import type { Surface } from "../roam-page-code/built/live-document.js";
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
/** The surface as Exo reads it, in reading order. */
export const Reading = obj({ revision, blocks: arr(Written) });
export const Insert = obj({ revision, blocks: arr(Written, { min: 1 }) });
export const Change = obj({
  revision,
  edits: arr(obj({ ref: str(), slot: opt(str()), old: str({ min: 1 }), new: str() }), { min: 1 }),
});
export const Revised = obj({ revision });

export const insertEdits = ({ blocks }: Static<typeof Insert>): SurfaceEdit[] =>
  // Cast as surfaces.ts does it: whether a value fits its type is the document's to say.
  blocks.map(({ ref, type, value, words, parent = null, before = null }) =>
    ({ do: "insert", block: { ref, type, text: "" in words, value }, words, parent, before }) as SurfaceEdit);
export const changeEdits = ({ edits }: Static<typeof Change>): SurfaceEdit[] => edits.map((edit) => ({ do: "text", ...edit }));

export const reading = ({ revision, order, blocks }: Surface, words: (ref: string, slot: string) => string): Static<typeof Reading> => ({
  revision,
  blocks: order.flatMap((ref) => {
    const block = blocks.get(ref);
    if (block === undefined) return [];
    const { type, value, slots, parent } = block;
    return [{ ref, type, value, parent, words: Object.fromEntries(slots.map((slot) => [slot, words(ref, slot)])) }];
  }),
});

const REVISION = "`revision` is the one your last read or change answered, 0 on an empty surface.";
/** What Exo is told of each tool. */
export const SAYS = {
  read: "Reads the surface as it is saved now: its revision and every block in reading order, each with its ref, type, value, parent and words.",
  insert:
    `Puts new blocks on the surface, all or none, each in the last place under \`parent\` (none: the surface itself) or before its child \`before\`. ${REVISION} ` +
    "A block has a new ref (1 to 80 letters, digits, - or _), a type, a value, and in `words` each text it has by slot, \"\" for its main words; an empty text is \"\". " +
    'Types: text, value {as: "plain" | "caption" | "bullet"}, {as: "heading", level: 1 to 5} or {as: "callout", tone?, titled?: true with a "title" slot}. ' +
    'group, value {as: "stack" | "card" | "tab", or "toggle" with open}, and {as: "columns" | "tabs" | "divider"} without words. ' +
    'input, its label the main words, value {holds: "words"} with what is typed in the slot "value", {holds: "number", value, unit}, {holds: "time", value}, {holds: "check", value} or {holds: "choice", many, picked} holding option blocks, value {sends}. ' +
    'button, its label the main words, value {action, sends: the refs of the inputs whose values it offers, look: "default" | "primary" | "borderless"}. ' +
    'items, value {show, fields} with the slots "names" and "field:<id>", holding item blocks, value {fields}. diagram, value {}, its Mermaid source in the slot "source".',
  change: `Replaces exact words in blocks that are there, all or none: \`old\` must occur once in the text \`slot\` ("" when left out) of \`ref\`. ${REVISION}`,
} as const;
