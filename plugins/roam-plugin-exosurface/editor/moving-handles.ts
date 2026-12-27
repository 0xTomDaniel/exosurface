// The handles beside the blocks of a surface on the page: a press on one opens its block's menu.
import { type MenuPage, menuOf, openBlockMenu } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";

export interface HandlesOptions extends MenuPage {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** Whether this person may change the surface now: else there are no handles. */
  readonly mayChange: () => boolean;
  /** Ends with the page. */
  readonly signal: AbortSignal;
}
export interface Handles {
  /** A block has a new frame. */
  framed(ref: Ref, frame: HTMLElement & { readonly p?: { readonly t: HTMLElement } }): void;
  /** The blocks are drawn right after this. */
  drawing(): void;
}

let named = 0;
export function openHandles({ box, mayChange, signal, ...page }: HandlesOptions): Handles {
  const menu = openBlockMenu(box, signal);
  const handles = new Map<Ref, HTMLButtonElement>();
  /** The block whose menu is open, or was last. */
  let on: Ref | undefined;

  const openMenu = (ref: Ref, handle: HTMLElement) => {
    const block = page.blocks().find((one) => one.ref === ref);
    if (block === undefined || !mayChange()) return;
    on = ref;
    menu.open(handle, menuOf(block, page));
  };
  /** A line that is in no document yet has nothing to move or change. */
  const isThere = (ref: Ref) => mayChange() && page.blocks().some((one) => one.ref === ref);
  return {
    framed(ref, frame) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "hd";
      handle.textContent = "⠿";
      handle.title = "Move or change this block";
      handle.setAttribute("aria-haspopup", "menu");
      handle.setAttribute("aria-expanded", "false");
      handle.setAttribute("aria-label", "Move or change:");
      const n = String(++named);
      handle.id = `exo-handle-${n}`;
      if (frame.p) {
        // Its name has the words of the line, whatever is typed there.
        frame.p.t.id = `exo-line-${n}`;
        handle.setAttribute("aria-labelledby", `${handle.id} ${frame.p.t.id}`);
      }
      handle.hidden = !isThere(ref);
      // The cursor stays in the line it is in.
      handle.addEventListener("pointerdown", (event) => { event.preventDefault(); });
      handle.addEventListener("click", () => { openMenu(ref, handle); });
      handles.set(ref, handle);
      frame.prepend(handle);
    },
    drawing() {
      const there = new Set(mayChange() ? page.blocks().map(({ ref }) => ref) : []);
      for (const [ref, handle] of handles) {
        handle.hidden = !there.has(ref);
        if (!there.has(ref) && !handle.isConnected) handles.delete(ref);
      }
      if (on !== undefined && !there.has(on)) menu.close();
    },
  };
}
