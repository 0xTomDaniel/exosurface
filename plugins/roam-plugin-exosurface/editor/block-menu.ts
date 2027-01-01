// The menu of a block's handle: its frame, the form of what stands in it, and the list of those who put something in it.
// It opens under the button it belongs to; arrows, Enter, Escape or a press. What an item does is its owner's.
import { askItems, askSeveral } from "./asking-blocks.ts";
import type { Ref } from "./blocks.ts";
import { commentItems } from "./comment-places.ts";
import { saidOfAdded } from "./exo-reason.ts";
import { keepItems, keepSeveral, selectItems } from "./keeping.ts";
import { keepAt } from "./list-place.ts";
import { deleteItems, deleteSeveral, moveItems, moveSeveral } from "./moving-items.ts";
import { priorityItems, prioritySeveral } from "./priority.ts";
import type { Shown } from "./surface-copy.ts";
import type { SurfaceBlock, Words } from "./surface-page.ts";
import { duplicateItems, duplicateSeveral, turnItems, turnSeveral } from "./turning.ts";
import type { NotDone, ValueEdit } from "./values.ts";
import type { Edit } from "./writing.ts";

/** One thing the menu offers: what it does once the menu is closed, or the menu that opens in its place. */
export type MenuItem = { readonly name: string } & ({ readonly run: () => void } | { readonly menu: () => Menu });
export interface Menu {
  /** In quiet letters above the items. */
  readonly title?: string;
  readonly items: readonly MenuItem[];
}
/** A block as the menu is asked for it. One that is only here yet has no `keep` and no `priority`. */
export type MenuBlock = SurfaceBlock & Partial<Pick<Shown, "keep" | "priority" | "slots" | "added">>;
/** The page, for what an item does. An item reads it when it runs: the surface may have changed since the menu opened. */
export interface MenuPage {
  /** The surface as shown now, in reading order. */
  readonly blocks: () => readonly MenuBlock[];
  readonly words: Words;
  /** Which revision that is of. */
  readonly revision: () => number;
  /** A ref never used. */
  readonly newRef: () => Ref;
  /** Does `edits` as one act of the person's: shown at once, and taken back with the reason when it is refused. The cursor is then before letter `at` of `caret`, the first without it. */
  readonly act: (edits: readonly (Edit | ValueEdit)[], caret?: Ref, at?: number) => void;
  /** Does `edits`, which move these blocks, as `act` does. Exo hears of it as one move; of moves that `act` does, as a sort, it hears nothing (shared-page T5). */
  readonly move: (refs: readonly Ref[], edits: readonly Edit[], caret?: Ref) => void;
  /** Tells the person why nothing was done. */
  readonly notDone: (why: NotDone) => void;
  /** Opens a new comment on the block. */
  readonly comment: (ref: Ref) => void;
  /** Opens Exo's field for a request about the selected blocks. */
  readonly ask: () => void;
  /** Selects the blocks from one to the other. */
  readonly select: (one: Ref, other: Ref) => void;
  /** Chooses the block; the handles tapped then choose more. */
  readonly selectMore: (ref: Ref) => void;
}
/** What one part of the page offers for a block now; nothing where it would be refused. */
export type MenuPart = (block: MenuBlock, page: MenuPage) => readonly MenuItem[];

/** What the menu holds, from the top. A new part is a line here. */
const PARTS: readonly MenuPart[] = [commentItems, askItems, keepItems, priorityItems, turnItems, duplicateItems, selectItems, moveItems, deleteItems];
export const menuOf = (block: MenuBlock, page: MenuPage): Menu => ({ ...saidOfAdded(block), items: PARTS.flatMap((part) => part(block, page)) });

/** What one part offers for the chosen blocks, which stand beside each other, in reading order: one act for all of them. */
export type SeveralPart = (chosen: readonly MenuBlock[], page: MenuPage) => readonly MenuItem[];
/** The same for several chosen blocks. A new part is a line here. */
const SEVERAL_PARTS: readonly SeveralPart[] = [askSeveral, keepSeveral, prioritySeveral, turnSeveral, duplicateSeveral, moveSeveral, deleteSeveral];
export const itemsOfSeveral: SeveralPart = (chosen, page) => SEVERAL_PARTS.flatMap((part) => part(chosen, page));

export interface BlockMenu {
  /** Opens under `from`, which has an id, and the focus again once the menu closes. */
  open(from: HTMLElement, menu: Menu): void;
  close(): void;
}

/** `beside`: the element the menu is put after, for its look. */
export function openBlockMenu(beside: HTMLElement, signal: AbortSignal): BlockMenu {
  const box = document.createElement("div");
  box.className = "menu";
  box.popover = "manual";
  box.setAttribute("role", "menu");
  let from: HTMLElement | undefined;
  let items: readonly HTMLButtonElement[] = [];
  let at = 0;
  let leave: () => void = () => undefined;

  const close = () => {
    if (!from) return;
    const back = box.contains(document.activeElement) ? from : undefined;
    from.setAttribute("aria-expanded", "false");
    from = undefined;
    box.remove();
    leave();
    back?.focus({ preventScroll: true });
  };
  const go = (to: number) => {
    at = (to + items.length) % items.length;
    for (const [n, item] of items.entries()) item.classList.toggle("at", n === at);
    items[at]?.focus({ preventScroll: true });
    items[at]?.scrollIntoView({ block: "nearest" });
  };
  const itemOf = (offered: MenuItem, n: number) => {
    const item = document.createElement("button");
    item.type = "button";
    item.textContent = offered.name;
    item.tabIndex = -1;
    item.setAttribute("role", "menuitem");
    item.addEventListener("pointermove", () => { if (n !== at) go(n); });
    item.addEventListener("click", () => {
      const button = from;
      close();
      if ("run" in offered) offered.run();
      else if (button?.isConnected) open(button, offered.menu());
    });
    return item;
  };
  const open = (button: HTMLElement, { title, items: offered }: Menu) => {
    close();
    if (offered.length === 0) return;
    from = button;
    items = offered.map(itemOf);
    const head = document.createElement("div");
    head.className = "dim";
    head.textContent = title ?? "";
    box.replaceChildren(...(title === undefined ? [] : [head]), ...items);
    box.setAttribute("aria-labelledby", button.id);
    beside.after(box);
    box.showPopover();
    button.setAttribute("aria-expanded", "true");
    leave = keepAt(box, button, 10, () => items[at]);
    go(0);
  };
  box.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown") go(at + 1);
    else if (event.key === "ArrowUp") go(at - 1);
    else if (event.key === "Escape") close();
    else {
      if (event.key === "Tab") close();
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  });
  document.addEventListener("pointerdown", ({ target }) => {
    if (target instanceof Node && !box.contains(target)) close();
  }, { capture: true, signal });
  signal.addEventListener("abort", close);
  return { open, close };
}
