// The surfaces Exo writes back, for write-back.test.ts and demo/insert.
import type { BlockBody } from "../editor/blocks.ts";
import { everyKind, insert, type Insert, plain } from "./every-kind.ts";

export const line = (ref: string, words: string): Insert => insert(ref, plain, { "": words });
export const heading: BlockBody = { type: "text", text: true, value: { as: "heading", level: 1 } };
const bullet: BlockBody = { type: "text", text: true, value: { as: "bullet" } };
const items = (ref: string, show: "timeline" | "table") =>
  insert(ref, { type: "items", text: true, value: { show, fields: [{ id: "when", holds: "time" }] } }, { "": "Days", names: "What", "field:when": "When" });
const step = (ref: string, words: string, time: string, parent: string, before: string | null = null) =>
  insert(ref, { type: "item", text: true, value: { fields: { when: { time } } } }, { "": words }, parent, before);

/** One of every kind, columns among them, and a second section with a timeline. `KEPT` is kept, a group of it whole; `SAID` have a comment each. */
export const EVERY: readonly Insert[] = [
  line("hello", "Hello"), ...everyKind("a"), insert("inside", plain, { "": "Folded" }, "a-toggle"),
  insert("days", heading, { "": "Itinerary" }), items("steps", "timeline"), step("belem", "Belem", "14 May", "steps"),
];
export const KEPT = [{ do: "keep", ref: "a-toggle", keep: "words" }, { do: "keep", ref: "a-seats", keep: "value" }] as const;
export const SAID = ["inside", "belem", "a-table-2"] as const;

/** Two equal bullets, two equal steps and two equal rows, and one other after each pair: the refs start with `by` and end with 1, 2 and 3. */
export const PAIRS = [{ by: "bullet-", under: null }, { by: "timeline-", under: "timeline" }, { by: "table-", under: "table" }] as const;
export const EQUAL: readonly Insert[] = [
  insert("bullet-1", bullet, { "": "Pack" }), insert("bullet-2", bullet, { "": "Pack" }), insert("bullet-3", bullet, { "": "Go" }),
  ...(["timeline", "table"] as const).flatMap((ref) => [items(ref, ref), step(`${ref}-1`, "Tram", "9:00", ref), step(`${ref}-2`, "Tram", "9:00", ref), step(`${ref}-3`, "Walk", "10:00", ref)]),
];
/** What a person does to a pair, act by act: one more just like them before the first, the second to the front, away, and back. */
export const actsOn = ({ by, under }: (typeof PAIRS)[number]) => [
  under === null ? insert(`${by}0`, bullet, { "": "Pack" }, null, `${by}1`) : step(`${by}0`, "Tram", "9:00", under, `${by}1`),
  { do: "move", ref: `${by}2`, parent: under, before: `${by}0` }, { do: "remove", ref: `${by}2` }, { do: "putBack", ref: `${by}2` },
] as const;
/** Each pair with what stands among it, in reading order, by the last sign of their refs. */
export const orders = (blocks: readonly { readonly ref: string }[]) =>
  PAIRS.map(({ by }) => blocks.flatMap(({ ref }) => (ref.startsWith(by) ? [ref.slice(by.length)] : [])).join(""));
