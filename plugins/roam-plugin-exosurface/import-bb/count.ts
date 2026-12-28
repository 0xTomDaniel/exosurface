// The texts and values of a BB page, and which of them are on a surface: read off the page and off the saved blocks by
// themselves, so that whatever the translation loses is found and named. Of the translation it takes one thing: which part each block
// stands for (`Stands`), as a part's words are looked for in its own blocks alone. It cannot see what the reader of Markdown both use
// leaves out (markdown.ts): a link's title, a link's definition that no text uses, the language of code, the marks of struck words.
import { boundPath, list, offeredContext, type PageComponent, atPath, prop } from "../../bb-plugin-exosurface/legacy/surface/src/workspace.ts";
import { asText, type Stands } from "./blocks.ts";
import type { BbPage } from "./copy.ts";
import { inlineWords, type Line, linesOf, styledIn } from "./markdown.ts";

/** A block as the document reads it back. */
export interface Saved {
  readonly ref: string;
  readonly parent: string | null;
  readonly type: string;
  readonly value: Readonly<Record<string, unknown>>;
  readonly words: Readonly<Record<string, string>>;
}
interface Count {
  readonly in: number;
  readonly found: number;
  /** Those of the page that are not where their part stands on the surface. */
  readonly missing: readonly Held[];
}
/** A text or a value, and the part it is of. */
interface Held { readonly part: string; readonly id: unknown; readonly words: string }

const trimmed = (words: string) => words.replace(/\s+/g, " ").trim();
const wordsIn = (lines: readonly Line[]): string[] => lines.flatMap((one) => (one.as === "divider" ? [] : one.as === "table" ? one.rows.flat() : one.as === "bullet" ? [one.words, ...wordsIn(one.under)] : [one.words]));

/** What the parts of a page say and hold. A value is its kind and itself: "state done". */
function heldBy({ nodes, data }: Pick<BbPage, "nodes" | "data">): { readonly texts: Held[]; readonly values: Held[]; readonly styled: number } {
  let styled = 0;
  const all = { texts: [] as Held[], values: [] as Held[] };
  let texts: string[] = [];
  let values: string[] = [];
  const read = (value: unknown) => {
    const path = boundPath(value);
    return path === undefined ? value : atPath(data, path);
  };
  const inline = (value: unknown) => {
    texts.push(inlineWords(asText(read(value))));
    styled += styledIn(asText(read(value)));
  };
  const typed = (value: unknown) => { texts.push(asText(read(value))); };
  const value = (kind: string, held: unknown) => { if (held !== undefined) values.push(`${kind} ${asText(held)}`); };
  const one = (node: PageComponent) => {
    switch (node.component) {
      case "Text": case "Callout":
        texts.push(...wordsIn(linesOf(asText(read(node.text)))));
        styled += styledIn(asText(read(node.text)));
        break;
      case "Tabs":
        for (const tab of list(node.tabs)) typed(prop(tab, "title"));
        break;
      case "TextField":
        typed(node.value);
        break;
      case "CheckBox":
        value("ticked", read(node.value));
        break;
      case "Slider":
        value("number", read(node.value));
        value("min", node.min ?? 0);
        value("max", node.max);
        break;
      case "ChoicePicker":
        for (const option of list(node.options)) {
          typed(prop(option, "label"));
          value("option", prop(option, "value"));
        }
        for (const picked of [read(node.value)].flat()) value("picked", picked);
        break;
      case "Button":
        value("action", prop(prop(node.action, "event"), "name"));
        for (const [, sent] of offeredContext(node)) value("sends", nodes.find((input) => boundPath(input.value) === boundPath(sent) && input.component !== "Button")?.label ?? sent);
        break;
      default:
    }
    if (node.component !== "Text" && node.label !== undefined) (["Metric"].includes(String(node.component)) ? inline : typed)(node.label);
    for (const own of [node.title, node.summary, node.detail, node.caption]) if (own !== undefined) inline(own);
    if (node.component === "Metric") {
      inline(node.value);
      value("share", node.progress);
    }
    if (node.component === "Disclosure") value("open", node.open ?? false);
    for (const column of list(node.columns)) inline(column);
    for (const row of [...list(node.rows), ...list(node.items), ...list(node.points), ...list(node.nodes), ...list(node.edges)]) {
      for (const cell of list(prop(row, "cells"))) inline(cell);
      const [label, detail, note] = ["label", "detail", "note"].map((key) => inlineWords(asText(prop(row, key))));
      styled += ["label", "detail", "note"].reduce((sum, key) => sum + styledIn(asText(prop(row, key))), 0);
      // A step of a drawing has both in one label; a remark stands below its chart, after the name of what it is about.
      if (node.component === "Flow") texts.push([label, detail].join(" "));
      else texts.push(label ?? "", detail ?? "", ...(note === "" ? [] : [`${label ?? ""}: ${note ?? ""}`]));
      value("time", prop(row, "when"));
      value("state", prop(row, "state"));
      value("tone", prop(row, "tone"));
      if (node.component === "Chart") value("number", prop(row, "value"));
    }
    if (node.component === "Metric" || node.component === "Callout") value("tone", node.tone);
    if (node.component === "Chart") value("max", node.max);
    if (node.component === "Chart" && node.unit !== undefined) values.push(...list(node.points).map(() => `unit ${inlineWords(asText(node.unit))}`));
    value("column", node.highlightColumn);
  };
  for (const node of nodes) {
    texts = [];
    values = [];
    one(node);
    const held = (words: string): Held => ({ part: String(node.component), id: node.id, words });
    all.texts.push(...texts.map(trimmed).filter((words) => words !== "").map(held));
    all.values.push(...values.map(held));
  }
  return { ...all, styled };
}

const unescaped = (source: string) => source.replace(/#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)));

interface OnSurface { readonly texts: string[]; readonly values: string[] }
/** The same of a surface's blocks, by the part they stand for. */
function heldOn(blocks: readonly Saved[], { by }: Stands): ReadonlyMap<unknown, OnSurface> {
  const all = new Map<unknown, OnSurface>();
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  for (const { ref, type, value, words } of blocks) {
    const id = by.get(ref);
    const { texts, values } = all.get(id) ?? { texts: [], values: [] };
    all.set(id, { texts, values });
    const put = (kind: string, held: unknown) => { if (held !== undefined && held !== null) values.push(`${kind} ${asText(held)}`); };
    for (const [slot, said] of Object.entries(words)) {
      const own = slot === "source" ? (said.match(/"[^"]*"/g) ?? []).map((label) => unescaped(label.slice(1, -1).replaceAll("<br/>", " "))) : [said];
      texts.push(...own.map(trimmed));
      if (slot === "source") for (const [, tone] of said.matchAll(/"\]:::(\w+)$/gm)) put("tone", tone);
    }
    put("tone", value["tone"]);
    put("open", value["open"]);
    put("action", value["action"]);
    put("max", value["max"]);
    put("option", value["sends"] !== undefined && type === "option" ? value["sends"] : undefined);
    if (value["holds"] === "check") put("ticked", value["value"]);
    if (value["holds"] === "number") put("number", value["value"]);
    put("min", prop(value["slider"], "min"));
    put("max", prop(value["slider"], "max"));
    for (const picked of list(value["picked"])) put("picked", byRef.get(String(picked))?.value["sends"]);
    if (type === "button") for (const input of list(value["sends"])) put("sends", byRef.get(String(input))?.words[""]);
    const { highlight } = value;
    if (highlight !== undefined) put("column", highlight === "names" ? 0 : list(value["fields"]).findIndex((field) => prop(field, "id") === highlight) + 1);
    if (type !== "item") continue;
    const cells = Object.values(value["fields"] as Record<string, unknown>);
    for (const cell of cells) {
      put("time", prop(cell, "time"));
      put("state", prop(cell, "state"));
      put("number", prop(cell, "number"));
      put("unit", prop(cell, "unit"));
      for (const key of ["as", "words"]) if (prop(cell, key) !== undefined) texts.push(trimmed(asText(prop(cell, key))));
    }
    const { number, goal } = value["fields"] as Record<string, unknown>;
    if (goal !== undefined) put("share", Number((Number(prop(number, "number")) / Number(prop(goal, "number"))).toPrecision(6)));
  }
  return all;
}

/** Each of the page's stands for one on the surface, among the blocks of its part, and no two for the same one. */
function counted(all: readonly Held[], on: ReadonlyMap<unknown, OnSurface>, kind: keyof OnSurface, { inside }: Stands): Count {
  const left = new Map([...on].map(([id, held]) => [id, [...held[kind]]]));
  const missing = all.filter(({ id, words }) => {
    const its = left.get(inside.get(id) ?? id) ?? [];
    const at = its.indexOf(words);
    if (at >= 0) its.splice(at, 1);
    return at < 0;
  });
  return { in: all.length, found: all.length - missing.length, missing };
}

/** Each input's name with what is filled in, in the page's order. */
function inputsOf({ nodes, data }: BbPage): string[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const inputs: string[] = [];
  const walk = (id: unknown) => {
    const node = byId.get(id);
    if (node === undefined) return;
    const path = boundPath(node.value);
    if (path !== undefined) {
      const label = boundPath(node.label);
      inputs.push(JSON.stringify([asText(label === undefined ? node.label : atPath(data, label)), [atPath(data, path)].flat()]));
    }
    for (const child of [...list(node.children), node.child, ...list(node.tabs).map((tab) => prop(tab, "child"))]) walk(child);
  };
  walk("root");
  return inputs;
}
function inputsOn(blocks: readonly Saved[]): string[] {
  const sends = new Map(blocks.map(({ ref, value }) => [ref, value["sends"]]));
  return blocks.filter(({ type }) => type === "input").map(({ value, words }) =>
    JSON.stringify([words[""], value["holds"] === "choice" ? list(value["picked"]).map((ref) => sends.get(String(ref))) : [value["holds"] === "words" ? words["value"] : value["value"]]]));
}

export interface Compared {
  readonly texts: Count;
  readonly values: Count;
  /** How many inputs were there and are here, and how many in a row have their name and what was filled in. */
  readonly inputs: { readonly in: number; readonly out: number; readonly same: number };
  readonly blocks: number;
  /** Places that are bold or italic in BB, and plain on the surface. */
  readonly styled: number;
}
export function compared(page: BbPage, blocks: readonly Saved[], stands: Stands): Compared {
  const [was, now] = [heldBy(page), heldOn(blocks, stands)];
  const [before, after] = [inputsOf(page), inputsOn(blocks)];
  return {
    texts: counted(was.texts, now, "texts", stands),
    values: counted(was.values, now, "values", stands),
    inputs: { in: before.length, out: after.length, same: before.filter((one, at) => one === after[at]).length },
    blocks: blocks.length,
    styled: was.styled,
  };
}
