// What stood on a surface once and stands there so no more, found by words: for Exo's search, which finds what stands now by itself
// (live-sections.ts of the BB plugin). It reads the versions by what changed from one to the next (versions-store.ts), so that a text is looked at
// once however many of them have it. Who and when is from the operations between two versions, as a version says only who finished it:
// a person's line can stand first in the version of a round of Exo's. Typing leaves no operation; whose it was the block's last change says.
import { createHash } from "node:crypto";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { OperationRow, RemovedRow, Shown } from "../roam-page-code/built/live-document.js";
import type { FieldValue } from "./editor/blocks.ts";
import { blocksOf, extended, idOf, refOf, shown } from "./editor/surface-page.ts";
import type { Stood as StoodForm } from "./exo-form.ts";
import { excerptOf, soughtIn } from "./excerpt.ts";
import type { Step, StoredPart } from "./versions-store.ts";
import { othersTurn } from "./others-turn.ts";
import { whenOf } from "./when.ts";

export type Stood = Static<typeof StoodForm>;
type Hit = Stood["found"][number];
type Doing = Hit["wrote"];
/** Where the list goes on: after the text `key`, which the version of revision `last` was the last to have. A version made since changes neither. */
interface Cursor { readonly last: number; readonly key: string }
/** What it reads beside the surface as it stands. */
interface Reads {
  steps(): Promise<{ readonly steps: readonly Step[]; readonly unreadable: boolean }>;
  operationsIn(after: number, to: number): Promise<readonly OperationRow[]>;
  gone(ref: string): Promise<RemovedRow | null>;
}

const nameOf = (words: string): string => createHash("sha256").update(words).digest("base64url").slice(0, 16);
/** The `next` of a part of what stood with these `words`; undefined for any other. */
export function stoodAfter(after: string | undefined, words: string): Cursor | undefined {
  const [, name, last, key] = /^stood (\S+) (\d+) (.+)$/s.exec(after ?? "") ?? [];
  return name === nameOf(words) && key !== undefined ? { last: Number(last), key } : undefined;
}

/** A text by its block and its slot, as an operation names it: a cell of a row as `cell:<field>`, what an input holds as `value`. */
const keyOf = (ref: string, slot: string): string => `${ref} ${slot}`;
const placeOf = (key: string) => ({ ref: key.slice(0, key.indexOf(" ")), slot: key.slice(key.indexOf(" ") + 1) });
/** What a block's value shows in `slot`; undefined when that is none of its values. */
function valueIn(value: Readonly<Record<string, unknown>>, slot: string): string | undefined {
  const held = slot === "value" ? value["value"] : undefined;
  if (typeof held === "string" || typeof held === "number") return String(held);
  const fields = value["fields"];
  if (!slot.startsWith("cell:") || typeof fields !== "object" || fields === null || Array.isArray(fields)) return undefined;
  // Cast: only a checked row is ever saved.
  const cell = (fields as Readonly<Record<string, FieldValue>>)[slot.slice("cell:".length)];
  return cell && shown(cell);
}
type Component = Extract<StoredPart, { component: unknown }>["component"];
const isItems = (component: Component): boolean => extended(component["@metadata"], "exosurface_items") !== undefined;

/** The texts that stand in a component itself; the others are in the page's data. `drawn`: the rows of a table, or of what is drawn like one. */
function textsOf(component: Component, drawn?: Component): (readonly [string, string])[] {
  const ref = refOf(component.id);
  if (ref === undefined) return [];
  if (component["component"] === "Metric") return typeof component["label"] === "string" ? [[keyOf(ref, ""), component["label"].trimEnd()]] : [];
  const isTable = isItems(component);
  if (!isTable && component["component"] !== "Callout" && component["component"] !== "Disclosure") return [];
  // A page of this block alone, whose reader knows where each text stands.
  const [title, body] = [{ id: idOf(ref, "title"), component: "Text" }, { id: idOf(ref, "body"), component: "Column", children: [] }];
  const alone = isTable ? { ...component, children: [title.id, ...(drawn === undefined ? [] : [drawn.id])] } : component["component"] === "Disclosure" ? { ...component, child: body.id } : component;
  const { blocks, words } = blocksOf({ components: [alone, title, body, ...(drawn === undefined ? [] : [drawn]), { id: "root", component: "Column", children: [component.id] }] as Parameters<typeof blocksOf>[0]["components"], data: {} });
  const values = blocks.flatMap(({ ref: row, type, value }) => (type === "item" ? Object.keys(value.fields).map((field) => [keyOf(row, `cell:${field}`), valueIn(value, `cell:${field}`) ?? ""] as const) : []));
  return [...words, ...values].filter(([, text]) => text !== "");
}

/** A text while it had the words: `from` the first version to the `last`, by their places; `went`: the first without it, undefined while the newest has it. `said`: each text it was, from which version on, "" while it was away; `text`: the last with the words. */
interface Span { readonly from: number; last: number; went: number | undefined; text: string; readonly said: { readonly at: number; readonly text: string }[] }

/** Every text that ever had the words in a version. Others are served while it looks. */
async function spansOf(steps: readonly Step[], sought: RegExp): Promise<ReadonlyMap<string, Span>> {
  const spans = new Map<string, Span>();
  /** What each source, a part or a table with its rows, says now that has the words, and how many say the same text. */
  const said = new Map<unknown, (readonly [string, string])[]>();
  const standing = new Map<string, { many: number; text: string }>();
  const tables = new Map<string, { table?: Component; drawn?: Component }>();
  let dirty = new Set<string>();
  const says = (source: unknown, texts: readonly (readonly [string, string])[]) => {
    for (const [key] of said.get(source) ?? []) {
      const one = standing.get(key);
      if (one !== undefined && --one.many === 0) standing.delete(key);
      dirty.add(key);
    }
    const its = texts.filter(([, text]) => sought.test(text));
    if (its.length === 0) said.delete(source); else said.set(source, its);
    for (const [key, text] of its) {
      standing.set(key, { many: (standing.get(key)?.many ?? 0) + 1, text });
      dirty.add(key);
    }
  };
  const letOthers = othersTurn();
  for (const [at, { came, went }] of steps.entries()) {
    const changed = new Set<string>();
    dirty = new Set();
    for (const [parts, isHere] of [[went, false], [came, true]] as const)
      for (const part of parts) {
        if ("data" in part) {
          const { ref, data } = part;
          says(part, isHere ? Object.entries(data).flatMap(([name, value]) => (typeof value === "string" || typeof value === "number" ? [[keyOf(ref, name === "text" ? "" : name), String(value)] as const] : [])) : []);
          continue;
        }
        const component: Component = part.component;
        const drawnFor = component.id.startsWith("items_") ? component.id.slice("items_".length) : undefined;
        if (drawnFor === undefined && !isItems(component)) {
          says(part, isHere ? textsOf(component) : []);
          continue;
        }
        const id = drawnFor ?? component.id.slice("block_".length);
        const { table, drawn } = tables.get(id) ?? {};
        const next = drawnFor === undefined ? { table: isHere ? component : undefined, drawn } : { table, drawn: isHere ? component : undefined };
        tables.set(id, { ...(next.table && { table: next.table }), ...(next.drawn && { drawn: next.drawn }) });
        changed.add(id);
      }
    for (const id of changed) {
      const { table, drawn } = tables.get(id) ?? {};
      says(id, table === undefined ? [] : textsOf(table, drawn));
    }
    for (const key of dirty) {
      const [now, span] = [standing.get(key), spans.get(key)];
      if (now !== undefined) {
        if (span === undefined) spans.set(key, { from: at, last: at, went: undefined, text: now.text, said: [{ at, text: now.text }] });
        else {
          [span.went, span.text] = [undefined, now.text];
          if (span.said.at(-1)?.text !== now.text) span.said.push({ at, text: now.text });
        }
      } else if (span !== undefined && span.went === undefined) {
        [span.went, span.last] = [at, at - 1];
        span.said.push({ at, text: "" });
      }
    }
    await letOthers();
  }
  for (const span of spans.values()) if (span.went === undefined) span.last = steps.length - 1;
  return spans;
}

type Changed = OperationRow["changed"][number];
type State = Pick<NonNullable<Changed["was"]>, "changedBy" | "at" | "changedBefore">;
const whoIs = (author: OperationRow["author"]): string => (author.kind === "exo" ? "Exo" : author.name);

/**
 * One part of the texts that had `words` in a version and stand so no more in `blocks`, the surface now, the last to go first. One
 * that came whole to another place no earlier than it went from its own, alone or among other words, as when a line is joined to
 * another, stands there still. One split in the middle stands whole nowhere, and is found.
 */
export async function stoodBefore(words: string, { letters, after }: { readonly letters: number; readonly after: Cursor | undefined }, blocks: readonly Shown[], reads: Reads): Promise<Stood> {
  const sought = soughtIn(words);
  const { steps, unreadable } = await reads.steps();
  const now = new Map(blocks.map((block) => [block.ref, block]));
  const textNow = (ref: string, slot: string) => { const block = now.get(ref); return block && (block.words[slot] ?? valueIn(block.value, slot)); };
  /** Each text that stands now and has the words, by `keyOf`. */
  const standing = blocks.flatMap(({ ref, words: its, value }) => {
    const values = ["value", ...Object.keys((value["fields"] as object | undefined) ?? {}).map((field) => `cell:${field}`)].map((slot) => [slot, valueIn(value, slot) ?? ""] as const);
    return [...Object.entries(its), ...values].filter(([, text]) => sought.test(text)).map(([slot, text]) => [keyOf(ref, slot), text] as const);
  });
  const order = (one: Cursor, other: Cursor) => (one.last === other.last ? (one.key < other.key ? -1 : one.key > other.key ? 1 : 0) : other.last - one.last);
  const spans = await spansOf(steps, sought);
  /** The first version since which the text at `key` has had `text` in it. One that has it since the newest version is in none. */
  const cameTo = (key: string, text: string): number => {
    const said = spans.get(key)?.said ?? [];
    return said[said.findLastIndex((one) => !one.text.includes(text)) + 1]?.at ?? steps.length;
  };
  const hasMoved = ({ text, went = steps.length }: Span) => standing.some(([key, there]) => there.includes(text) && cameTo(key, text) >= went);
  const letOthers = othersTurn();
  const gone: (readonly [string, Span])[] = [];
  for (const one of spans) {
    const { ref, slot } = placeOf(one[0]);
    if (!sought.test(textNow(ref, slot) ?? "") && !hasMoved(one[1])) gone.push(one);
    await letOthers();
  }
  const all = gone
    .map(([key, span]) => ({ key, span, last: steps[span.last]?.revision ?? 0 }))
    .filter((one) => after === undefined || order(after, one) < 0)
    .toSorted(order);

  const known = new Map<string, Promise<readonly OperationRow[]>>();
  const between = (from: number, to: number) => {
    const name = `${String(from)} ${String(to)}`;
    const its = known.get(name) ?? reads.operationsIn(from, to);
    known.set(name, its);
    return its;
  };
  const about = async (key: string, { from, last, went, text }: Span): Promise<Hit | undefined> => {
    const { ref, slot } = placeOf(key);
    const [first, final, without] = [steps[from], steps[last], went === undefined ? undefined : steps[went]];
    if (first === undefined || final === undefined) return undefined;
    const has = (said: string | undefined) => said !== undefined && sought.test(said);
    const its = (acts: readonly OperationRow[]) => acts.flatMap((act) => act.changed.filter((one) => one.ref === ref).map((change) => ({ act, change })));
    const [started, ended] = [[steps[from - 1]?.revision ?? 0, first.revision], [final.revision, without?.revision ?? Number.MAX_SAFE_INTEGER]] as const;
    const [writing, ending, gone] = [its(await between(...started)), its(await between(...ended)), await reads.gone(ref)];
    /** Whose typing it was after `low` up to `high`: a change of the block that no operation is. Undefined when it may have been more than one person's. */
    const typedBy = (low: number, high: number): string | undefined => {
      const states: readonly (State | null | undefined)[] = [now.get(ref), gone?.was, ...[...writing, ...ending].map(({ change }) => change.was)];
      const acts = new Set([...writing, ...ending].map(({ act }) => act.revision));
      const seen = new Set(states.map((state) => state?.at));
      const people = new Set<string | undefined>();
      for (const state of states) {
        if (state == null) continue;
        const { at, changedBy, changedBefore } = state;
        const isTyping = (one: number) => one > low && one <= high && !acts.has(one);
        if (isTyping(at)) people.add(whoIs(changedBy));
        // Before that one there may be others, whom only the state as it was then would name.
        if (changedBefore !== null && isTyping(changedBefore.at)) people.add(at <= high || seen.has(changedBefore.at) ? whoIs(changedBefore.by) : undefined);
      }
      const [one, ...more] = people;
      return more.length === 0 ? one : undefined;
    };
    /** Who last made it so that the text has the words, or with `to` false has them no more, in the `acts` after `low` up to `high`. */
    const doneIn = ([low, high]: readonly [number, number], acts: typeof writing, to: boolean, time: string | null | undefined): Doing & { readonly isRemoval?: true } => {
      let [is, since, last]: [boolean, number, ReturnType<typeof doneIn> | undefined] = [!to, low, undefined];
      // What no act did between two of them was typed.
      const found = (had: boolean, at: number, by: string | null | undefined) => {
        if (had !== is && had === to) {
          const who = typedBy(since, at);
          last = { ...(who !== undefined && { who }), ...(by != null && { by: whenOf(Date.parse(by)) }) };
        }
        [is, since] = [had, at];
      };
      for (const [n, { act, change }] of acts.entries()) {
        const { was, place, slots, fields, turned, left } = change;
        const isText = slots.includes(slot) || was?.slots.includes(slot) === true;
        if (place !== "made" && place !== "removed" && !slots.includes(slot) && (isText || !(fields.includes(slot) || turned === true))) continue;
        found(was !== null && (has(was.words[slot]) || has(valueIn(was.value, slot))), act.revision, act.time);
        // `left` has every text it changed. A value is never typed: it is as the next act found it, or as it is at the end.
        const next = acts[n + 1]?.change.was;
        const leaves = place !== "removed" && (left?.[slot] !== undefined ? has(left[slot]) : next ? has(valueIn(next.value, slot)) : to);
        if (leaves !== is && leaves === to) last = { who: whoIs(act.author), at: whenOf(Date.parse(act.time)), ...(place === "removed" && { isRemoval: true }) };
        is = leaves;
      }
      found(to, high, time);
      return last ?? {};
    };
    const { isRemoval, ...taken } = doneIn(ended, ending, false, without?.time);
    const [found] = sought.exec(text) ?? [""];
    return {
      ref, slot, words: excerptOf(text, text.search(sought), found.length), first: first.id, last: final.id,
      wrote: doneIn(started, writing, true, first.time),
      gone: { how: isRemoval === true ? "removed" : "changed", ...taken },
    };
  };

  const found: Hit[] = [];
  let [left, last] = [letters, undefined as Cursor | undefined];
  let isAll = true;
  for (const one of all) {
    const hit = await about(one.key, one.span);
    if (hit === undefined) continue;
    left -= JSON.stringify(hit).length + 1;
    if (left < 0 && found.length > 0) { isAll = false; break; }
    found.push(hit);
    last = one;
  }
  return { found, ...(unreadable && { unreadable }), next: isAll || last === undefined ? null : `stood ${nameOf(words)} ${String(last.last)} ${last.key}` };
}
