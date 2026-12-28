// One of every kind a surface can hold, with its words, as one operation: for this package's tests and demo/insert.
import type { BlockBody, FieldId, FieldValue, ItemsBlock, Ref } from "../editor/blocks.ts";

/** A new block as a caller asks for it, in the last place under `parent`. */
export const insert = (ref: Ref, body: BlockBody, words: Record<string, string>, parent: Ref | null = null, before: Ref | null = null) =>
  ({ do: "insert", block: { ref, ...body }, words, parent, before }) as const;
export type Insert = ReturnType<typeof insert>;

export const plain: BlockBody = { type: "text", text: true, value: { as: "plain" } };
export const callout: BlockBody = { type: "text", text: true, value: { as: "callout", tone: "caution", titled: true } };
const item = (fields: Record<FieldId, FieldValue>): BlockBody => ({ type: "item", text: true, value: { fields } });

/** A drawing with these fields, their names empty, and one of its steps or rows. */
export const drawing = (ref: Ref, show: ItemsBlock["value"]["show"], fields: ItemsBlock["value"]["fields"], words: string, parent: Ref | null = null) =>
  insert(ref, { type: "items", text: true, value: { show, fields } }, { "": words, names: "", ...Object.fromEntries(fields.map(({ id }) => [`field:${id}`, ""])) }, parent);
export const rowOf = (parent: Ref, ref: Ref, words: string, fields: Record<FieldId, FieldValue>, cells: Record<string, string> = {}) =>
  insert(ref, item(fields), { "": words, ...cells }, parent);

/** A table under `ref` with three rows; `last` is what the last row's cells hold. */
export const table = (ref: Ref, last: Record<FieldId, FieldValue> = { cost: { words: "about 40" } }): Insert[] => [
  insert(ref, { type: "items", text: true, value: { show: "table", fields: [{ id: "who", holds: "words" }, { id: "cost", holds: "number" }] } },
    { "": "Costs", names: "What", "field:who": "Who pays", "field:cost": "Cost" }),
  insert(`${ref}-1`, item({ cost: { number: 1200, unit: "$", as: "$1,200" } }), { "": "Flights", "cell:who": "Ann" }, ref),
  insert(`${ref}-2`, item({ cost: { number: 80, unit: "$" } }), { "": "Taxi", "cell:who": "" }, ref),
  insert(`${ref}-3`, item(last), { "": "Food", "cell:who": "Bob" }, ref),
];

const COLUMNS = ["Who books it", "Where it starts", "Reservation", "Conditions"];
/** A table wider than a phone, with three rows. */
export const wideTable = (ref: Ref): Insert[] => [
  insert(ref, { type: "items", text: true, value: { show: "table", fields: COLUMNS.map((_, n) => ({ id: `c${String(n)}`, holds: "words" })) } }, { "": "Bookings", names: "What", ...Object.fromEntries(COLUMNS.map((name, n) => [`field:c${String(n)}`, name])) }),
  ...["Accommodation", "Transportation", "Entertainment"].map((name, at) => rowOf(ref, `${ref}-${String(at + 1)}`, name, {}, Object.fromEntries(COLUMNS.map((_, n) => [`cell:c${String(n)}`, "Unconfirmed"])))),
];

/** One of every kind, in reading order. `by` starts every ref, so that two callers can each make their own. */
export const everyKind = (by: string): Insert[] => [
  insert(`${by}-heading`, { type: "text", text: true, value: { as: "heading", level: 1 } }, { "": "Our trip" }),
  insert(`${by}-callout`, callout, { "": "Bring cash", title: "Mind" }),
  insert(`${by}-columns`, { type: "group", text: false, value: { as: "columns" } }, {}),
  insert(`${by}-left`, { type: "group", text: true, value: { as: "stack" } }, { "": "Before" }, `${by}-columns`),
  insert(`${by}-line`, plain, { "": "Pack bags" }, `${by}-left`),
  insert(`${by}-right`, { type: "group", text: true, value: { as: "stack" } }, { "": "" }, `${by}-columns`),
  insert(`${by}-bullet`, { type: "text", text: true, value: { as: "bullet" } }, { "": "Lock the door" }, `${by}-right`),
  insert(`${by}-tabs`, { type: "group", text: false, value: { as: "tabs" } }, {}),
  insert(`${by}-tab`, { type: "group", text: true, value: { as: "tab" } }, { "": "Day 1" }, `${by}-tabs`),
  insert(`${by}-toggle`, { type: "group", text: true, value: { as: "toggle", open: false, summarized: true } }, { "": "More", summary: "in short" }, `${by}-tab`),
  insert(`${by}-divider`, { type: "group", text: false, value: { as: "divider" } }, {}),
  ...table(`${by}-table`),
  insert(`${by}-note`, { type: "input", text: true, value: { holds: "words", long: true } }, { "": "Note", value: "window seat" }),
  insert(`${by}-seats`, { type: "input", text: true, value: { holds: "number", value: 2, unit: "" } }, { "": "Seats" }),
  insert(`${by}-meal`, { type: "input", text: true, value: { holds: "choice", many: false, picked: [`${by}-fish`] } }, { "": "Meal" }),
  insert(`${by}-fish`, { type: "option", text: true, value: { sends: "fish" } }, { "": "Fish" }, `${by}-meal`),
  insert(`${by}-rice`, { type: "option", text: true, value: { sends: "rice" } }, { "": "Rice" }, `${by}-meal`),
  insert(`${by}-book`, { type: "button", text: true, value: { action: "book", sends: [`${by}-seats`, `${by}-meal`], look: "primary" } }, { "": "Book it" }),
  insert(`${by}-diagram`, { type: "diagram", text: true, value: {} }, { "": "The way", source: "graph LR; home-->airport" }),
];
