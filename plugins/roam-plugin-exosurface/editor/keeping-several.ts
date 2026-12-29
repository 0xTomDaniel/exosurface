// Several blocks chosen by their handles, for a menu that is about all of them: Shift and a press on a second handle, Shift and an
// arrow on a handle with the focus, or taps after "Select more". They always stand next to each other in one place. A press
// elsewhere or Escape ends it, but not at Exo's circle and its field, where what is asked may be about them.
import { type MenuBlock, type MenuItem, openBlockMenu } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { whileSeen } from "./seen.ts";

export interface SeveralOptions {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** The blocks' drawn frames, those of columns too. */
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
  /** The surface as shown now, in reading order. */
  readonly blocks: () => readonly MenuBlock[];
  readonly mayChange: () => boolean;
  /** What the menu has for the chosen blocks, in reading order. */
  readonly offered: (chosen: readonly MenuBlock[]) => readonly MenuItem[];
  /** Ends with the page. */
  readonly signal: AbortSignal;
}
export interface Several {
  /** Chooses `ref`; from now on a tap on another handle chooses all up to it. */
  start(ref: Ref): void;
  /** Chooses the blocks from one to the other, as they were before an item of their menu ended it. */
  choose(one: Ref, other: Ref): void;
  /** The chosen blocks, in reading order; empty: none is chosen. */
  chosen(): readonly Ref[];
  /** Chooses none. */
  end(): void;
  /** The blocks were just drawn. */
  drawn(): void;
}

/** The blocks beside each other from the place of one to that of the other, in reading order. One that stands deeper counts as what it stands in. */
function between(blocks: readonly MenuBlock[], one: Ref, other: Ref): readonly MenuBlock[] {
  const byRef = new Map(blocks.map((block) => [block.ref, block]));
  const up = (ref: Ref) => {
    const way: MenuBlock[] = [];
    for (let block = byRef.get(ref); block; block = block.parent === null ? undefined : byRef.get(block.parent)) way.unshift(block);
    return way;
  };
  const [first, second] = [up(one), up(other)];
  if (first.length === 0 || second.length === 0) return [];
  // The first place where their ways part; one that holds the other is chosen whole.
  let depth = 0;
  while (depth < Math.min(first.length, second.length) - 1 && first[depth] === second[depth]) depth++;
  const [from, to] = [first[depth], second[depth]];
  const siblings = blocks.filter(({ parent }) => parent === from?.parent);
  const places = [from, to].map((block) => siblings.findIndex((sibling) => sibling === block));
  return siblings.slice(Math.min(...places), Math.max(...places) + 1);
}

export function openSeveral({ box, frames, blocks, mayChange, offered, signal }: SeveralOptions): Several {
  const menu = openBlockMenu(box, signal);
  const told = document.createElement("div");
  told.className = "vh";
  told.setAttribute("role", "status");
  /** Where a choice starts: the handle pressed or focused last, until the person goes elsewhere. */
  let from: Ref | undefined;
  /** Where it ends; undefined: none is chosen. */
  let to: Ref | undefined;
  let isTapping = false;
  let chosen: readonly MenuBlock[] = [];

  const draw = () => {
    const were = chosen;
    chosen = from !== undefined && to !== undefined && mayChange() ? between(blocks(), from, to) : [];
    // It is about those that were chosen when it opened.
    if (were.length !== chosen.length || were.some(({ ref }, n) => ref !== chosen[n]?.ref)) menu.close();
    if (chosen.length === 0) {
      to = undefined;
      isTapping = false;
    }
    const refs = new Set(chosen.map(({ ref }) => ref));
    for (const [ref, frame] of frames) frame.classList.toggle("chosen", refs.has(ref));
    const say = chosen.length === 0 ? "" : `${String(chosen.length)} selected`;
    if (told.textContent !== say) told.textContent = say;
    if (!told.isConnected) box.after(told);
  };
  const choose = (one: Ref, other: Ref) => {
    [from, to] = [one, other];
    draw();
  };
  const end = () => {
    if (to === undefined) return;
    from = to = undefined;
    menu.close();
    draw();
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
  const isChosen = (ref: Ref) => chosen.some((block) => block.ref === ref);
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
    if (!event.shiftKey && isChosen(ref)) menu.open(handle, { title: `${String(chosen.length)} selected`, items: offered(chosen).map(ending) });
    else choose(from ?? ref, ref);
  }, { capture: true, signal });
  box.addEventListener("keydown", (event) => {
    const handle = handleAt(event.target);
    const ref = handle && refOf(handle);
    if (!ref || !event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key) || !mayChange()) return;
    event.preventDefault();
    event.stopPropagation();
    const [start, last] = to === undefined || from === undefined ? [ref, ref] : [from, to];
    const all = blocks();
    const siblings = all.filter(({ parent }) => parent === all.find((block) => block.ref === last)?.parent);
    const next = siblings[siblings.findIndex((block) => block.ref === last) + (event.key === "ArrowUp" ? -1 : 1)];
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
  document.addEventListener("pointerdown", ({ target }) => {
    if (!handleAt(target) && !isBeside(target)) end();
  }, { capture: true, signal });
  // Its keys do not reach the menu from Exo's field, where Ctrl or Cmd with J leads from it.
  document.addEventListener("focusin", ({ target }) => { if (target instanceof Element && target.closest(".asking")) menu.close(); }, { signal });
  document.addEventListener("keydown", whileSeen(() => box, (event: KeyboardEvent) => {
    if (event.key !== "Escape" || to === undefined || isBeside(event.target)) return;
    event.preventDefault();
    end();
  }), { signal });
  signal.addEventListener("abort", () => { told.remove(); });
  return {
    start(ref) {
      isTapping = true;
      choose(ref, ref);
    },
    choose,
    chosen: () => chosen.map(({ ref }) => ref),
    end,
    drawn: draw,
  };
}
