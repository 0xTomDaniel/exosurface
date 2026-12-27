// Surfaces drawn by a seed, for the random tests of the live document: every kind, value and name a surface can hold, in any
// place it can stand, the odd ones often. The same seed gives the same surface.
import type { BlockBody, FieldId, FieldValue, Ref } from "../editor/blocks.ts";
import { type Insert, insert } from "./every-kind.ts";

/** Numbers below what it is asked for, the same ones for the same seed. */
export function randomOf(seed: number): (below: number) => number {
  let state = seed;
  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    return Math.floor((state / 2 ** 32) * below);
  };
}

const WORDS = ["", "", " ", "  ", "Pack bags", "Flights", "\n", "two\nlines", "# no heading", "${/a/text}", "{\"@path\": \"/a/text\"}", "👩‍👩‍👧 é", "$1,200", "null", "0", "x".repeat(201)];
/** Names a ref or a field may have that something could take for a name of its own. */
const NAMES = ["a_b", "a-b", "a_-b", "a__b", "a_db", "7", "10", "2", "block_a", "text", "value", "toString", "valueOf", "hasOwnProperty", "n".repeat(80)];
const NUMBERS = [0, 1, -3, 0.1, 1e21, 5e-7, 1200, 100];
const TONES = ["neutral", "accent", "good", "caution", "risk"] as const;
const STATES = ["done", "now", "next", "later", "blocked"] as const;
const HOLDS = ["words", "time", "state", "number", "goal"] as const;

/** The inserts that make one surface of about `size` blocks. */
export function anySurface(random: (below: number) => number, size: number): Insert[] {
  const made: Insert[] = [];
  const inputs: Ref[] = [];
  const names = [...NAMES];
  const one = <T>(of: readonly T[]): T => of[random(of.length)] as T;
  const maybe = <T extends object>(what: T): Partial<T> => (random(2) === 0 ? what : {});
  const newRef = (): Ref => (names.length > 0 && random(3) === 0 ? (names.splice(random(names.length), 1)[0] ?? "") : `r${String(made.length)}`);
  const put = (body: BlockBody, slots: readonly string[], parent: Ref | null, ref = newRef()): Ref => {
    made.push(insert(ref, body, Object.fromEntries((body.text ? ["", ...slots] : slots).map((slot) => [slot, one(WORDS)])), parent));
    return ref;
  };
  const numberValue = (): FieldValue => ({ number: one(NUMBERS), unit: one(["", "$", "%", "kg", " "]), ...maybe({ as: one(["$1,200", "1.50", " "]) }) });
  const valueIn = (holds: (typeof HOLDS)[number]): FieldValue => {
    if (holds === "time") return { time: one(["14:00", "noon", " "]) };
    if (holds === "state") return { state: one(STATES) };
    return random(4) === 0 ? { words: one(["about 40", " "]) } : numberValue();
  };

  function items(parent: Ref | null): void {
    const ids = ["who", "f-1", "f_2", "3", "1", "toString", "words"];
    const fields = Array.from({ length: random(5) }, () => ({ id: ids.splice(random(ids.length), 1)[0] ?? "", holds: one(HOLDS) }));
    const show = one(["timeline", "table", "bars", "line", "fills"] as const);
    const value = { show, fields, ...maybe({ max: one(NUMBERS) }), ...maybe({ highlight: one(["names", ...fields.map(({ id }) => id)]) }) };
    const ref = put({ type: "items", text: true, value }, ["names", ...fields.map(({ id }) => `field:${id}`)], parent);
    for (let rows = random(4); rows > 0; rows--) {
      const cells = Object.fromEntries(fields.flatMap(({ id, holds }): [FieldId, FieldValue][] => (holds === "words" || random(4) === 0 ? [] : [[id, valueIn(holds)]])));
      const slots = fields.flatMap(({ id, holds }) => (holds === "words" ? [`cell:${id}`] : []));
      put({ type: "item", text: true, value: { fields: cells, ...maybe({ tone: one(TONES) }) } }, slots, ref);
    }
  }
  function input(parent: Ref | null, depth: number, isExample: boolean): void {
    const ref = newRef();
    if (!isExample) inputs.push(ref);
    const is = (value: Extract<BlockBody, { type: "input" }>["value"], slots: readonly string[] = []) => put({ type: "input", text: true, value }, slots, parent, ref);
    const what = random(6);
    if (what === 0) is({ holds: "check", value: random(2) === 0 });
    else if (what === 1) is({ holds: "words", ...maybe({ long: true as const }) }, ["value"]);
    else if (what === 2) is({ holds: "time", value: one(["", "14:00"]) });
    else if (what === 3) is({ holds: "number", value: null, unit: one(["", "kg"]), ...maybe({ slider: { min: one([0, 5]), max: 10 } }) });
    else if (what === 4) is({ holds: "number", value: one(NUMBERS), unit: one(["", "kg"]), ...maybe({ as: "1.50" }), ...maybe({ slider: { min: -5, max: 10 } }) });
    else {
      // An option is there before it is picked, which this makes sure of by its name alone: all of it is one operation.
      const options = Array.from({ length: random(4) }, newRef);
      const own = [...new Set(options)].map((option, n) => (option === `r${String(made.length)}` ? `${option}o${String(n)}` : option));
      const many = random(2) === 0;
      is({ holds: "choice", many, picked: many ? own.filter(() => random(2) === 0).reverse() : own.slice(0, random(2)), ...maybe({ chips: true as const }) });
      for (const option of own) {
        put({ type: "option", text: true, value: { sends: one(["", "fish", " "]) } }, [], ref, option);
        fill(option, depth + 1, isExample);
      }
    }
  }
  function group(parent: Ref | null, depth: number, isExample: boolean): void {
    const as = one(["columns", "tabs", "divider", "stack", "card", "toggle"] as const);
    if (as === "divider") put({ type: "group", text: false, value: { as } }, [], parent);
    else if (as === "columns" || as === "tabs") {
      const ref = put({ type: "group", text: false, value: { as } }, [], parent);
      const part: BlockBody = as === "columns" ? { type: "group", text: true, value: { as: "stack" } } : { type: "group", text: true, value: { as: "tab" } };
      // Columns of one or none close at the end of an operation.
      for (let parts = (as === "columns" ? 2 : 0) + random(3); parts > 0; parts--) fill(put(part, [], ref), depth + 1, isExample);
    } else {
      const example = maybe({ example: true as const });
      const isSummarized = random(2) === 0;
      const ref =
        as === "toggle"
          ? put({ type: "group", text: true, value: { as, open: random(2) === 0, ...(isSummarized && { summarized: true }), ...example } }, isSummarized ? ["summary"] : [], parent)
          : put({ type: "group", text: true, value: { as, ...example } }, [], parent);
      fill(ref, depth + 1, isExample || "example" in example);
    }
  }
  function block(parent: Ref | null, depth: number, isExample: boolean): void {
    const what = random(12);
    if (what < 2) put({ type: "text", text: true, value: { as: one(["plain", "caption"] as const) } }, [], parent);
    else if (what === 2) put({ type: "text", text: true, value: { as: "heading", level: one([1, 2, 3, 4, 5] as const) } }, [], parent);
    else if (what === 3) {
      const isTitled = random(2) === 0;
      put({ type: "text", text: true, value: { as: "callout", ...maybe({ tone: one(["note", "decision", "caution", "good"] as const) }), ...(isTitled && { titled: true }) } }, isTitled ? ["title"] : [], parent);
    } else if (what < 6) {
      const ref = put({ type: "text", text: true, value: { as: "bullet" } }, [], parent);
      if (random(3) === 0) fill(ref, depth + 1, isExample);
    } else if (what === 6) items(parent);
    else if (what < 9) input(parent, depth, isExample);
    else if (what === 9) put({ type: "diagram", text: true, value: {} }, ["source"], parent);
    else if (what === 10) put({ type: "button", text: true, value: { action: one(["book", "go-on"]), sends: inputs.filter(() => random(2) === 0).reverse(), look: one(["default", "primary", "borderless"] as const) } }, [], parent);
    else group(parent, depth, isExample);
  }
  function fill(parent: Ref, depth: number, isExample: boolean): void {
    if (depth < 12) for (let blocks = random(4); blocks > 0; blocks--) block(parent, depth, isExample);
  }
  while (made.length < size) block(null, 0, false);
  return made;
}
