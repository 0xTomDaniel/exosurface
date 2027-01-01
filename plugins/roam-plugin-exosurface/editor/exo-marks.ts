// What Exo did in its latest round, as the surface shows it: which block carries which mark, what it said before, where a
// removed one stood, and the summary above the first. Made anew each time from the document's record of that round and the
// blocks as they stand now, so nothing of it is kept here. It draws nothing and has no clock.
import type { BlockBody, FieldValue, Ref } from "./blocks.ts";
import type { Beside } from "./surface-drawing.tsx";
import { withoutMarks } from "./word-marks.ts";

/** What stands in a block: its type, its value and the words of each of its texts, by slot. */
export interface State {
  readonly type: string;
  readonly value: Readonly<Record<string, unknown>>;
  readonly words: Readonly<Record<string, string>>;
  readonly parent: Ref | null;
  readonly priority?: "high" | "medium" | "low";
  /** What of it is kept. */
  readonly keep?: "words" | "value";
}
/** One block that Exo's latest round changed, as the document records it. What was taken back whole is not among them. */
export interface RoundBlock {
  readonly ref: Ref;
  /** As it was before the round; null: the round added it. */
  readonly before: State | null;
  /** As the round left it; null: the round removed it, with all that was in it. */
  readonly after: State | null;
  readonly moved: boolean;
  /** Exo's reason for what it says now or for its removal, and for its move, when it gave one. */
  readonly why?: string | undefined;
  readonly whyMoved?: string | undefined;
  /** Of a removed one: where it would stand now. `before` null is the last place in `parent`. */
  readonly place: { readonly parent: Ref | null; readonly before: Ref | null } | null;
}
export type Standing = State & { readonly ref: Ref };

export interface Mark {
  /** `marked`: its priority or its Keep alone. */
  readonly what: "added" | "changed" | "moved" | "marked";
  /** Also of a changed one. */
  readonly moved: boolean;
  /** What it said before, in one line; null: that is not what changed. */
  readonly was: string | null;
  /** What was done to its priority and its Keep, in words; none: nothing. */
  readonly marks?: readonly string[];
  /** Why, in Exo's words. */
  readonly why?: string | undefined;
  /** The blocks whose changes are taken back with this mark: a heading's section moves with it, a table shows for its rows. None: someone set it since, and it goes only by its own button. */
  readonly covers: readonly Ref[];
}
type PlaceOf<T> = T extends unknown ? Omit<T, "element"> : never;
/** Beside which block something of the marks stands. */
export type Place = PlaceOf<Beside>;
export interface Marks {
  readonly on: ReadonlyMap<Ref, Mark>;
  /** The blocks with the edge of a mark, also those that a heading's mark speaks for. */
  readonly lit: ReadonlySet<Ref>;
  /** The blocks that hold something the round did not add, or that someone changed since. A table's rows and a choice's options are theirs to speak for. */
  readonly mixed: ReadonlySet<Ref>;
  /** The blocks Exo removed, in the round's order. */
  readonly gone: readonly { readonly ref: Ref; readonly words: string; readonly why?: string | undefined; readonly at: Place }[];
  /** null: the round did one thing, which says so itself. Drawn before a faint line at the same place. */
  readonly summary: { readonly words: string; readonly at: Place } | null;
}

const EMPTY = "Empty block";

function numberSaid({ number, unit, as }: { readonly number: number; readonly unit: string; readonly as?: string }): string {
  return as ?? (unit === "$" ? `$${String(number)}` : `${String(number)}${unit === "" || unit === "%" ? "" : " "}${unit}`);
}
function fieldSaid(value: FieldValue): string {
  if ("words" in value) return value.words;
  if ("time" in value) return value.time;
  return "state" in value ? value.state : numberSaid(value);
}
/** A block in one line, its value with its words. "" when there is nothing to read. */
export function lineOf({ type, value, words: marked }: Pick<State, "type" | "value" | "words">): string {
  const words = Object.fromEntries(Object.entries(marked).map(([slot, said]) => [slot, withoutMarks(said)]));
  const own = words[""] ?? "";
  // Cast: the document lets no block in that does not fit its kind.
  const body = { type, value } as unknown as BlockBody;
  const parts = (): readonly string[] => {
    if (body.type === "text") return [body.value.as === "callout" && words["title"] ? `${words["title"]}:` : "", own];
    if (body.type === "item") return [own, ...Object.entries(words).flatMap(([slot, said]) => (slot === "" ? [] : [said])), ...Object.values(body.value.fields).map(fieldSaid)];
    if (body.type !== "input") return [own];
    const has = body.value;
    switch (has.holds) {
      case "time": return [has.value, own];
      case "number": return [own, has.value === null ? "" : numberSaid({ ...has, number: has.value })];
      case "check": return [own, has.value ? "(done)" : "(to do)"];
      case "words": return [own, marked["value"] ?? ""];
      default: return [own];
    }
  };
  return parts().filter((part) => part.trim() !== "").join(" ");
}
const isBlank = ({ type, words }: State) => type === "text" && Object.values(words).every((said) => said.trim() === "");

/** Whatever the order of the names in it. */
function same(one: unknown, other: unknown): boolean {
  if (typeof one !== "object" || typeof other !== "object" || one === null || other === null) return one === other;
  const [mine, theirs] = [Object.entries(one), new Map(Object.entries(other))];
  return Array.isArray(one) === Array.isArray(other) && mine.length === theirs.size && mine.every(([name, value]) => theirs.has(name) && same(value, theirs.get(name)));
}
export const sameContents = (one: State, other: State) => one.type === other.type && same(one.value, other.value) && same(one.words, other.words);

/** What Exo did to the priority and the Keep of a block, in words. */
const marksSaid = (before: State, after: State): readonly string[] => {
  const { priority, keep } = after;
  return [
    ...(priority === before.priority ? [] : [priority === undefined ? "took its priority away" : `set its priority to ${priority}`]),
    ...(keep === before.keep ? [] : [keep === undefined ? "stopped keeping it" : "kept it"]),
  ];
};

/** How many blocks in all, after what was done to them. */
const blocksSaid = (many: number) => (many === 1 ? "block" : "blocks");
/** What was done to all that is marked, in one word and a number: "changed" unless it is the priority or the Keep of each and no more. */
export function allSaid({ on, gone }: Pick<Marks, "on" | "gone">): string {
  const many = Math.max(1, on.size + gone.length);
  const isMarked = on.size > 0 && gone.length === 0 && [...on.values()].every(({ what }) => what === "marked");
  return `${isMarked ? "marked" : "changed"} ${String(many)} ${blocksSaid(many)}`;
}

const levelOf = ({ type, value }: State): number => (type === "text" && value["as"] === "heading" ? Number(value["level"]) : Infinity);
/** Drawn by the block they are in: they have no line to carry a mark. */
const PARTS: readonly string[] = ["item", "option", "tab"];
/** Columns, and a column without a title: they have no line either. */
const isLayout = ({ type, value, words }: State) => type === "group" && (value["as"] === "columns" || (value["as"] === "stack" && (words[""] ?? "") === ""));

const because = (why: string | undefined) => (why === undefined ? {} : { why });

/** The marks of `round` on `blocks`, which are all that stand on the surface now, in reading order. `sums`: they have a summary also where the round did one thing. */
export function marksOf(round: readonly RoundBlock[], blocks: readonly Standing[], sums = false): Marks {
  const now = new Map(blocks.map((block, at) => [block.ref, { ...block, at }]));
  const outOf = (ref: Ref | null): Ref | null => (ref === null ? null : (now.get(ref)?.parent ?? null));

  /** What still stands of the round: a block whose contents someone changed since is theirs, but it was moved all the same, and its priority and its Keep were set. */
  const standing = new Map<Ref, Omit<Mark, "covers"> & { readonly before: State | null }>();
  for (const { ref, before, after, moved, why, whyMoved } of round) {
    const block = now.get(ref);
    if (block === undefined || after === null || isLayout(block)) continue;
    const isExos = sameContents(after, block);
    if (before === null) {
      if (isExos) standing.set(ref, { what: "added", moved: false, was: null, before });
      continue;
    }
    const marks = marksSaid(before, after);
    const isMarked = marks.length > 0;
    const isAsBefore = sameContents(before, after);
    if (isExos && !isAsBefore) standing.set(ref, { what: "changed", moved, was: lineOf(before) || EMPTY, ...(isMarked && { marks }), ...because(why), before });
    // Where Exo had changed the contents too, `why` is of those, which are not its own any more: then the marks have none.
    else if (moved || isMarked) standing.set(ref, { what: moved ? "moved" : "marked", moved, was: null, ...(isMarked && { marks }), ...because(moved ? whyMoved : isAsBefore ? why : undefined), before });
  }

  const mixed = new Set<Ref>();
  for (const block of blocks) {
    if (isLayout(block) || standing.get(block.ref)?.what === "added") continue;
    const own = outOf(block.ref);
    for (let up = ["item", "option"].includes(block.type) ? outOf(own) : own; up !== null; up = outOf(up)) mixed.add(up);
  }

  const made = new Set(round.filter(({ before }) => before === null).map(({ ref }) => ref));
  const on = new Map<Ref, Mark>();
  const lit = new Set<Ref>();
  const spokenFor = new Set<Ref>();
  for (const { ref } of blocks) {
    const mark = standing.get(ref);
    if (mark === undefined || spokenFor.has(ref)) continue;
    let holder = ref;
    for (let up: Ref | null = ref; up !== null && PARTS.includes(now.get(holder)?.type ?? ""); up = outOf(up)) holder = outOf(up) ?? holder;
    if (holder !== ref) {
      const its = on.get(holder);
      if (its?.what === "added") continue;
      // Exo added it whole and someone set it since, as by picking an option: without its parts it would be nothing.
      if (made.has(holder)) {
        on.set(holder, { what: "added", moved: false, was: null, covers: [] });
        lit.add(holder);
        continue;
      }
      const was = [its?.was, mark.what === "changed" ? mark.was : null].filter((one) => one != null).join(" · ");
      const why = [...new Set([its?.why, mark.why].filter((one) => one !== undefined))].join(" · ");
      on.set(holder, { what: "changed", moved: its?.moved ?? false, was: was === "" ? null : was, ...because(why || undefined), covers: [...(its?.covers ?? []), ref] });
      lit.add(holder);
      continue;
    }
    const section: Ref[] = [];
    const block = now.get(ref);
    if (mark.moved && block !== undefined && levelOf(block) < Infinity)
      for (const one of blocks.slice(block.at + 1).filter(({ parent }) => parent === block.parent)) {
        if (levelOf(one) <= levelOf(block)) break;
        if (standing.get(one.ref)?.what === "moved") section.push(one.ref);
      }
    const { what, moved, was, marks, why } = mark;
    on.set(ref, { what, moved, was, ...(marks && { marks }), ...because(why), covers: [ref, ...section] });
    for (const one of [ref, ...section]) {
      lit.add(one);
      spokenFor.add(one);
    }
  }

  const placeOf = ({ parent, before }: NonNullable<RoundBlock["place"]>): Place => {
    if (before !== null && now.has(before)) return { before };
    const inside = parent !== null && now.has(parent) ? parent : null;
    const last = blocks.findLast((block) => block.parent === inside);
    return last ? { after: last.ref } : { in: inside };
  };
  const gone = round.flatMap(({ ref, before, after, place, why }) =>
    after !== null || before === null || place === null || now.has(ref) || isBlank(before) || isLayout(before) ? [] : [{ ref, words: lineOf(before) || EMPTY, ...because(why), at: placeOf(place) }]);

  return { on, lit, mixed, gone, summary: on.size + gone.length > (sums ? 0 : 1) ? summaryOf() : null };

  function summaryOf(): Marks["summary"] {
    const count = (what: Mark["what"]) => [...on.values()].filter((mark) => mark.what === what).length;
    const parts = ([["added", count("added")], ["changed", count("changed")], ["moved", count("moved")], ["marked", count("marked")], ["removed", gone.length]] as const).flatMap(([did, many]) => (many === 0 ? [] : [`${did} ${String(many)}`]));
    const last = parts.pop() ?? "";
    /** The one in the page's own column that a block stands in. */
    const row = (ref: Ref): Ref => {
      const up = outOf(ref);
      return up === null ? ref : row(up);
    };
    const orderOf = (at: Place) => {
      if ("before" in at) return (now.get(at.before)?.at ?? 0) - 0.5;
      const ref = "after" in at ? at.after : at.in;
      return ref === null ? 0 : (now.get(ref)?.at ?? 0) + 0.5;
    };
    const places: Place[] = [...[...on.keys()].map((ref): Place => ({ before: ref })), ...gone.map(({ at }) => at)];
    const first = places.reduce((one, other) => (orderOf(other) < orderOf(one) ? other : one));
    const named = "before" in first ? first.before : "after" in first ? first.after : first.in;
    const at: Place = named === null ? first : outOf(named) === null && "after" in first ? first : { before: row(named) };
    return { words: `${parts.length > 0 ? `${parts.join(", ")} and ` : ""}${last} ${blocksSaid(on.size + gone.length)}`, at };
  }
}
