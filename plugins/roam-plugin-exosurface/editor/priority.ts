// The priority of a line on the page: what the handle's menu offers of it, the tag at the line's end and its menu, the marker a
// person types for it, and a list sorted by it. A tag that changes moves nothing.
import type { BlockMenu, MenuBlock, MenuItem, MenuPage, MenuPart, SeveralPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { isColumns, sectionEndAt } from "./moving-ahead.ts";
import { isSameKind } from "./turning.ts";
import { editOf } from "./typed.ts";
import type { Edit } from "./writing.ts";

type Priority = NonNullable<MenuBlock["priority"]>;
const NAMES: Readonly<Record<Priority, string>> = { high: "High", medium: "Medium", low: "Low" };
const PRIORITIES = ["high", "medium", "low"] as const;
const rankOf = ({ priority }: MenuBlock) => (priority ? { high: 0, medium: 1, low: 3 }[priority] : 2);

/** `seen`: the revision on which the menu opened. What Exo changed under it is not seen. */
const choices = (refs: readonly Ref[], act: MenuPage["act"], seen: number): readonly MenuItem[] =>
  [...PRIORITIES, null].map((priority) => ({ name: priority ? NAMES[priority] : "No priority", run: () => { act(refs.map((ref) => ({ do: "priority", ref, priority, seen }))); } }));

export const priorityItems: MenuPart = (block, { blocks, act, revision }) => {
  // Columns have no line for a tag.
  if (isColumns(block)) return [];
  const { ref } = block;
  const seen = revision();
  const { lines } = runOf(blocks(), ref);
  return [
    { name: "Priority…", menu: () => ({ title: "Or type !high, !medium or !low", items: choices([ref], act, seen) }) },
    ...(lines.length > 1 && lines.some(({ priority }) => priority) ? [{ name: "Sort list by priority", run: () => {
      const edits = sorted(blocks(), ref);
      if (edits.length > 0) act(edits);
    } }] : []),
  ];
};

/** Of several blocks, one priority for all: not with columns among them. */
export const prioritySeveral: SeveralPart = (chosen, { act, revision }) => {
  if (chosen.some(isColumns)) return [];
  const seen = revision();
  return [{ name: "Priority…", menu: () => ({ title: "Priority", items: choices(chosen.map(({ ref }) => ref), act, seen) }) }];
};

/** The lines beside each other of the same kind as `ref`, it among them, and what stands behind them and the section of the last. One of a kept group is in none: it moves with its group alone. */
function runOf(blocks: readonly MenuBlock[], ref: Ref): { readonly lines: readonly MenuBlock[]; readonly behind: Ref | null } {
  const block = blocks.find((one) => one.ref === ref);
  if (block === undefined) return { lines: [], behind: null };
  const siblings = blocks.filter(({ parent }) => parent === block.parent);
  const isIn = (one: MenuBlock | undefined) => one !== undefined && isSameKind(one, block) && one.keep?.group === undefined;
  if (!isIn(block)) return { lines: [], behind: null };
  let from = siblings.indexOf(block);
  let to = from + 1;
  while (isIn(siblings[from - 1])) from--;
  while (isIn(siblings[to])) to++;
  return { lines: siblings.slice(from, to), behind: siblings[sectionEndAt(siblings, to - 1)]?.ref ?? null };
}
/** The moves that sort the run of `ref`; lines of one priority stay in their order, and one that is in its place is not moved. */
function sorted(blocks: readonly MenuBlock[], ref: Ref): readonly Edit[] {
  const { lines, behind } = runOf(blocks, ref);
  const order = lines.toSorted((one, other) => rankOf(one) - rankOf(other));
  // The last first: what each goes before has its place by then.
  return order.flatMap((line, n): Edit[] => (line === lines[n] ? [] : [{ do: "move", ref: line.ref, parent: line.parent, before: order[n + 1]?.ref ?? behind }])).reverse();
}

/** A marker that a person typed: where it stands in the words of its line, as they were then. */
export interface Marker {
  readonly from: number;
  readonly to: number;
  readonly words: string;
  /** The revision they typed it on. */
  readonly seen?: number;
}
/** The marker whose last letter is in `typed`, the letters that the person just typed before letter `at` of `words`. */
export function markerTyped(words: string, at: number, typed: string): Marker | undefined {
  const [, marker = "", behind = ""] = /(?:^|\s)(!(?:high|medium|low))(\s*)$/i.exec(words.slice(0, at)) ?? [];
  if (marker === "" || behind.length >= typed.length) return undefined;
  const to = at - behind.length;
  return { from: to - marker.length, to, words };
}
/** The same marker in the words as they are `now`; undefined: a letter of it was changed. `caret`: where the cursor is after the person's own change. */
export function markerIn(marker: Marker, now: string, caret?: number): Marker | undefined {
  if (marker.words === now) return marker;
  const { from, to, words } = editOf(marker.words, now, caret);
  if (from >= marker.to) return { ...marker, words: now };
  const longer = words.length - (to - from);
  return to <= marker.from ? { ...marker, from: marker.from + longer, to: marker.to + longer, words: now } : undefined;
}
/** The marker in the second part of its line, which is split into these two; undefined: it is not there. */
export function markerBehind(marker: Marker, first: string, second: string): Marker | undefined {
  const now = markerIn(marker, first + second);
  return now && now.from >= first.length ? { ...now, from: now.from - first.length, to: now.to - first.length, words: second } : undefined;
}
export interface TypedPriority {
  /** Takes it out, whatever others type elsewhere in the line meanwhile. */
  readonly words: Edit;
  readonly tag: Edit;
  /** Where the cursor is then. */
  readonly at: number;
}
/** What makes the marker in the words of a line its tag. `at`: the letter the cursor is at, and then a marker at the end of the words does not count yet: the person may go on. */
export function typedPriority(ref: Ref, words: string, typed: Marker, at?: number): TypedPriority | undefined {
  const marker = markerIn(typed, words);
  if (marker === undefined || /\S/.test(words.charAt(marker.from - 1) + words.charAt(marker.to)) || (at !== undefined && marker.to === words.length)) return undefined;
  const priority = PRIORITIES.find((one) => `!${one}` === words.slice(marker.from, marker.to).toLowerCase());
  if (priority === undefined) return undefined;
  let { from, to } = marker;
  if (from <= 1) {
    from = 0;
    while (/\s/.test(words.charAt(to))) to++;
  } else if (to < words.length) to++; // The space behind it: so an undo puts the letters back in their own places.
  else from--;
  // Words that the text has once.
  let [start, end] = [from, to];
  while (words.indexOf(words.slice(start, end)) !== words.lastIndexOf(words.slice(start, end))) if (end < words.length) end++; else start--;
  return {
    at: at === undefined || at <= from ? (at ?? 0) : Math.max(from, at - (to - from)),
    words: { do: "text", ref, old: words.slice(start, end), new: words.slice(start, from) + words.slice(to, end) },
    tag: { do: "priority", ref, priority, ...(marker.seen !== undefined && { seen: marker.seen }) },
  };
}

type Frame = HTMLElement & { readonly p?: { readonly rule: HTMLElement; readonly t: HTMLElement } };
export interface PriorityTags {
  /** A block has a new frame. */
  framed(ref: Ref, frame: Frame): void;
  /** The blocks were just drawn. */
  drawn(): void;
}
interface PriorityTagsOptions extends Pick<MenuPage, "blocks" | "act" | "revision"> {
  /** The menu a tag opens. */
  readonly menu: BlockMenu;
  /** Whether this person may change the surface now. */
  readonly mayChange: () => boolean;
}
let named = 0;
/** The tag at the end of each line with a priority; a press opens its menu. */
export function openPriorityTags({ menu, blocks, act, revision, mayChange }: PriorityTagsOptions): PriorityTags {
  const tags = new Map<Frame, { readonly ref: Ref; readonly tail: HTMLElement; readonly tag: HTMLButtonElement }>();
  const draw = (frame: Frame, priority: MenuBlock["priority"]) => {
    const one = tags.get(frame);
    if (!one || !frame.p) return;
    const { tail, tag } = one;
    if (!priority) {
      tail.remove();
      return;
    }
    if (!tail.isConnected) frame.p.rule.after(tail);
    // What says that the line is kept stands behind it. The tag itself is not moved: it would lose the focus.
    const before = tail.previousElementSibling;
    if (before && before !== frame.p.rule) tail.after(before);
    tag.className = `pri ${priority}`;
    if (tag.textContent !== NAMES[priority]) tag.textContent = NAMES[priority];
    tag.disabled = !mayChange();
    // Its name has the words of the line, whatever is typed there.
    tag.setAttribute("aria-label", `Priority ${NAMES[priority]}:`);
    frame.p.t.id ||= `${tag.id}-line`;
    tag.setAttribute("aria-labelledby", `${tag.id} ${frame.p.t.id}`);
  };
  return {
    framed(ref, frame) {
      if (!frame.p) return;
      const [tail, tag] = [document.createElement("span"), document.createElement("button")];
      tail.className = "tail";
      tag.type = "button";
      tag.id = `exo-priority-${String(++named)}`;
      tag.setAttribute("aria-haspopup", "menu");
      tag.setAttribute("aria-expanded", "false");
      tag.addEventListener("click", () => { menu.open(tag, { title: "Priority", items: choices([ref], act, revision()) }); });
      tail.append(tag);
      tags.set(frame, { ref, tail, tag });
      draw(frame, blocks().find((block) => block.ref === ref)?.priority);
    },
    drawn() {
      const now = new Map(blocks().map(({ ref, priority }) => [ref, priority]));
      for (const [frame, { ref }] of tags)
        if (frame.isConnected) draw(frame, now.get(ref));
        else tags.delete(frame);
    },
  };
}
