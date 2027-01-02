// Several blocks chosen, for a menu that is about all of them: by Shift and a press on a second handle, Shift and an arrow on a
// handle with the focus, taps after "Select more", a drag of the mouse over them (dragging-over.ts), or words selected over several
// lines, which touch them (dragging-words.ts): then the margin alone shows them, and the words are the browser's. They always stand next to
// each other in one place. A press elsewhere or Escape ends it, but not at Exo's circle and its field, where what is asked may be
// about them.
import { type MenuBlock, type MenuItem, openBlockMenu } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { openDragOver } from "./dragging-over.ts";
import { type DragWords, type DragWordsOptions, openDragWords } from "./dragging-words.ts";
import { isColumns } from "./moving-ahead.ts";
import { whileSeen } from "./seen.ts";

export interface SeveralOptions {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** What scrolls around it; null: the window. */
  readonly scroller: HTMLElement | null;
  /** The blocks' drawn frames, those of columns too. */
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
  /** The surface as shown now, in reading order. */
  readonly blocks: () => readonly MenuBlock[];
  readonly mayChange: () => boolean;
  /** What the menu has for the chosen blocks, in reading order. */
  readonly offered: (chosen: readonly MenuBlock[]) => readonly MenuItem[];
  /** The person takes out the words selected over several lines, as `DragWordsOptions` has it. */
  readonly takeOut: DragWordsOptions["takeOut"];
  /** Ends with the page. */
  readonly signal: AbortSignal;
}
export interface Several {
  /** Chooses `ref`; from now on a tap on another handle chooses all up to it. */
  start(ref: Ref): void;
  /** Chooses the blocks from one to the other, as they were before an item of their menu ended it. */
  choose(one: Ref, other: Ref): void;
  /** Chooses the blocks that the mouse is dragged over from this press on; none while it goes no further than a slip of the hand. */
  drag(event: PointerEvent): void;
  /** A press of the mouse in a line's words: once its drag leaves that line it selects words, and the blocks they touch are chosen. */
  dragWords(event: PointerEvent): void;
  /** Whether words of several lines are selected, and the blocks chosen by them. */
  hasWords(): boolean;
  /** The selected part of each of their texts. */
  wordParts: DragWords["parts"];
  /** Selects no words any more; the blocks stay chosen. */
  endWords(): void;
  /** The chosen blocks, in reading order; empty: none is chosen. */
  chosen(): readonly Ref[];
  /** Chooses none. */
  end(): void;
  /** The blocks were just drawn. */
  drawn(): void;
}

/** A block's place: among those beside it, itself too, in reading order. */
interface Place {
  readonly block: MenuBlock;
  readonly beside: readonly MenuBlock[];
  readonly at: number;
}
/** Blocks beside each other, from one place to another. */
interface Run {
  readonly beside: readonly MenuBlock[];
  readonly from: number;
  readonly to: number;
}
function placesOf(blocks: readonly MenuBlock[]): ReadonlyMap<Ref, Place> {
  const held = new Map<Ref | null, MenuBlock[]>();
  const places = new Map<Ref, Place>();
  for (const block of blocks) {
    const beside = held.get(block.parent) ?? [];
    held.set(block.parent, beside);
    places.set(block.ref, { block, beside, at: beside.push(block) - 1 });
  }
  return places;
}

/** The blocks beside each other from the place of one to that of the other. One that stands deeper counts as what it stands in. */
function between(places: ReadonlyMap<Ref, Place>, one: Ref, other: Ref): Run | undefined {
  const up = (ref: Ref) => {
    const way: Place[] = [];
    for (let place = places.get(ref); place; place = place.block.parent === null ? undefined : places.get(place.block.parent)) way.unshift(place);
    return way;
  };
  const [first, second] = [up(one), up(other)];
  // The first place where their ways part; one that holds the other is chosen whole.
  let depth = 0;
  while (depth < Math.min(first.length, second.length) - 1 && first[depth] === second[depth]) depth++;
  const [from, to] = [first[depth], second[depth]];
  return from && to && { beside: from.beside, from: Math.min(from.at, to.at), to: Math.max(from.at, to.at) };
}
const blocksIn = (run: Run | undefined): readonly MenuBlock[] => run?.beside.slice(run.from, run.to + 1) ?? [];
/** Those of the one that are not in the other, of the same blocks: no others are looked at. */
const only = ({ beside, from, to }: Run, other: Run): readonly MenuBlock[] => [...beside.slice(from, Math.min(to + 1, other.from)), ...beside.slice(Math.max(from, other.to + 1), to + 1)];

export function openSeveral({ box, scroller, frames, blocks, mayChange, offered, takeOut, signal }: SeveralOptions): Several {
  const menu = openBlockMenu(box, signal);
  const told = document.createElement("div");
  told.className = "vh";
  told.setAttribute("role", "status");
  /** Where a choice starts: the handle pressed or focused last, until the person goes elsewhere. */
  let from: Ref | undefined;
  /** Where it ends; undefined: none is chosen. */
  let to: Ref | undefined;
  let isTapping = false;
  let chosen: Run | undefined;
  let read: { readonly blocks: readonly MenuBlock[]; readonly places: ReadonlyMap<Ref, Place> } | undefined;
  /** Where each block stands: read once for the surface as it is shown. */
  const places = () => {
    const now = blocks();
    if (read?.blocks !== now) read = { blocks: now, places: placesOf(now) };
    return read.places;
  };

  const mark = (those: readonly MenuBlock[], is: boolean) => { for (const { ref } of those) frames.get(ref)?.classList.toggle("chosen", is); };
  /** `isDrawn`: the blocks were drawn anew, and some may have new frames. */
  const draw = (isDrawn = false) => {
    const was = chosen;
    chosen = from !== undefined && to !== undefined && mayChange() ? between(places(), from, to) : undefined;
    let isSame: boolean;
    if (!isDrawn && was && chosen?.beside === was.beside) {
      isSame = was.from === chosen.from && was.to === chosen.to;
      mark(only(was, chosen), false);
      mark(only(chosen, was), true);
    } else {
      const [before, now] = [blocksIn(was), blocksIn(chosen)];
      const refs = new Set(now.map(({ ref }) => ref));
      isSame = before.length === now.length && before.every(({ ref }, n) => ref === now[n]?.ref);
      mark(before.filter(({ ref }) => !refs.has(ref)), false);
      mark(now, true);
    }
    // It is about those that were chosen when it opened.
    if (!isSame) menu.close();
    if (chosen === undefined) {
      to = undefined;
      isTapping = false;
    }
    const say = chosen === undefined ? "" : `${String(chosen.to - chosen.from + 1)} selected`;
    if (told.textContent !== say) told.textContent = say;
    if (!told.isConnected) box.after(told);
  };
  const choose = (one: Ref, other: Ref) => {
    words.end();
    [from, to] = [one, other];
    draw();
  };
  const none = () => {
    if (to === undefined) return;
    from = to = undefined;
    menu.close();
    draw();
  };
  /** The nearest block that way which is no set of columns and no column: words selected in a title touch what stands there. */
  const lineBy = (ref: Ref, step: 1 | -1): Ref => {
    const isPlace = (one: MenuBlock | undefined) => one !== undefined && (isColumns(one) || isColumns(places().get(one.parent ?? "")?.block ?? one));
    if (!isPlace(places().get(ref)?.block)) return ref;
    const all = blocks();
    let at = all.findIndex((one) => one.ref === ref);
    while (isPlace(all[at])) at += step;
    return all[at]?.ref ?? ref;
  };
  const words = openDragWords({
    box, none, takeOut, signal,
    isBlock: (ref) => places().has(ref),
    choose(one, other) {
      const first = lineBy(one, 1), last = lineBy(other, -1), now = places(), refs = [...now.keys()];
      // From title to title, with no line between.
      if (refs.indexOf(first) > refs.indexOf(last)) {
        none();
        return;
      }
      // Out of one column into another: the set of them, as one.
      const run = between(now, first, last);
      const set = run && run.from !== run.to ? places().get(run.beside[run.from]?.parent ?? "")?.block : undefined;
      [from, to] = set && isColumns(set) ? [set.ref, set.ref] : [first, last];
      draw();
    },
  });
  const end = () => {
    words.end();
    none();
  };
  /** The item, which ends the choice when it does something, as do those of the menu that it opens. */
  const ending = (item: MenuItem): MenuItem => ("run" in item ? { ...item, run: () => { end(); item.run(); } } : { ...item, menu: () => {
    const its = item.menu();
    return { ...its, items: its.items.map(ending) };
  } });
  const handleAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>(".hd") : null);
  /** The handle of a set of columns stands in an element of its own above them, that of a table's row in its first cell. */
  const refOf = (handle: HTMLElement): Ref | undefined => {
    const holder = handle.closest<HTMLElement>(".b, .over");
    return holder?.dataset["id"] ?? (holder?.nextElementSibling as HTMLElement | null)?.dataset["id"];
  };
  /** In a menu, or at Exo's circle and its field (asking.tsx): what the person does there leaves the choice as it is. */
  const isBeside = (target: EventTarget | null) => target instanceof Element && target.closest(".menu, .asking") !== null;
  const isChosen = (ref: Ref) => {
    const place = places().get(ref);
    return place !== undefined && place.beside === chosen?.beside && place.at >= chosen.from && place.at <= chosen.to;
  };
  const isOurs = (ref: Ref, { shiftKey }: MouseEvent) => shiftKey || isTapping || (to !== undefined && isChosen(ref));

  // Before the handle hears it, which would drag the block or open its own menu. One that is chosen it drags with the others.
  box.addEventListener("pointerdown", (event) => {
    const handle = handleAt(event.target);
    const ref = handle && refOf(handle);
    if (!ref || event.button !== 0 || !mayChange()) return;
    if (!isOurs(ref, event)) {
      end();
      from = ref;
      return;
    }
    if (!event.shiftKey && isChosen(ref)) return;
    // The cursor stays in the line it is in.
    event.preventDefault();
    event.stopPropagation();
  }, { capture: true, signal });
  box.addEventListener("click", (event) => {
    const handle = handleAt(event.target);
    const ref = handle && refOf(handle);
    if (!ref || !mayChange() || !isOurs(ref, event)) return;
    event.stopPropagation();
    // A pointer's press on a chosen one is told by its end, as on any other: after a finger's drag the browser makes no click of the next.
    if (!event.shiftKey && event.detail > 0 && isChosen(ref)) return;
    if (!event.shiftKey && isChosen(ref)) menu.open(handle, { title: told.textContent, items: offered(blocksIn(chosen)).map(ending) });
    else choose(from ?? ref, ref);
  }, { capture: true, signal });
  box.addEventListener("keydown", (event) => {
    const handle = handleAt(event.target);
    const ref = handle && refOf(handle);
    if (!ref || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key) || !mayChange()) return;
    event.preventDefault();
    event.stopPropagation();
    const [start, last] = to === undefined || from === undefined ? [ref, ref] : [from, to];
    const place = places().get(last);
    const next = place?.beside[place.at + (event.key === "ArrowUp" ? -1 : 1)];
    choose(start, next?.ref ?? last);
    const now = next && frames.get(next.ref);
    (now?.querySelector<HTMLElement>(":scope > .hd, :scope > td > .hd") ?? now?.previousElementSibling?.querySelector<HTMLElement>(":scope > .hd"))?.focus();
  }, { capture: true, signal });
  box.addEventListener("focusin", ({ target }) => {
    if (handleAt(target)) {
      // The handle of the end has the focus while the choice grows.
      if (to === undefined) from = refOf(target as HTMLElement);
      return;
    }
    end();
    from = undefined;
  }, { signal });
  document.addEventListener("pointerdown", ({ target, button, ctrlKey }) => {
    // The browser's own menu, which copies the words.
    if (words.has() && (button !== 0 || ctrlKey)) return;
    if (!handleAt(target) && !isBeside(target)) end();
  }, { capture: true, signal });
  // Its keys do not reach the menu from Exo's field, where Ctrl or Cmd with J leads from it.
  document.addEventListener("focusin", ({ target }) => { if (target instanceof Element && target.closest(".asking")) menu.close(); }, { signal });
  document.addEventListener("keydown", whileSeen(() => box, (event: KeyboardEvent) => {
    if (event.key !== "Escape" || to === undefined || isBeside(event.target)) return;
    event.preventDefault();
    end();
  }), { signal });
  const over = openDragOver({ box, scroller, frames, blocks, choose, none: end });
  signal.addEventListener("abort", () => {
    over.cancel();
    told.remove();
  });
  return {
    start(ref) {
      isTapping = true;
      choose(ref, ref);
    },
    choose,
    drag(event) { if (mayChange()) over.begin(event); },
    dragWords(event) { if (mayChange()) words.begin(event); },
    hasWords: () => words.has(),
    wordParts: () => words.parts(),
    endWords() { words.end(); },
    chosen: () => blocksIn(chosen).map(({ ref }) => ref),
    end() {
      over.cancel();
      end();
    },
    drawn() {
      if (!mayChange()) {
        over.cancel();
        words.cancel();
      }
      draw(true);
      over.redrawn();
    },
  };
}
