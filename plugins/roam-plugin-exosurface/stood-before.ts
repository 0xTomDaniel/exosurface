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
/**
 * Where the list goes on: after the text at `key`, which a version of revision `last` was the last to have. That tells it from every
 * other: a surface says the same in all versions of one revision. `newest`: the revision of the newest version at the first part.
 */
interface Cursor { readonly newest: number; readonly last: number; readonly key: string }
/** What it reads beside the surface as it stands. */
interface Reads {
  steps(): Promise<{ readonly steps: readonly Step[]; readonly unreadable: boolean }>;
  operationsIn(after: number, to: number): Promise<readonly OperationRow[]>;
  gone(ref: string): Promise<RemovedRow | null>;
}

const nameOf = (words: string): string => createHash("sha256").update(words).digest("base64url").slice(0, 16);
/** The `next` of a part of what stood with these `words`; undefined for any other. */
export function stoodAfter(after: string | undefined, words: string): Cursor | undefined {
  const [, name, newest, last, key] = /^stood (\S+) (\d+) (\d+) (.+)$/s.exec(after ?? "") ?? [];
  return name === nameOf(words) && key !== undefined ? { newest: Number(newest), last: Number(last), key } : undefined;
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
/** The slots a block's value may show. */
const valuesIn = (value: Readonly<Record<string, unknown>>): readonly string[] => ["value", ...Object.keys(value["fields"] ?? {}).map((field) => `cell:${field}`)];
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

/** While one place said `text`: `from` the first version to the `last`, by their places; `went`: the first without it, undefined while the newest has it. */
interface Span { readonly text: string; readonly from: number; /** The version it came in last. */ came: number; last: number; went: number | undefined }
/** The most earlier texts told of one place; the versions have the others. */
const EACH = 3;

/** What each place said in the versions, each text once, as far as `isAsked`. Others are served while it looks. */
async function spansOf(steps: readonly Step[], isAsked: (key: string, text: string) => boolean): Promise<ReadonlyMap<string, readonly Span[]>> {
  const spans = new Map<string, Span[]>();
  /** What each source, a part or a table with its rows, says now of what is asked for, and how many say the same text. */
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
    const its = texts.filter(([key, text]) => text !== "" && isAsked(key, text));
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
      const [now, its] = [standing.get(key)?.text, spans.get(key) ?? []];
      const was = its.find(({ went }) => went === undefined);
      if (was?.text === now) continue;
      if (was !== undefined) [was.went, was.last] = [at, at - 1];
      if (now === undefined) continue;
      const again = its.find(({ text }) => text === now);
      if (again === undefined) its.push({ text: now, from: at, came: at, last: at, went: undefined });
      else [again.went, again.came] = [undefined, at];
      spans.set(key, its);
    }
    await letOthers();
  }
  for (const span of [...spans.values()].flat()) if (span.went === undefined) span.last = steps.length - 1;
  return spans;
}

type Changed = OperationRow["changed"][number];
type State = Pick<NonNullable<Changed["was"]>, "changedBy" | "at" | "changedBefore">;
const whoIs = (author: OperationRow["author"]): string => (author.kind === "exo" ? "Exo" : author.name);

/** What an answer on the surface found, as far as it says which text it is. A value has no `slot`. */
interface Match { readonly ref: string; readonly slot?: string; readonly excerpt: string }

/** What the versions and the operations have of the texts of `blocks`, the surface now, that have `words`, and of those that had them. */
export async function pastOf(words: string, blocks: readonly Shown[], reads: Reads) {
  const sought = soughtIn(words);
  const { steps, unreadable } = await reads.steps();
  const now = new Map(blocks.map((block) => [block.ref, block]));
  const textNow = (ref: string, slot: string) => { const block = now.get(ref); return block && (block.words[slot] ?? valueIn(block.value, slot)); };
  const order = (one: Omit<Cursor, "newest">, other: Omit<Cursor, "newest">) => (one.last === other.last ? (one.key < other.key ? -1 : one.key > other.key ? 1 : 0) : other.last - one.last);
  const nowAt = (key: string) => { const { ref, slot } = placeOf(key); return textNow(ref, slot)?.trimEnd() ?? ""; };
  /** The blocks one of whose own texts has the words now: a time is asked for by the words of its step. */
  const matching = new Set(blocks.flatMap(({ ref, words: said, value }) => ([...Object.values(said), ...valuesIn(value).map((one) => valueIn(value, one) ?? "")].some((text) => sought.test(text)) ? [ref] : [])));
  const isAsked = (key: string, text: string) => sought.test(text) || matching.has(placeOf(key).ref);
  const spans = await spansOf(steps, isAsked);
  const newestNow = steps.at(-1)?.revision ?? 0;

  const known = new Map<string, Promise<readonly OperationRow[]>>();
  const between = (from: number, to: number) => {
    const name = `${String(from)} ${String(to)}`;
    const its = known.get(name) ?? reads.operationsIn(from, to);
    known.set(name, its);
    return its;
  };
  /** The acts after `from` up to `to` that changed the block. */
  const actsOn = async (ref: string, from: number, to: number) => (await between(from, to)).flatMap((act) => act.changed.filter((one) => one.ref === ref).map((change) => ({ act, change })));
  /** Who gave the place `key` its `text`, or took it away; `all`: the acts there that may say it, `gone`: the block when it went. */
  const doing = (key: string, text: string, all: Awaited<ReturnType<typeof actsOn>>, gone: RemovedRow | null) => {
    const { ref, slot } = placeOf(key);
    const has = (said: string | undefined) => said?.trimEnd() === text.trimEnd();
    /** Whose typing it was after `low` up to `high`: a change of the block that no operation is. Undefined when it may have been more than one person's. */
    const typedBy = (low: number, high: number): string | undefined => {
      const states: readonly (State | null | undefined)[] = [now.get(ref), gone?.was, ...all.map(({ change }) => change.was)];
      const acts = new Set(all.map(({ act }) => act.revision));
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
    /** Who last made it so that the place has this text, or with `to` false has it no more, in the `acts` after `low` up to `high`; undefined when nobody did. `had`: whether it had it at `low`. */
    return ([low, high]: readonly [number, number], acts: typeof all, to: boolean, time: string | null | undefined, had = !to): (Doing & { readonly isRemoval?: true }) | undefined => {
      let [is, since, last]: [boolean, number, (Doing & { readonly isRemoval?: true }) | undefined] = [had, low, undefined];
      // What no act did between two of them was typed.
      const found = (has: boolean, at: number, by: string | null | undefined) => {
        if (has !== is && has === to) {
          const who = typedBy(since, at);
          last = { ...(who !== undefined && { who }), ...(by != null && { by: whenOf(Date.parse(by)) }) };
        }
        [is, since] = [has, at];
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
      return last;
    };
  };
  const about = async (key: string, { from, last, went, text }: Span, more: number): Promise<Hit | undefined> => {
    const { ref, slot } = placeOf(key);
    const [first, final, without] = [steps[from], steps[last], went === undefined ? undefined : steps[went]];
    if (first === undefined || final === undefined) return undefined;
    const gone = await reads.gone(ref);
    let line = gone;
    const seen = new Set<string>();
    while (line?.how === "joined" && line.into !== undefined && !seen.has(line.into)) {
      seen.add(line.into);
      if (textNow(line.into, "")?.includes(text) === true) return undefined;
      line = now.has(line.into) ? null : await reads.gone(line.into);
    }
    const [started, ended] = [[steps[from - 1]?.revision ?? 0, first.revision], [final.revision, without?.revision ?? Number.MAX_SAFE_INTEGER]] as const;
    const [writing, ending] = [await actsOn(ref, ...started), await actsOn(ref, ...ended)];
    const doneIn = doing(key, text, [...writing, ...ending], gone);
    const { isRemoval, ...taken } = doneIn(ended, ending, false, without?.time) ?? {};
    const match = sought.exec(text);
    return {
      ref, slot, words: excerptOf(text, match?.index ?? 0, match?.[0].length ?? 0), first: first.id, last: final.id,
      wrote: doneIn(started, writing, true, first.time) ?? {},
      gone: { how: isRemoval === true ? "removed" : "changed", ...taken }, ...(more > 0 && { more }),
    };
  };

  return {
    /** Who made the text of `match` what it is, and when; nothing where that is not kept, or it may be one of several. */
    wrote: async ({ ref, slot, excerpt }: Match): Promise<Doing | undefined> => {
      const block = now.get(ref);
      if (block === undefined) return undefined;
      const isIt = (one: string) => { const text = valueIn(block.value, one) ?? "", found = sought.exec(text); return found !== null && excerptOf(text, found.index, found[0].length) === excerpt; };
      const [its, ...others] = slot !== undefined ? [slot] : valuesIn(block.value).filter(isIt);
      if (its === undefined || others.length > 0) return undefined;
      const key = keyOf(ref, its), text = nowAt(key);
      const span = spans.get(key)?.find((one) => one.went === undefined && one.text.trimEnd() === text);
      if (block.at > newestNow) {
        const since = await actsOn(ref, newestNow, Number.MAX_SAFE_INTEGER);
        const done = doing(key, text, since, null)([newestNow, Number.MAX_SAFE_INTEGER], since, true, undefined, span !== undefined);
        if (done !== undefined) return done;
      }
      const came = span && steps[span.came];
      if (span === undefined || came === undefined) return undefined;
      const range = [steps[span.came - 1]?.revision ?? 0, came.revision] as const, acts = await actsOn(ref, ...range);
      return doing(key, text, acts, null)(range, acts, true, came.time);
    },
    /**
     * One part of what stood in a version and stands so no more, the last to go first: each text that had the words, and what the
     * places of a block that has them now said before; of one place the last three, `more` says how many others it had. One
     * of a line that was joined to another stands there still, as long as that one has it. One split in two is found, and so is one that
     * another block says too: that is another text.
     */
    before: async ({ letters, after }: { readonly letters: number; readonly after: Cursor | undefined }): Promise<Stood> => {
      const newest = after?.newest ?? newestNow;
      const all = [...spans]
        .flatMap(([key, its]) => {
          const before = its.filter(({ text }) => text.trimEnd() !== nowAt(key)).toSorted((one, other) => other.last - one.last);
          // What stood when the first part was given may have gone since: the last three of then are still told.
          const since = after === undefined ? 0 : before.filter(({ last }) => (steps[last]?.revision ?? 0) >= newest).length;
          return before.slice(0, EACH + since).map((span) => ({ key, span, more: before.length - EACH, last: steps[span.last]?.revision ?? 0 }));
        })
        .filter((one) => after === undefined || order(after, one) < 0)
        .toSorted(order);
      const found: Hit[] = [];
      let [left, last] = [letters, undefined as Omit<Cursor, "newest"> | undefined];
      let isAll = true;
      for (const one of all) {
        const hit = await about(one.key, one.span, one.more);
        if (hit === undefined) continue;
        left -= JSON.stringify(hit).length + 1;
        if (left < 0 && found.length > 0) { isAll = false; break; }
        found.push(hit);
        last = one;
      }
      return { found, ...(unreadable && { unreadable }), next: isAll || last === undefined ? null : `stood ${nameOf(words)} ${String(newest)} ${String(last.last)} ${last.key}` };
    },
  };
}
