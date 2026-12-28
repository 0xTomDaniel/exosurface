// The surface as one A2UI 1.0 page in Exo's catalog, and back. Pure: it knows no host and draws nothing.
//
// Words stand in the page's data, at /<ref>/text (a typed value at /<ref>/value, a diagram's source at /<ref>/source), so a
// change of words sends one value and no component. Exo's own components (Table, Timeline, Chart, Metric) hold their words
// themselves: a word of a row sends that one component. What A2UI has no field for is an extension, never on one of Exo's
// components: Exo's checks refuse it there.
import type { BlockBody, FieldValue, Ref } from "./blocks.ts";

/** A line of a sketch: a text that also says how it is drawn there. The eight kinds have no field for it. */
interface SketchLine {
  readonly type: "text";
  readonly text: true;
  readonly value: { readonly as: "sketched"; readonly line: string; readonly width: number };
}
type Body = BlockBody | SketchLine;
/** A block and the one it stands under. Listed in reading order, each after the one it is under. */
export type SurfaceBlock = Body & { readonly ref: Ref; readonly parent: Ref | null };
/** The words of a block's slot as they are now; "" for a slot nothing is written in. */
export type Words = (ref: Ref, slot: string) => string;

interface Component {
  readonly id: string;
  readonly component: string;
  readonly [prop: string]: unknown;
}
type Data = Readonly<Record<string, unknown>>;
/** `data`: by ref, then by name. */
export interface SurfacePage {
  readonly components: readonly Component[];
  readonly data: Readonly<Record<Ref, Data>>;
}

type Of<T extends Body["type"]> = Extract<SurfaceBlock, { readonly type: T }>;
type Items = Of<"items">;
type Item = Of<"item">;

/** A part of a block that is a component of its own. `block` is the block itself. */
type Part = "block" | "title" | "body" | "list" | "items" | "pick" | "label" | "source";
/** A2UI wants an identifier, which a ref with a "-" or a digit first is not. No two refs share one. */
export const idOf = (ref: Ref, part: Part = "block"): string => `${part}_${ref.replaceAll("_", "__").replaceAll("-", "_d")}`;
/** The block a component is; undefined for a part of one. */
export const refOf = (id: string): Ref | undefined =>
  id.startsWith("block_") ? id.slice(6).replace(/_([_d])/g, (_, kind) => (kind === "d" ? "-" : "_")) : undefined;

/** The name in the page's data of a slot that stands there; the other slots' words stand in a component. */
const nameOf = (slot: string): string => (slot === "" ? "text" : slot);
/** Where a slot's words stand in the page's data; undefined: they are in a component. */
export const pathOf = (page: SurfacePage, ref: Ref, slot: string): string | undefined =>
  page.data[ref]?.[nameOf(slot)] === undefined ? undefined : `/${ref}/${nameOf(slot)}`;

const extension = (of: Data): Data => ({ "@metadata": { extensions: of } });
/** Exo's catalog wants a name in some places. A space stands for one not written yet, so one of spaces alone gets one more. */
const named = (words: string): string => (/^ *$/.test(words) ? `${words} ` : words);
const unnamed = (words: unknown): string => text(words).replace(/^( *) $/, "$1");

/** A field's value as a table shows it. */
export function shown(value: FieldValue | undefined): string {
  if (value === undefined) return "";
  if ("words" in value) return value.words;
  if ("time" in value) return value.time;
  if ("state" in value) return value.state;
  const { number, unit, as } = value;
  return as ?? (unit === "$" ? `$${String(number)}` : unit === "%" || unit === "" ? `${String(number)}${unit}` : `${String(number)} ${unit}`);
}
/** What Exo can suggest beside a person's own: a time, an amount with its unit, the words in the place of one, or a line's priority, null for none. */
export type Suggestible = Exclude<FieldValue, { readonly state: unknown }> | { readonly priority: "high" | "medium" | "low" | null };
export const suggestibleSaid = (value: Suggestible): string => ("priority" in value ? `${value.priority ?? "no"} priority` : shown(value));
const numberOf = (value: FieldValue | undefined) => (value !== undefined && "number" in value ? value : undefined);

export function pageOf(blocks: readonly SurfaceBlock[], words: Words): SurfacePage {
  const components: Component[] = [];
  // Without the names every object has: a ref may be one of them.
  const data = Object.create(null) as Record<Ref, Record<string, unknown>>;
  const under = Map.groupBy(blocks, ({ parent }) => parent);
  const kids = (ref: Ref | null): readonly SurfaceBlock[] => under.get(ref) ?? [];
  const add = (component: Component): string => {
    components.push(component);
    return component.id;
  };
  const bound = (ref: Ref, name: string, value: unknown) => {
    (data[ref] ??= {})[name] = value;
    return { "@path": `/${ref}/${name}` };
  };
  const said = (ref: Ref, slot = "") => bound(ref, nameOf(slot), words(ref, slot));
  const title = (ref: Ref) => add({ id: idOf(ref, "title"), component: "Text", text: said(ref) });

  function one(block: SurfaceBlock): string {
    const { ref } = block;
    const id = idOf(ref);
    switch (block.type) {
      case "text": {
        const { value } = block;
        switch (value.as) {
          case "callout":
            return add({ id, component: "Callout", text: said(ref), ...(value.tone && { tone: value.tone }), ...(value.titled && { title: named(words(ref, "title")) }) });
          case "caption":
            return add({ id, component: "Text", text: said(ref), variant: "caption" });
          case "heading":
            return add({ id, component: "Text", text: said(ref), ...extension({ exosurface_heading: value.level }) });
          case "sketched":
            return add({ id, component: "Text", text: said(ref), ...extension({ exosurface_sketched: { line: value.line, width: value.width } }) });
          default:
            return value.as === "bullet" && kids(ref).length > 0
              ? add({ id, component: "Column", children: [title(ref), ...stack(ref)] })
              : add({ id, component: "Text", text: said(ref) });
        }
      }
      case "group": {
        const { value } = block;
        const example = "example" in value ? extension({ exosurface_example: true }) : {};
        switch (value.as) {
          case "divider":
            return add({ id, component: "Divider" });
          case "columns":
            return add({ id, component: "Row", children: stack(ref) });
          case "tabs":
            // Exo's catalog has no Tabs without a tab.
            if (kids(ref).length === 0) return add({ id, component: "Column", children: [], ...extension({ exosurface_tabs: true }) });
            return add({
              id,
              component: "Tabs",
              tabs: kids(ref).map((tab) => ({ title: said(tab.ref), child: add({ id: idOf(tab.ref), component: "Column", children: stack(tab.ref) }) })),
            });
          case "card":
            return add({ id, component: "Card", child: add({ id: idOf(ref, "body"), component: "Column", children: [title(ref), ...stack(ref)], ...example }) });
          case "toggle":
            return add({
              id,
              component: "Disclosure",
              title: named(words(ref, "")),
              open: value.open,
              ...(value.summarized && { summary: words(ref, "summary") }),
              child: add({ id: idOf(ref, "body"), component: "Column", children: stack(ref), ...example }),
            });
          default:
            return add({ id, component: "Column", children: [title(ref), ...stack(ref)], ...example });
        }
      }
      case "items":
        return items(block);
      case "input": {
        const { value } = block;
        const label = said(ref);
        switch (value.holds) {
          case "check":
            return add({ id, component: "CheckBox", label, value: bound(ref, "value", value.value) });
          case "words":
            return add({ id, component: "TextField", label, value: said(ref, "value"), variant: value.long ? "longText" : "shortText" });
          case "time":
            return add({ id, component: "TextField", label, value: bound(ref, "value", value.value), variant: "shortText", ...extension({ exosurface_time: true }) });
          case "number": {
            const { slider, unit, as } = value;
            // A slider stands somewhere, also while its number is not set.
            const beside = extension({ exosurface_number: { unit, ...(as !== undefined && { as }), ...(slider && value.value === null && { unset: true }) } });
            if (slider) return add({ id, component: "Slider", label, ...slider, value: bound(ref, "value", value.value ?? slider.min), ...beside });
            return add({ id, component: "TextField", label, value: bound(ref, "value", value.value === null ? "" : String(value.value)), variant: "number", ...beside });
          }
          default: {
            const options = kids(ref).filter((kid) => kid.type === "option");
            const pick = add({
              id: idOf(ref, "pick"),
              component: "ChoicePicker",
              label,
              options: options.map((option) => ({ label: said(option.ref), value: option.ref })),
              value: bound(ref, "value", value.picked),
              variant: value.many ? "multipleSelection" : "mutuallyExclusive",
              displayStyle: value.chips ? "chips" : "checkbox",
              ...extension({ exosurface_sends: options.map((option) => option.value.sends) }),
            });
            const held = options.map((option) => add({ id: idOf(option.ref), component: "Column", children: stack(option.ref) }));
            return add({ id, component: "Column", children: [pick, ...held] });
          }
        }
      }
      case "button": {
        const { action, sends, look } = block.value;
        const context = Object.fromEntries(sends.map((input) => [input, { "@path": `/${input}/value` }]));
        const child = add({ id: idOf(ref, "label"), component: "Text", text: said(ref) });
        // Their order: an object has names of digits first.
        return add({ id, component: "Button", child, variant: look, action: { event: { name: action, context } }, ...extension({ exosurface_sends: sends }) });
      }
      case "diagram": {
        const source = add({ id: idOf(ref, "source"), component: "Text", text: said(ref, "source") });
        return add({ id, component: "Column", children: [title(ref), source] });
      }
      default: // An item or an option that stands outside its block.
        return add({ id, component: "Text", text: said(ref) });
    }
  }

  /** The blocks under one, in A2UI's form. Bullets in a row are one list. */
  function stack(ref: Ref | null): string[] {
    const out: string[] = [];
    let run: { readonly id: string; readonly children: string[] } | undefined;
    for (const block of kids(ref)) {
      const id = one(block);
      if (block.type !== "text" || block.value.as !== "bullet") {
        run = undefined;
        out.push(id);
      } else if (run) run.children.push(id);
      else {
        run = { id: idOf(block.ref, "list"), children: [id] };
        components.push({ component: "List", ...run });
        out.push(run.id);
      }
    }
    return out;
  }

  function items(block: Items): string {
    const { ref, value } = block;
    const { show, fields } = value;
    const rows = kids(ref).filter((kid) => kid.type === "item");
    const holds = (what: string) => fields.find((field) => field.holds === what)?.id ?? "";
    const own = <T extends object>(row: Item, more: T) => ({ ...more, ...(row.value.tone && { tone: row.value.tone }) });
    const cell = (row: Item, field: string) => words(row.ref, `cell:${field}`);
    /** The words the component drawn has no place for, by slot. */
    const other = (of: Ref, slots: readonly string[]) => {
      const all = slots.map((slot) => [slot, words(of, slot)]).filter(([, said]) => said !== "");
      return all.length > 0 ? { words: Object.fromEntries(all) as Data } : {};
    };
    const inCells = fields.filter((field) => field.holds === "words").map((field) => field.id);
    const unseen = inCells.filter((field) => show !== "table" && !(show === "timeline" && field === holds("words")));
    const parts: string[] = [];
    if (show === "fills")
      for (const row of rows) {
        const [number, goal] = ["number", "goal"].map((what) => row.value.fields[holds(what)]);
        const most = numberOf(goal)?.number ?? 0;
        const now = numberOf(number)?.number;
        parts.push(
          add(own(row, {
            id: idOf(row.ref),
            component: "Metric",
            label: named(words(row.ref, "")),
            value: named(shown(number)),
            ...(now !== undefined && most > 0 && { progress: Math.max(0, Math.min(1, now / most)) }),
          })),
        );
      }
    else if (rows.length > 0) {
      const id = idOf(ref, "items");
      if (show === "table")
        add({
          id,
          component: "Table",
          columns: [words(ref, "names"), ...fields.map((field) => words(ref, `field:${field.id}`))],
          rows: rows.map((row) => own(row, { cells: [words(row.ref, ""), ...fields.map((field) => (field.holds === "words" ? cell(row, field.id) : shown(row.value.fields[field.id])))] })),
          ...(value.highlight !== undefined && { highlightColumn: fields.findIndex((field) => field.id === value.highlight) + 1 }),
        });
      else if (show === "timeline")
        add({
          id,
          component: "Timeline",
          items: rows.map((row) => {
            const [when, state] = [row.value.fields[holds("time")], row.value.fields[holds("state")]];
            const detail = cell(row, holds("words"));
            return { label: words(row.ref, ""), ...(when && "time" in when && { when: when.time }), ...(detail !== "" && { detail }), ...(state && "state" in state && { state: state.state }) };
          }),
        });
      else {
        const values = rows.map((row) => row.value.fields[holds("number")]);
        const units = new Set(values.map((one) => numberOf(one)?.unit));
        const [unit] = units;
        const most = value.max !== undefined && { max: Math.max(value.max, ...values.map((one) => numberOf(one)?.number ?? 0)) };
        add({
          id,
          component: "Chart",
          kind: show === "line" ? "line" : "bar",
          ...most,
          ...(units.size === 1 && unit && { unit }),
          points: rows.map((row, at) => own(row, { label: words(row.ref, ""), value: numberOf(values[at])?.number ?? 0, ...(units.size > 1 && { note: shown(values[at]) }) })),
        });
      }
      parts.push(id);
    }
    const names = show === "table" && rows.length > 0 ? {} : other(ref, ["names", ...fields.map((field) => `field:${field.id}`)]);
    const held = rows.map((row) => ({ ref: row.ref, value: row.value, ...other(row.ref, unseen.map((field) => `cell:${field}`)) }));
    return add({ id: idOf(ref), component: "Column", children: [title(ref), ...parts], ...extension({ exosurface_items: { value, ...names, held } }) });
  }

  add({ id: "root", component: "Column", children: stack(null) });
  return { components, data };
}

type Message = Readonly<Record<string, unknown>>;
const message = (what: string, surfaceId: string, of: Data): Message => ({ version: "1.0", [what]: { surfaceId, ...of } });

/** The whole page, as a version of the surface holds it. */
export const messagesOf = (page: SurfacePage, surface: string, catalogId: string): readonly Message[] => [
  message("createSurface", surface, { catalogId }),
  message("updateComponents", surface, { components: page.components }),
  message("updateDataModel", surface, { path: "/", value: page.data }),
];

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);
/** Only what differs. A value comes before the component that reads it. */
export function changesOf(was: SurfacePage, now: SurfacePage, surface: string): readonly Message[] {
  const before = new Map(was.components.map((component) => [component.id, component]));
  const components = now.components.filter((component) => !same(component, before.get(component.id)));
  const data = Object.entries(now.data).flatMap(([ref, values]) => {
    const old = was.data[ref];
    if (old === undefined) return [message("updateDataModel", surface, { path: `/${ref}`, value: values })];
    return Object.entries(values)
      .filter(([name, value]) => !same(value, old[name]))
      .map(([name, value]) => message("updateDataModel", surface, { path: `/${ref}/${name}`, value }));
  });
  return components.length === 0 ? data : [...data, message("updateComponents", surface, { components })];
}

const isRecord = (value: unknown): value is Data => typeof value === "object" && value !== null && !Array.isArray(value);
const record = (value: unknown): Data => (isRecord(value) ? value : {});
const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
const text = (value: unknown): string => (typeof value === "string" ? value : "");
/** One of our extensions on a component's metadata. */
export const extended = (metadata: unknown, name: string): unknown => record(record(metadata)["extensions"])[name];

/** The blocks of a page that `pageOf` made, with their words by `<ref> <slot>`. */
export function blocksOf(page: SurfacePage): { readonly blocks: readonly SurfaceBlock[]; readonly words: ReadonlyMap<string, string> } {
  const blocks: SurfaceBlock[] = [];
  const words = new Map<string, string>();
  const by = new Map(page.components.map((component) => [component.id, component]));
  const get = (id: unknown): Component => {
    const component = by.get(text(id));
    if (component === undefined) throw new Error(`the page has no component ${String(id)}`);
    return component;
  };
  const at = (value: unknown): unknown => {
    const [, ref = "", name = ""] = text(record(value)["@path"]).split("/");
    return page.data[ref]?.[name];
  };
  const say = (ref: Ref, slot: string, said: unknown) => {
    words.set(`${ref} ${slot}`, text(said));
  };
  const put = (ref: Ref, parent: Ref | null, body: unknown, said?: unknown) => {
    blocks.push({ ...(body as Body), ref, parent });
    if ((body as Body).text) say(ref, "", said);
  };

  function under(parent: Ref | null, ids: readonly unknown[]): void {
    for (const id of ids) {
      const component = get(id);
      if (component.component === "List") for (const bullet of list(component["children"])) one(parent, get(bullet), true);
      else one(parent, component, false);
    }
  }
  function one(parent: Ref | null, component: Component, bullet: boolean): void {
    const ref = refOf(component.id);
    if (ref === undefined) throw new Error(`${component.id} is not a block`);
    const beside = (name: string) => extended(component["@metadata"], name);
    const label = () => at(component["label"]);
    const plain = (value: Data) => { put(ref, parent, { type: "text", text: true, value }, at(component["text"])); };
    const group = (value: Data, said?: unknown) => { put(ref, parent, { type: "group", text: said !== undefined, value }, said); };
    const input = (value: Data, said = label()) => { put(ref, parent, { type: "input", text: true, value }, said); };
    const children = list(component["children"]);
    const [first, ...rest] = children;
    switch (component.component) {
      case "Text": {
        const level = beside("exosurface_heading");
        const sketched = beside("exosurface_sketched");
        if (level !== undefined) plain({ as: "heading", level });
        else if (sketched !== undefined) plain({ as: "sketched", ...record(sketched) });
        else plain({ as: component["variant"] === "caption" ? "caption" : bullet ? "bullet" : "plain" });
        return;
      }
      case "Callout":
        plain({ as: "callout", ...("tone" in component && { tone: component["tone"] }), ...("title" in component && { titled: true }) });
        if ("title" in component) say(ref, "title", unnamed(component["title"]));
        return;
      case "Divider":
        group({ as: "divider" });
        return;
      case "Row":
        group({ as: "columns" });
        under(ref, children);
        return;
      case "Tabs":
        group({ as: "tabs" });
        for (const tab of list(component["tabs"]).map(record)) {
          const held = get(tab["child"]);
          const own = refOf(held.id) ?? "";
          put(own, ref, { type: "group", text: true, value: { as: "tab" } }, at(tab["title"]));
          under(own, list(held["children"]));
        }
        return;
      case "Card":
      case "Disclosure": {
        const body = get(component["child"]);
        const example = extended(body["@metadata"], "exosurface_example") === true && { example: true };
        const held = list(body["children"]);
        if (component.component === "Card") group({ as: "card", ...example }, at(get(held[0])["text"]));
        else {
          group({ as: "toggle", open: component["open"], ...("summary" in component && { summarized: true }), ...example }, unnamed(component["title"]));
          if ("summary" in component) say(ref, "summary", component["summary"]);
        }
        under(ref, component.component === "Card" ? held.slice(1) : held);
        return;
      }
      case "CheckBox":
        input({ holds: "check", value: at(component["value"]) });
        return;
      case "Slider":
      case "TextField": {
        const value = at(component["value"]);
        const number = beside("exosurface_number");
        const { unset, ...unit } = record(number);
        if (component.component === "Slider") input({ holds: "number", value: unset === true ? null : value, ...unit, slider: { min: component["min"], max: component["max"] } });
        else if (number !== undefined) input({ holds: "number", value: value === "" ? null : Number(value), ...record(number) });
        else if (beside("exosurface_time") === true) input({ holds: "time", value });
        else {
          input({ holds: "words", ...(component["variant"] === "longText" && { long: true }) });
          say(ref, "value", value);
        }
        return;
      }
      case "Button": {
        const { name } = record(record(component["action"])["event"]);
        put(ref, parent, { type: "button", text: true, value: { action: name, sends: beside("exosurface_sends"), look: component["variant"] } }, at(get(component["child"])["text"]));
        return;
      }
      default: {
        if (beside("exosurface_tabs") === true) {
          group({ as: "tabs" });
          return;
        }
        const items = beside("exosurface_items");
        const lead = get(first);
        const said = at(lead["text"]);
        if (bullet) {
          put(ref, parent, { type: "text", text: true, value: { as: "bullet" } }, said);
          under(ref, rest);
        } else if (items !== undefined) {
          put(ref, parent, { type: "items", text: true, value: record(items)["value"] }, said);
          readItems(ref, record(items), rest.map(get));
        } else if (lead.component === "ChoicePicker") {
          const { variant, displayStyle } = lead;
          input({ holds: "choice", many: variant === "multipleSelection", picked: at(lead["value"]), ...(displayStyle === "chips" && { chips: true }) }, at(lead["label"]));
          const sends = list(extended(lead["@metadata"], "exosurface_sends"));
          for (const [n, option] of list(lead["options"]).map(record).entries()) {
            const own = text(option["value"]);
            put(own, ref, { type: "option", text: true, value: { sends: sends[n] } }, at(option["label"]));
            under(own, list(get(idOf(own))["children"]));
          }
        } else if (rest[0] === idOf(ref, "source")) {
          put(ref, parent, { type: "diagram", text: true, value: {} }, said);
          say(ref, "source", at(get(rest[0])["text"]));
        } else {
          group({ as: "stack", ...(beside("exosurface_example") === true && { example: true }) }, said);
          under(ref, rest);
        }
      }
    }
  }
  function readItems(ref: Ref, { value, words: names, held }: Data, drawn: readonly Component[]): void {
    const { show, fields } = value as Items["value"];
    const inCells = fields.filter((field) => field.holds === "words").map((field) => field.id);
    for (const slot of ["names", ...fields.map((field) => `field:${field.id}`)]) say(ref, slot, record(names)[slot]);
    const columns = show === "table" ? list(drawn[0]?.["columns"]) : [];
    for (const [n, name] of columns.entries()) say(ref, n === 0 ? "names" : `field:${fields[n - 1]?.id ?? ""}`, name);
    const rows = show === "fills" ? drawn : list(drawn[0]?.["rows"] ?? drawn[0]?.["items"] ?? drawn[0]?.["points"]).map(record);
    for (const [n, one] of list(held).map(record).entries()) {
      const own = text(one["ref"]);
      const row = record(rows[n]);
      const cells = list(row["cells"]);
      const name = show === "table" ? cells[0] : show === "fills" ? unnamed(row["label"]) : row["label"];
      put(own, ref, { type: "item", text: true, value: one["value"] }, name);
      for (const field of inCells) {
        const cell = show === "table" ? cells[fields.findIndex(({ id }) => id === field) + 1] : show === "timeline" && field === inCells[0] ? row["detail"] : undefined;
        say(own, `cell:${field}`, cell ?? record(one["words"])[`cell:${field}`]);
      }
    }
  }

  under(null, list(get("root")["children"]));
  return { blocks, words };
}
