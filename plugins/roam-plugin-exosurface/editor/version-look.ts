// What an old version says beside its lines: what each is now, and what was added since. A line is told when bringing the version back would
// change it, by that very rule (live-back.ts), and no other. Pure: it draws nothing and reads nothing.
import { backEdits } from "../../roam-page-code/built/page-back.js";
import type { Ref } from "./blocks.ts";
import { lineOf } from "./exo-marks.ts";
import { type Blocks, nameOf, onlyIn, type Standing } from "./version-blocks.ts";
import { withoutMarks } from "./word-marks.ts";

/** The surface as it stands, its blocks in reading order. */
export interface Now {
  readonly revision: number;
  readonly blocks: Blocks;
}

/** One block of the version that is different now. */
interface Differs {
  readonly ref: Ref;
  /** What it is now, after "Now:". */
  readonly now: string;
  /** Whether bringing back this one alone does anything: one that only stands elsewhere goes back with the version. */
  readonly alone: boolean;
}
/** What was added since at one place of the version: in `parent`, before the block `before` of it; null is the last place. */
interface Since {
  readonly parent: Ref | null;
  readonly before: Ref | null;
  readonly refs: readonly Ref[];
  readonly names: readonly string[];
}
export interface Look {
  /** In the version's reading order. */
  readonly lines: readonly Differs[];
  readonly since: readonly Since[];
  /** Nothing is different, and nothing was added since. */
  readonly isSame: boolean;
  /** Bringing it back would change something: what is kept stays, so not all that was added since goes. */
  readonly isBringable: boolean;
}

const GONE = "not on the surface";
const ELSEWHERE = "stands elsewhere";
const isHeading = ({ value }: Standing): boolean => value["as"] === "heading";

/** A block without words, by what it is. */
function kindOf({ type, value }: Standing): string {
  const what = [value["as"], value["holds"], value["show"]].find((one) => typeof one === "string") ?? type;
  const names: Readonly<Record<string, string>> = { plain: "an empty line", heading: "an empty heading", bullet: "an empty list item", check: "an empty to-do", divider: "a divider", table: "a table", timeline: "a timeline", tabs: "tabs", columns: "columns", card: "a card", diagram: "a diagram", button: "a button" };
  return names[what] ?? "an empty block";
}
const isTick = ({ value }: Standing): boolean => value["holds"] === "check";
/** What a changed block says now that it did not say then. */
function changedTo(was: Standing, is: Standing): string {
  const isTicked = isTick(is) && isTick(was) && is.value["value"] !== was.value["value"];
  if (isTicked && is.words[""] === was.words[""]) return is.value["value"] === true ? "ticked" : "not ticked";
  // A to-do says its tick only where that is different.
  const said = (one: Standing) => (isTick(one) && !isTicked ? withoutMarks(one.words[""] ?? "") : lineOf(one)).trim();
  if (said(is) !== said(was)) return said(is) || kindOf(is);
  const reworded = Object.entries(is.words).flatMap(([slot, now]) => (now === (was.words[slot] ?? "") ? [] : [[now, was.words[slot] ?? ""] as const]));
  if (reworded.length > 0 && reworded.every(([now, then]) => withoutMarks(now) === withoutMarks(then))) return "the same words, marked differently";
  return is.type === was.type && is.value["as"] === was.value["as"] && is.value["holds"] === was.value["holds"] ? "set differently" : "another kind of block";
}

export function lookAt(version: Blocks, surface: Now): Look {
  const { blocks: now } = surface;
  // Cast: what is read of the surface and of a version is what was saved.
  const told = backEdits(surface as unknown as Parameters<typeof backEdits>[0], version as Parameters<typeof backEdits>[1]);
  const edits = told.ok ? told.edits : [];
  const [moved, changed] = [new Set<Ref>(), new Set<Ref>()];
  for (const edit of edits) {
    if (edit.do === "move") moved.add(edit.ref);
    else if (edit.do === "bringBack" && edit.place === null) changed.add(edit.block.ref);
    else if (edit.do === "text" || edit.do === "value" || edit.do === "turn") changed.add(edit.ref);
  }
  const gone = new Set(onlyIn(version, now));
  const stands = new Map(now.map((block) => [block.ref, block]));
  const lines = version.flatMap((block): Differs[] => {
    const { ref } = block;
    if (gone.has(ref)) return [{ ref, now: GONE, alone: true }];
    const is = stands.get(ref);
    if (is === undefined || !(moved.has(ref) || changed.has(ref))) return [];
    // A heading takes all that stands under it along.
    if (!changed.has(ref)) return [{ ref, now: isHeading(block) ? `this section ${ELSEWHERE}` : ELSEWHERE, alone: false }];
    return [{ ref, now: `${changedTo(block, is)}${moved.has(ref) ? `, and ${ELSEWHERE}` : ""}`, alone: true }];
  });
  const isBringable = !told.ok || edits.length > 0;
  const old = new Set(version.map(({ ref }) => ref));
  return { lines, since: sinceIn(version, now), isSame: !isBringable && now.every(({ ref }) => old.has(ref)), isBringable };
}

/** Where what was added stands among the lines that the version has too. */
function sinceIn(version: Blocks, now: Now["blocks"]): readonly Since[] {
  const old = new Map(version.map((block) => [block.ref, block]));
  const stands = new Map(now.map((block) => [block.ref, block]));
  const places = new Map<string, { parent: Ref | null; before: Ref | null; refs: Ref[]; names: string[] }>();
  for (const ref of onlyIn(now, version)) {
    // What it stands in may be new itself: then it is told where that stands.
    let at = stands.get(ref);
    while (at?.parent != null && !old.has(at.parent)) at = stands.get(at.parent);
    if (at === undefined) continue;
    const { parent } = at;
    const next = now.slice(now.indexOf(at) + 1).find((one) => one.parent === parent && old.get(one.ref)?.parent === parent);
    const place = { parent, before: next?.ref ?? null };
    const key = JSON.stringify(place);
    const its = places.get(key) ?? { ...place, refs: [], names: [] };
    places.set(key, its);
    its.refs.push(ref);
    const block = stands.get(ref);
    its.names.push(nameOf(ref, now) ?? (block === undefined ? "" : kindOf(block)));
  }
  return [...places.values()];
}
