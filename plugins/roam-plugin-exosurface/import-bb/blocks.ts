// What becomes of each part of a BB page: the blocks a person can edit, in the page's order, with the same words and values.
// Whatever a block has no place for is named, never dropped in silence.
import { createHash } from "node:crypto";
import { atPath, boundPath, isRecord, list, offeredContext, type PageComponent, prop } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { boundHeadingLevel } from "../../bb-plugin-exosurface/src/page-messages.ts";
import type { BlockBody, FieldId, FieldValue, ItemPart, ItemsBlock, Ref } from "../editor/blocks.ts";
import type { BbPage, TornPage } from "./copy.ts";
import { inline, inlineWords, joined, type Line, linesOf, marked, type Said } from "./markdown.ts";

/** One new block, as the document's `operate` takes it. */
interface Insert {
  readonly do: "insert";
  readonly block: { readonly ref: Ref } & BlockBody;
  readonly words: Record<string, string>;
  readonly parent: Ref | null;
  readonly before: null;
}
/** A part that is not on the surface just as it was. `left`: that of it is on the surface in no form. */
export interface Note {
  /** The part's kind and its number on the page, which say nothing of what the page is about. */
  readonly part: string;
  /** In words of ours alone. */
  readonly what: string;
  /** The page's own words for it. */
  readonly words: string;
  readonly left: boolean;
}
export interface Stands { readonly by: ReadonlyMap<Ref, unknown>; readonly inside: ReadonlyMap<unknown, unknown> }
export interface Translated {
  /** Starts the ref of every block of this page and of no other: how a page is known that is here already. */
  readonly mark: string;
  readonly inserts: readonly Insert[];
  /** Which part of the page each block stands for, by the block's ref; and the part whose block a title or a button's face stands in. */
  readonly stands: Stands;
  readonly parts: number;
  readonly notes: readonly Note[];
  /** Headings that would stand deeper than a surface has levels, and so stand at its deepest. */
  readonly deepest: number;
}

/** The props of each part that have a place on a surface, besides its id and kind. */
const CARRIED: Readonly<Record<string, readonly string[]>> = {
  Text: ["text", "variant", "@metadata"],
  Column: ["children"],
  Row: ["children"],
  List: ["children"],
  Card: ["child"],
  Divider: [],
  Tabs: ["tabs"],
  Disclosure: ["title", "summary", "open", "child"],
  Callout: ["tone", "title", "text"],
  Metric: ["label", "value", "detail", "tone", "progress"],
  Timeline: ["items"],
  Table: ["caption", "columns", "rows", "highlightColumn"],
  Chart: ["kind", "caption", "unit", "max", "points"],
  Flow: ["caption", "direction", "nodes", "edges"],
  TextField: ["label", "value", "variant"],
  CheckBox: ["label", "value"],
  Slider: ["label", "min", "max", "value"],
  ChoicePicker: ["label", "options", "value", "variant", "displayStyle"],
  Button: ["child", "variant", "action"],
};

const HELD = "what a point of a list holds stands below it";

export const markOf = (from: string): string => `bb${createHash("sha256").update(from).digest("hex").slice(0, 12)}-`;

/** A value of the page's data as BB writes it in a text. */
export const asText = (value: unknown): string =>
  typeof value === "string" ? value : typeof value === "number" || typeof value === "boolean" ? String(value) : Array.isArray(value) ? value.map(asText).join() : "";
const text = (of: unknown, key: string): string => asText(prop(of, key));

const NUMBER = /^([$€£¥]?)(-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*([^\d\s][^\d]*)?$/;
/** An amount as written, as the number a surface counts with; its words where it is none. */
function amountOf(said: string): FieldValue {
  const [, before = "", digits = "", after = ""] = NUMBER.exec(said.trim()) ?? [];
  if (digits === "" || (before !== "" && after !== "")) return { words: said };
  return { number: Number(digits.replaceAll(",", "")), unit: before || after.trim(), as: said };
}

/** Letters Mermaid would read as its own. */
const inMermaid = (words: string): string =>
  words
    .replace(/["#<>&`]/g, (letter) => `#${String(letter.charCodeAt(0))};`)
    .replace(/^(\s*\d+)([.)])/, (_, number: string, mark: string) => `${number}#${String(mark.charCodeAt(0))};`)
    .replace(/^(\s*)([-*+])(?=\s)/, (_, space: string, mark: string) => `${space}#${String(mark.charCodeAt(0))};`)
    .replaceAll("\n", "<br/>");

/** The colours of a step's edge, as BB's theme has them. Written out: the page's drawing reads no variable in a diagram's source. */
const EDGES = { neutral: "#646b78", accent: "#3e5fd8", good: "#1c8c80", caution: "#b9770e", risk: "#c2414f" } as const;

function flowSource(node: PageComponent): string {
  const nodes = list(node.nodes);
  const edges = list(node.edges);
  const names = new Map(nodes.map((step, at) => [prop(step, "id"), `s${String(at + 1)}`]));
  const steps = nodes.map((step) => {
    const lines = [text(step, "label"), text(step, "detail")].filter((line) => line !== "").map((line) => inMermaid(inlineWords(line)));
    const { tone } = toned(step);
    return `${names.get(prop(step, "id")) ?? ""}["${lines.join("<br/>")}"]${tone === undefined ? "" : `:::${tone}`}`;
  });
  const arrows = edges.map((edge) => {
    const label = text(edge, "label");
    return `${names.get(prop(edge, "from")) ?? ""} -->${label === "" ? "" : `|"${inMermaid(inlineWords(label))}"|`} ${names.get(prop(edge, "to")) ?? ""}`;
  });
  const looks = TONES.filter((tone) => nodes.some((step) => toned(step).tone === tone)).map((tone) => `classDef ${tone} stroke:${EDGES[tone]},stroke-width:1.5px`);
  return [`flowchart ${node.direction === "down" ? "TD" : "LR"}`, ...steps, ...arrows, ...looks].join("\n");
}

const TONES = ["neutral", "accent", "good", "caution", "risk"] as const;
const toned = (of: unknown): Pick<ItemPart["value"], "tone"> => {
  const tone = TONES.find((one) => one === prop(of, "tone"));
  return tone === undefined ? {} : { tone };
};

/** The heading a page's section stands under. */
const section = (mark: string, name: string): Insert => ({ do: "insert", block: { ref: `${mark}0`, type: "text", text: true, value: { as: "heading", level: 1 } }, words: { "": name }, parent: null, before: null });

export const STAND_IN = "This page could not be read, so what it held is not here.";
/** What stands for a page that did not come: its heading and one line. */
export function torn({ from, name }: Pick<TornPage, "from" | "name">): Translated {
  const mark = markOf(from);
  const line: Insert = { do: "insert", block: { ref: `${mark}1`, type: "text", text: true, value: { as: "plain" } }, words: { "": STAND_IN }, parent: null, before: null };
  return { mark, inserts: [section(mark, name), line], stands: { by: new Map(), inside: new Map() }, parts: 0, notes: [], deepest: 0 };
}

const oneLine = (words: string): string => words.replace(/\s+/g, " ").trim();

export function translated({ from, name, nodes, data }: BbPage): Translated {
  const mark = markOf(from);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const inserts: Insert[] = [section(mark, name)];
  let named = false;
  let deepest = 0;
  const notes: Note[] = [];
  const seen = new Set<unknown>();
  const by = new Map<Ref, unknown>();
  const inside = new Map<unknown, unknown>();
  /** The part whose blocks are being made. */
  let making: unknown;
  let made = 0;
  const next = (): Ref => `${mark}${String(++made)}`;
  /** A button names the inputs it sends wherever they stand, so an input's ref is known before its block is made. */
  const inputs = new Map(nodes.flatMap((node, at) => {
    const path = boundPath(node.value);
    return path === undefined ? [] : [[path, `${mark}in${String(at + 1)}`] as const];
  }));

  const put = (body: BlockBody, words: Record<string, string>, parent: Ref | null, ref = next()): Ref => {
    by.set(ref, making);
    inserts.push({ do: "insert", block: { ref, ...body }, words, parent, before: null });
    return ref;
  };
  const note = (node: PageComponent, what: string, words = "") => { notes.push({ part: `${String(node.component)} ${String(nodes.indexOf(node) + 1)}`, what, words, left: false }); };
  const leave = (node: PageComponent, what: string, words: string) => { notes.push({ part: `${String(node.component)} ${String(nodes.indexOf(node) + 1)}`, what, words, left: true }); };
  const at = (path: string): unknown => {
    try {
      return atPath(data, path);
    } catch {
      return undefined;
    }
  };
  /** A text of a part. One that follows a value has the words that value gives it now. */
  const said = (node: PageComponent, value: unknown): string => {
    const path = boundPath(value);
    if (path === undefined) {
      if (isRecord(value)) leave(node, "a text that is worked out", JSON.stringify(value));
      return asText(value);
    }
    note(node, inputs.has(path) ? "its words followed an input; they are now plain words" : "its words followed a value; they are now plain words");
    return asText(at(path));
  };

  const line = (words: Said, parent: Ref | null, as: "plain" | "caption" = "plain") => put({ type: "text", text: true, value: { as } }, { "": marked(words) }, parent);
  /** One level below the section's. The heading that gave the section its name is there, and not a second time. */
  const heading = (words: Said, level: 1 | 2 | 3 | 4 | 5, parent: Ref | null) => {
    const isName = !named && parent === null && oneLine(words.words) === oneLine(name);
    if (isName) {
      named = true;
      by.set(`${mark}0`, making);
      inserts[0] = section(mark, marked(words));
      return;
    }
    if (level === 5) deepest += 1;
    put({ type: "text", text: true, value: { as: "heading", level: Math.min(5, level + 1) as 2 | 3 | 4 | 5 } }, { "": marked(words) }, parent);
  };
  const drawing = (caption: string, value: ItemsBlock["value"], names: Record<FieldId, string>, name: string, parent: Ref | null) =>
    put({ type: "items", text: true, value }, { "": caption, names: name, ...Object.fromEntries(value.fields.map(({ id }) => [`field:${id}`, names[id] ?? ""])) }, parent);
  const row = (words: string, value: ItemPart["value"], cells: Record<string, string>, parent: Ref) => put({ type: "item", text: true, value }, { "": words, ...cells }, parent);
  const table = (caption: string, [head = [], ...rows]: readonly (readonly Said[])[], tones: readonly Pick<ItemPart["value"], "tone">[], highlight: number | undefined, parent: Ref | null) => {
    const [name = "", ...columns] = head.map(marked);
    const fields = columns.map((_, n) => ({ id: `c${String(n + 1)}`, holds: "words" as const }));
    const ref = drawing(caption, { show: "table", fields, ...(highlight !== undefined && { highlight: highlight === 0 ? "names" : `c${String(highlight)}` }) }, Object.fromEntries(columns.map((words, n) => [`c${String(n + 1)}`, words])), name, parent);
    for (const [n, [first = "", ...cells]] of rows.map((all) => all.map(marked)).entries()) row(first, { fields: {}, ...tones[n] }, Object.fromEntries(fields.map(({ id }, c) => [`cell:${id}`, cells[c] ?? ""])), ref);
  };
  const lines = (all: readonly Line[], parent: Ref | null, as: "plain" | "caption" = "plain") => {
    for (const one of all) {
      if (one.as === "plain") line(one, parent, as);
      else if (one.as === "heading") heading(one, one.level, parent);
      else if (one.as === "divider") put({ type: "group", text: false, value: { as: "divider" } }, {}, parent);
      else if (one.as === "table") table("", one.rows, [], undefined, parent);
      else {
        // Not in the point, where the document would take it: today's editor does not draw what a point holds.
        put({ type: "text", text: true, value: { as: "bullet" } }, { "": marked(one) }, parent);
        lines(one.under, parent);
      }
    }
  };

  const under = (ids: unknown, parent: Ref | null) => { for (const id of list(ids)) part(id, parent); };
  /** The part a card, a tab or a folded part holds: a column's parts stand in it directly. A `title` BB set above them is its own. */
  const body = (id: unknown): { readonly title: string; readonly ids: readonly unknown[] } => {
    const node = byId.get(id);
    if (node?.component !== "Column") return { title: "", ids: [id] };
    enter(node);
    const [first, ...rest] = list(node.children);
    const title = byId.get(first);
    if (title?.component !== "Text" || !String(first).endsWith("__title")) return { title: "", ids: list(node.children) };
    enter(title);
    inside.set(title.id, making);
    return { title: marked(joined(linesOf(said(title, title.text)).flatMap((one) => ("words" in one ? [one] : [])), " ")), ids: rest };
  };
  /** Counts a part as seen, and names what it has that a surface has no place for. */
  const enter = (node: PageComponent) => {
    seen.add(node.id);
    const { [String(node.component)]: carried = [] } = CARRIED;
    for (const [key, value] of Object.entries(node))
      if (key !== "id" && key !== "component" && value !== undefined && !carried.includes(key)) leave(node, `its ${key}`, JSON.stringify(value));
  };

  function part(id: unknown, parent: Ref | null): void {
    const outer = making;
    making = id;
    blocksOf(id, parent);
    making = outer;
  }
  function blocksOf(id: unknown, parent: Ref | null): void {
    const node = byId.get(id);
    if (node === undefined) {
      notes.push({ part: "a part", what: "the page names it and the copy does not have it", words: String(id), left: true });
      return;
    }
    enter(node);
    const input = inputs.get(boundPath(node.value) ?? "");
    const value = at(boundPath(node.value) ?? "");
    switch (node.component) {
      case "Text": {
        const words = said(node, node.text);
        const level = boundHeadingLevel(node) as 1 | 2 | 3 | 4 | 5 | undefined;
        if (level !== undefined) heading(inline(words), level, parent);
        else {
          const all = linesOf(words);
          if (all.some((one) => one.as === "bullet" && one.under.length > 0)) note(node, HELD);
          lines(all, parent, node.variant === "caption" ? "caption" : "plain");
        }
        break;
      }
      case "Column":
        under(node.children, parent);
        break;
      case "Row": {
        const [first, ...rest] = list(node.children);
        const isTitled = String(first).endsWith("__title");
        if (isTitled) part(first, parent);
        const children = isTitled ? rest : list(node.children);
        // The document closes a single column itself.
        if (children.length < 2) {
          under(children, parent);
          break;
        }
        const columns = put({ type: "group", text: false, value: { as: "columns" } }, {}, parent);
        for (const child of children) part(child, put({ type: "group", text: true, value: { as: "stack" } }, { "": "" }, columns));
        break;
      }
      case "List":
        for (const child of list(node.children)) listItem(child, parent);
        break;
      case "Card": {
        const { title, ids } = body(node.child);
        under(ids, put({ type: "group", text: true, value: { as: "card" } }, { "": title }, parent));
        break;
      }
      case "Divider":
        put({ type: "group", text: false, value: { as: "divider" } }, {}, parent);
        break;
      case "Tabs": {
        const tabs = put({ type: "group", text: false, value: { as: "tabs" } }, {}, parent);
        for (const tab of list(node.tabs)) under([prop(tab, "child")], put({ type: "group", text: true, value: { as: "tab" } }, { "": said(node, prop(tab, "title")) }, tabs));
        break;
      }
      case "Disclosure": {
        const summary = marked(inline(text(node, "summary")));
        const value = { as: "toggle", open: node.open === true, ...(summary !== "" && { summarized: true as const }) } as const;
        under([node.child], put({ type: "group", text: true, value }, { "": marked(inline(text(node, "title"))), ...(summary !== "" && { summary }) }, parent));
        break;
      }
      case "Callout": {
        const all = linesOf(said(node, node.text));
        const [first, ...rest] = all;
        const title = marked(inline(text(node, "title")));
        const tone = (["note", "decision", "caution", "good"] as const).find((one) => one === node.tone);
        put({ type: "text", text: true, value: { as: "callout", ...(tone && { tone }), ...(title !== "" && { titled: true as const }) } }, { "": first?.as === "plain" ? marked(first) : "", ...(title !== "" && { title }) }, parent);
        const below = first?.as === "plain" ? rest : all;
        if (below.length > 0) note(node, "a note holds one line; the others stand below it");
        lines(below, parent);
        break;
      }
      case "Metric":
        metric(node, parent);
        break;
      case "Timeline": {
        const steps = list(node.items);
        const has = (key: string) => steps.some((step) => text(step, key) !== "");
        const fields: ItemsBlock["value"]["fields"] = [...(has("when") ? [{ id: "when", holds: "time" } as const] : []), ...(has("state") ? [{ id: "state", holds: "state" } as const] : []), ...(has("detail") ? [{ id: "detail", holds: "words" } as const] : [])];
        const ref = drawing("", { show: "timeline", fields }, {}, "", parent);
        for (const step of steps) {
          const when = inlineWords(text(step, "when"));
          const state = (["done", "now", "next", "later", "blocked"] as const).find((one) => one === prop(step, "state"));
          row(marked(inline(text(step, "label"))), { fields: { ...(when !== "" && { when: { time: when } }), ...(state && { state: { state } }) } }, has("detail") ? { "cell:detail": marked(inline(text(step, "detail"))) } : {}, ref);
        }
        break;
      }
      case "Table": {
        const rows = list(node.rows);
        const cells = [list(node.columns), ...rows.map((one) => list(prop(one, "cells")))].map((all) => all.map((cell) => inline(asText(cell))));
        table(marked(inline(text(node, "caption"))), cells, rows.map(toned), typeof node.highlightColumn === "number" ? node.highlightColumn : undefined, parent);
        break;
      }
      case "Chart": {
        const points = list(node.points);
        const unit = inlineWords(text(node, "unit"));
        const ref = drawing(marked(inline(text(node, "caption"))), { show: node.kind === "line" ? "line" : "bars", fields: [{ id: "number", holds: "number" }], ...(typeof node.max === "number" && { max: node.max }) }, {}, "", parent);
        // A line has the names of its points as letters alone.
        for (const point of points) row(node.kind === "line" ? inlineWords(text(point, "label")) : marked(inline(text(point, "label"))), { fields: { number: { number: Number(prop(point, "value")), unit } }, ...toned(point) }, {}, ref);
        for (const point of points.filter((one) => text(one, "note") !== "")) {
          note(node, "a remark stands below the chart", text(point, "note"));
          line(joined([inline(text(point, "label")), inline(text(point, "note"))], ": "), parent, "caption");
        }
        break;
      }
      case "Flow":
        put({ type: "diagram", text: true, value: {} }, { "": marked(inline(text(node, "caption"))), source: flowSource(node) }, parent);
        break;
      case "TextField":
        if (node.variant === "obscured" || node.variant === "number") note(node, `a field for ${node.variant === "number" ? "a number" : "hidden words"} is one for plain words`);
        put({ type: "input", text: true, value: { holds: "words", ...(node.variant === "longText" && { long: true as const }) } }, { "": said(node, node.label), value: asText(value) }, parent, input);
        break;
      case "CheckBox":
        put({ type: "input", text: true, value: { holds: "check", value: value === true } }, { "": said(node, node.label) }, parent, input);
        break;
      case "Slider": {
        const [min, max] = [Number(node.min ?? 0), Number(node.max)];
        put({ type: "input", text: true, value: { holds: "number", value: typeof value === "number" ? value : null, unit: "", ...(min < max && { slider: { min, max } }) } }, { "": said(node, node.label) }, parent, input);
        break;
      }
      case "ChoicePicker": {
        const picked = Array.isArray(value) ? (value as readonly unknown[]) : [value];
        const options = list(node.options).map((option) => ({ ref: next(), words: said(node, prop(option, "label")), sends: text(option, "value") }));
        const choice = put({ type: "input", text: true, value: { holds: "choice", many: node.variant === "multipleSelection", picked: options.filter(({ sends }) => picked.includes(sends)).map(({ ref }) => ref), ...(node.displayStyle === "chips" && { chips: true as const }) } }, { "": said(node, node.label) }, parent, input);
        for (const { ref, words, sends } of options) put({ type: "option", text: true, value: { sends } }, { "": words }, choice, ref);
        break;
      }
      case "Button":
        button(node, parent);
        break;
      default:
        leave(node, "a kind that has no block", JSON.stringify(node));
    }
  }

  /** One point of a list: its first line is the bullet, the rest stands below it, as in `lines`. */
  function listItem(id: unknown, parent: Ref | null): void {
    const from = inserts.length;
    part(id, parent);
    const { [from]: first } = inserts;
    if (first?.block.type === "text" && (first.block.value.as === "plain" || first.block.value.as === "caption"))
      inserts[from] = { ...first, block: { ref: first.block.ref, type: "text", text: true, value: { as: "bullet" } } };
    const node = byId.get(id);
    if (node !== undefined && inserts.slice(from).filter((one) => one.parent === parent).length > 1) note(node, HELD);
  }

  function metric(node: PageComponent, parent: Ref | null): void {
    const number = amountOf(inlineWords(text(node, "value")));
    const { progress } = node;
    const goal = typeof progress === "number" && progress > 0 && "number" in number && number.number > 0 ? { number: Number((number.number / progress).toPrecision(12)), unit: number.unit } : undefined;
    if (goal !== undefined) note(node, "its bar is now a goal", `${String(progress)}: ${String(goal.number)}${goal.unit}`);
    else if (progress !== undefined) leave(node, "its bar, as there is no number to fill it by", asText(progress));
    const ref = drawing("", { show: "fills", fields: [{ id: "number", holds: "number" }, { id: "goal", holds: "goal" }] }, {}, "", parent);
    row(marked(inline(text(node, "label"))), { fields: { number, ...(goal && { goal }) }, ...toned(node) }, {}, ref);
    const detail = inline(text(node, "detail"));
    if (detail.words === "") return;
    note(node, "its small line stands below it");
    line(detail, parent, "caption");
  }

  function button(node: PageComponent, parent: Ref | null): void {
    const face = byId.get(node.child);
    if (face !== undefined) {
      enter(face);
      inside.set(face.id, node.id);
    }
    if (face?.component !== "Text") leave(node, "its face, which is no text", JSON.stringify(face ?? node.child));
    const sends: Ref[] = [];
    for (const [key, value] of offeredContext(node)) {
      const input = inputs.get(boundPath(value) ?? "");
      if (input === undefined) leave(node, "it sends something that is no input", `${key}: ${JSON.stringify(value)}`);
      else if (!sends.includes(input)) sends.push(input);
    }
    const look = (["primary", "borderless"] as const).find((one) => one === node.variant) ?? "default";
    put({ type: "button", text: true, value: { action: text(prop(node.action, "event"), "name"), sends, look } }, { "": face?.component === "Text" ? marked(inline(said(face, face.text))) : "" }, parent);
  }

  const root = byId.get("root");
  if (root !== undefined) part("root", null);
  for (const node of nodes) if (!seen.has(node.id)) leave(node, "a part that stands nowhere on the page", JSON.stringify(node));
  return { mark, inserts, stands: { by, inside }, parts: nodes.filter(({ id }) => id !== "root").length, notes, deepest };
}
