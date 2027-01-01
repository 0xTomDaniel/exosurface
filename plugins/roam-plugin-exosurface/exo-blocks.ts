// Which blocks Exo may write, as the shape of `insert` itself: one member a kind, with every value a setting takes, so that `api()`
// tells Exo all there is. Beside a field stands only what its type cannot say; which form fits what is told in presenting.ts.
// The kinds are editor/blocks.ts: one that is there and not here, or here and not there, does not compile. Whether a block fits where
// it stands, and what it names, stays the live document's to say.
import { arr, bool, described, lit, map, nullable, num, obj, opt, type Schema, type Static, str, union } from "@earendil-works/pi-roam/v1";
import type { BlockBody } from "./editor/blocks.ts";

/** Pi Roam's own `oneOf` accepts the same, but says of a wrong value only the first right one; of this it says all. Cast: a schema is JSON Schema. */
const oneOf = <const V extends string | number>(...values: readonly V[]) => ({ enum: values }) as unknown as Schema<V>;
const yes = opt(lit(true));
const example = opt(described(lit(true), "nothing in it is real"));

/** One kind of block, with the texts it has by slot. */
const kind = <const Type extends BlockBody["type"], Value>(type: Type, value: Schema<Value>, slots: string) =>
  obj({ ref: str(), type: lit(type), value, words: described(map(str()), slots), parent: opt(nullable(str())), before: opt(nullable(str())) });

const Text = kind("text", union([
  obj({ as: described(oneOf("plain", "caption", "bullet"), "a bullet may hold blocks") }),
  obj({ as: lit("heading"), level: oneOf(1, 2, 3, 4, 5) }),
  obj({ as: lit("callout"), tone: opt(oneOf("note", "decision", "caution", "good")), titled: yes }),
]), '"": its words; "title" with titled');
const Group = kind("group", union([
  obj({ as: described(oneOf("columns", "tabs", "divider", "tab"), "columns hold stacks alone, tabs hold tabs alone, a divider holds nothing") }),
  obj({ as: oneOf("stack", "card"), example }),
  obj({ as: lit("toggle"), open: bool(), summarized: yes, example }),
]), '"": its title, not of columns, tabs and divider, which have no slot; "summary" with summarized');
const Items = kind("items", obj({
  show: described(oneOf("timeline", "table", "bars", "line", "fills"), "a timeline draws the first field of time, of state and of words; a table every field, a column each; bars and a line the first number; fills a number and its goal"),
  fields: arr(obj({ id: str(), holds: oneOf("words", "time", "state", "number", "goal") })),
  max: opt(described(num(), "what a full bar stands for")),
  highlight: opt(described(str(), 'the column to point out: a field\'s id, or "names"')),
}), '"": its caption, which says what the drawing shows; "names": the heading over its items\' names; "field:<id>": each field\'s name');
const STATES = ["done", "now", "next", "later", "blocked"] as const;
// `api()` shows a map as `object` and nothing of what is in it, so its description says that.
const Item = kind("item", obj({
  fields: described(map(union([obj({ time: str() }), obj({ state: oneOf(...STATES) }), obj({ number: num(), unit: str(), as: opt(str()) }), obj({ words: str() })])),
    `by field id, left out where there is nothing: { time: string }, { state: ${STATES.map((state) => `"${state}"`).join(" | ")} }, for a number or a goal { number: number; unit: string; as?: string } as in an input, or { words: string } where it is no plain number; a field of words has a slot instead`),
  tone: opt(oneOf("neutral", "accent", "good", "caution", "risk")),
}), '"": its name; "cell:<id>" for each field that holds words. It stands in items alone');
const Input = kind("input", union([
  obj({ holds: lit("check"), value: described(bool(), "ticked or not") }),
  obj({ holds: lit("words"), long: yes }),
  obj({ holds: lit("time"), value: described(str(), 'HH:MM, or ""') }),
  obj({ holds: lit("number"), value: nullable(num()), unit: described(str(), '"" for none'), as: opt(described(str(), "its own spelling, where that differs")), slider: opt(obj({ min: num(), max: num() })) }),
  obj({ holds: lit("choice"), many: bool(), picked: described(arr(str()), "refs of its options"), chips: yes }),
]), '"": its label; "value", what is typed, where it holds words. A choice holds options alone');
const Option = kind("option", obj({ sends: described(str(), "what you get when it is picked") }), '"": its label. It stands in a choice alone');
const Button = kind("button", obj({
  action: described(str(), "what you get when it is pressed"),
  sends: described(arr(str()), "refs of the inputs whose values come with it"),
  look: oneOf("default", "primary", "borderless"),
}), '"": its label');
const Diagram = kind("diagram", obj({}), '"": its caption, which says what the drawing shows; "source": Mermaid');

/** A new block: its kind, the words of each text it has, and its place. */
export const NewBlock = union([Text, Group, Items, Item, Input, Option, Button, Diagram]);
export type NewBlock = Static<typeof NewBlock>;

const isObject = (one: unknown): one is object => typeof one === "object" && one !== null && !Array.isArray(one);
/**
 * What `insert` is called with, where each diagram that leaves out its `value` gets the only one there is. Exo leaves it out now and
 * then, and its whole call was refused for it (#731). All else stays as it came, for the shape to take or refuse.
 */
export const withDiagramValues = (asked: unknown): unknown =>
  isObject(asked) && "blocks" in asked && Array.isArray(asked.blocks)
    ? { ...asked, blocks: asked.blocks.map((block: unknown) => (isObject(block) && "type" in block && block.type === "diagram" && !("value" in block) ? { ...block, value: {} } : block)) }
    : asked;

/** What may be left out is so by name: as an optional field alone, TypeScript lets a union that differs in it pass. */
type Whole<T> = T extends object ? { -readonly [K in keyof T]-?: Whole<Exclude<T[K], undefined>> | (undefined extends T[K] ? "left out" : never) } : T;
type Values<B extends { type: string; value: unknown }> = Whole<{ [T in B["type"]]: Extract<B, { type: T }>["value"] }>;
type Same<One, Other> = [One, Other] extends [Other, One] ? true : never;
/** Does not compile while the shape and editor/blocks.ts differ. */
true satisfies Same<Values<NewBlock>, Values<BlockBody>>;
