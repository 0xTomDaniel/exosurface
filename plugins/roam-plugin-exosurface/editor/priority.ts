// The priority of a line on the page: what the handle's menu offers of it, the tag at the line's end and its menu, the marker a
// person types for it, and a list sorted by it. A tag that changes moves nothing.
import type { BlockMenu, MenuBlock, MenuItem, MenuPage, MenuPart } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { isColumns } from "./moving-ahead.ts";
import { isSameKind } from "./turning.ts";
import { type Edit, PICKS } from "./writing.ts";

type Priority = NonNullable<MenuBlock["priority"]>;
const NAMES: Readonly<Record<Priority, string>> = { high: "High", medium: "Medium", low: "Low" };
const PRIORITIES = ["high", "medium", "low"] as const;
const rankOf = ({ priority }: MenuBlock) => (priority ? { high: 0, medium: 1, low: 3 }[priority] : 2);

const choices = (ref: Ref, act: MenuPage["act"]): readonly MenuItem[] =>
  [...PRIORITIES, null].map((priority) => ({ name: priority ? NAMES[priority] : "No priority", run: () => { act([{ do: "priority", ref, priority }]); } }));

export const priorityItems: MenuPart = (block, { blocks, act }) => {
  // Columns have no line for a tag.
  if (isColumns(block)) return [];
  const { ref } = block;
  const { lines } = runOf(blocks(), ref);
  return [
    { name: "Priority…", menu: () => ({ title: "Or type !high, !medium or !low", items: choices(ref, act) }) },
    ...(lines.length > 1 && lines.some(({ priority }) => priority) ? [{ name: "Sort list by priority", run: () => {
      const edits = sorted(blocks(), ref);
      if (edits.length > 0) act(edits);
    } }] : []),
  ];
};

/** The lines beside each other of the same entry of the slash list as `ref`, it among them, and what stands behind them. One of a kept group is in none: it moves with its group alone. */
function runOf(blocks: readonly MenuBlock[], ref: Ref): { readonly lines: readonly MenuBlock[]; readonly behind: Ref | null } {
  const block = blocks.find((one) => one.ref === ref);
  const kind = block && PICKS.find((pick) => isSameKind(block, pick.block));
  if (block === undefined || kind === undefined) return { lines: [], behind: null };
  const siblings = blocks.filter(({ parent }) => parent === block.parent);
  const isIn = (one: MenuBlock | undefined) => one !== undefined && isSameKind(one, kind.block) && one.keep?.group === undefined;
  if (!isIn(block)) return { lines: [], behind: null };
  let from = siblings.indexOf(block);
  let to = from + 1;
  while (isIn(siblings[from - 1])) from--;
  while (isIn(siblings[to])) to++;
  return { lines: siblings.slice(from, to), behind: siblings[to]?.ref ?? null };
}
/** The moves that sort the run of `ref`; lines of one priority stay in their order, and one that is in its place is not moved. */
function sorted(blocks: readonly MenuBlock[], ref: Ref): readonly Edit[] {
  const { lines, behind } = runOf(blocks, ref);
  const order = lines.toSorted((one, other) => rankOf(one) - rankOf(other));
  // The last first: what each goes before has its place by then.
  return order.flatMap((line, n): Edit[] => (line === lines[n] ? [] : [{ do: "move", ref: line.ref, parent: line.parent, before: order[n + 1]?.ref ?? behind }])).reverse();
}

const TYPED = /(^|\s)!(high|medium|low)(?=\s|$)/i;
export interface TypedPriority {
  /** Where the marker stands in the words. */
  readonly from: number;
  readonly to: number;
  /** Takes it out, whatever others type elsewhere in the line meanwhile. */
  readonly words: Edit;
  readonly tag: Edit;
  /** Where the cursor is then. */
  readonly at: number;
}
/** The marker of a priority in the words of a line; `at`: the cursor's letter. */
export function typedPriority(ref: Ref, words: string, at: number): TypedPriority | undefined {
  const found = TYPED.exec(words);
  const priority = PRIORITIES.find((one) => one === found?.[2]?.toLowerCase());
  if (!found || priority === undefined) return undefined;
  const from = found.index;
  let to = from + found[0].length;
  if (from === 0) while (/\s/.test(words.charAt(to))) to++;
  // Words that the text has once.
  let [start, end] = [from, to];
  while (words.indexOf(words.slice(start, end)) !== words.lastIndexOf(words.slice(start, end))) if (end < words.length) end++; else start--;
  return {
    from, to, at: at <= from ? at : Math.max(from, at - (to - from)),
    words: { do: "text", ref, old: words.slice(start, end), new: words.slice(start, from) + words.slice(to, end) },
    tag: { do: "priority", ref, priority },
  };
}

type Frame = HTMLElement & { readonly p?: { readonly rule: HTMLElement; readonly t: HTMLElement } };
export interface PriorityTags {
  /** A block has a new frame. */
  framed(ref: Ref, frame: Frame): void;
  /** The blocks were just drawn. */
  drawn(): void;
}
interface PriorityTagsOptions extends Pick<MenuPage, "blocks" | "act"> {
  /** The menu a tag opens. */
  readonly menu: BlockMenu;
  /** Whether this person may change the surface now. */
  readonly mayChange: () => boolean;
}
let named = 0;
/** The tag at the end of each line with a priority; a press opens its menu. */
export function openPriorityTags({ menu, blocks, act, mayChange }: PriorityTagsOptions): PriorityTags {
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
    tag.textContent = NAMES[priority];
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
      tag.addEventListener("click", () => { menu.open(tag, { title: "Priority", items: choices(ref, act) }); });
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
