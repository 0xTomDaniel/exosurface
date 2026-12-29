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
/** Where the list goes on: after the text `key`, which went at `went`. */
interface Cursor { readonly went: number; readonly key: string }
/** What it reads beside the surface as it stands. */
interface Reads {
  steps(): Promise<{ readonly steps: readonly Step[]; readonly unreadable: boolean }>;
  operationsIn(after: number, to: number): Promise<readonly OperationRow[]>;
  gone(ref: string): Promise<RemovedRow | null>;
}

const nameOf = (words: string): string => createHash("sha256").update(words).digest("base64url").slice(0, 16);
/** The `next` of a part of what stood with these `words`; undefined for any other. */
export function stoodAfter(after: string | undefined, words: string): Cursor | undefined {
  const [, name, went, key] = /^stood (\S+) (\d+|now) (.+)$/s.exec(after ?? "") ?? [];
  return name === nameOf(words) && key !== undefined ? { went: went === "now" ? Infinity : Number(went), key } : undefined;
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

/** A text while it had the words: `from` the first version to the `last`, by their places; `went`: the first without it, undefined while the newest has it. */
interface Span { readonly from: number; last: number; went: number | undefined; text: string }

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
        if (span === undefined) spans.set(key, { from: at, last: at, went: undefined, text: now.text });
        else [span.went, span.text] = [undefined, now.text];
      } else if (span !== undefined && span.went === undefined) [span.went, span.last] = [at, at - 1];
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
 * that stands whole in another place, as after a line was joined or split, stands there still.
 */
export async function stoodBefore(words: string, { letters, after }: { readonly letters: number; readonly after: Cursor | undefined }, blocks: readonly Shown[], reads: Reads): Promise<Stood> {
  const sought = soughtIn(words);
  const { steps, unreadable } = await reads.steps();
  const now = new Map(blocks.map((block) => [block.ref, block]));
  const textNow = (ref: string, slot: string) => { const block = now.get(ref); return block && (block.words[slot] ?? valueIn(block.value, slot)); };
  const standing = new Set(blocks.flatMap((block) => [...Object.values(block.words), ...["value", ...Object.keys((block.value["fields"] as object | undefined) ?? {}).map((field) => `cell:${field}`)].flatMap((slot) => valueIn(block.value, slot) ?? [])]));
  const wentAt = ({ went }: Span) => (went === undefined ? Infinity : steps[went]?.revision ?? Infinity);
  const order = (one: Cursor, other: Cursor) => (one.went === other.went ? (one.key < other.key ? -1 : one.key > other.key ? 1 : 0) : other.went - one.went);
  const all = [...(await spansOf(steps, sought))]
    .filter(([key, { text }]) => { const { ref, slot } = placeOf(key); return !sought.test(textNow(ref, slot) ?? "") && !standing.has(text); })
    .map(([key, span]) => ({ key, span, went: wentAt(span) }))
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
    /** Whose typing it was after `from` up to `to`: a change of the block that no operation is. */
    const typedBy = ([low, high]: readonly [number, number]): string | undefined => {
      const states: readonly (State | null | undefined)[] = [now.get(ref), gone?.was, ...[...writing, ...ending].map(({ change }) => change.was)];
      const acts = new Set([...writing, ...ending].map(({ act }) => act.revision));
      const people = new Set(states.flatMap((state) => (state == null ? [] : [{ at: state.at, by: state.changedBy }, ...(state.changedBefore === null ? [] : [state.changedBefore])]))
        .filter(({ at }) => at > low && at <= high && !acts.has(at)).map(({ by }) => whoIs(by)));
      const [one, ...more] = people;
      return more.length === 0 ? one : undefined;
    };
    const byThen = (range: readonly [number, number], time: string | null | undefined): Doing => {
      const who = typedBy(range);
      return { ...(who !== undefined && { who }), ...(time != null && { by: whenOf(Date.parse(time)) }) };
    };
    const did = ({ author, time }: OperationRow): Doing => ({ who: whoIs(author), at: whenOf(Date.parse(time)) });
    const wasIn = ({ was }: Changed) => (was === null ? undefined : was.words[slot] ?? valueIn(was.value, slot));
    const isTouched = ({ slots, fields, place, turned }: Changed) => slots.includes(slot) || fields.includes(slot) || place === "made" || place === "removed" || turned === true;

    let wrote: Doing | undefined;
    for (const { act, change } of writing) {
      if (!isTouched(change)) continue;
      if (has(wasIn(change))) { wrote = byThen([started[0], act.revision], act.time); break; }
      const left = change.left?.[slot];
      if (left === undefined ? change.place !== "removed" && !change.slots.includes(slot) : has(left)) { wrote = did(act); break; }
    }
    let taken: Hit["gone"] | undefined;
    for (const { act, change } of ending) {
      if (!isTouched(change)) continue;
      const how = change.place === "removed" ? "removed" as const : "changed" as const;
      const left = change.left?.[slot];
      if (has(wasIn(change)) && (how === "removed" || !has(left))) { taken = { how, ...did(act) }; break; }
      if (!has(wasIn(change)) && !has(left)) { taken = { how: "changed", ...byThen([ended[0], act.revision], act.time) }; break; }
    }
    const [found] = sought.exec(text) ?? [""];
    return {
      ref, slot, words: excerptOf(text, text.search(sought), found.length), first: first.id, last: final.id,
      wrote: wrote ?? byThen(started, first.time),
      gone: taken ?? { how: now.has(ref) ? "changed" : "removed", ...byThen(ended, without?.time) },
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
  return { found, ...(unreadable && { unreadable }), next: isAll || last === undefined ? null : `stood ${nameOf(words)} ${last.went === Infinity ? "now" : String(last.went)} ${last.key}` };
}
