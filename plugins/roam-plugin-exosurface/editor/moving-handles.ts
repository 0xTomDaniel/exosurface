// The handles beside the blocks of a surface on the page: a press opens the block's menu, and Ctrl or
// Cmd with Shift and an arrow is a step up or down from the line someone is in.
import { menuOf, type MenuPage, openBlockMenu } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { step } from "./moving.ts";

export interface HandlesOptions extends MenuPage {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** The blocks' drawn frames. */
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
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
export function openHandles({ box, frames, mayChange, signal, ...page }: HandlesOptions): Handles {
  const { blocks, act } = page;
  const menu = openBlockMenu(box, signal);
  const handles = new Map<Ref, HTMLButtonElement>();
  /** The block whose menu is open, or was last. */
  let on: Ref | undefined;

  const openMenu = (ref: Ref, handle: HTMLElement) => {
    const block = blocks().find((one) => one.ref === ref);
    if (block === undefined || !mayChange()) return;
    on = ref;
    menu.open(handle, menuOf(block, page));
  };
  const handleOf = (ref: Ref) => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "hd";
    handle.textContent = "⠿";
    handle.title = "Move or change this block";
    handle.id = `exo-handle-${String(++named)}`;
    handle.setAttribute("aria-haspopup", "menu");
    handle.setAttribute("aria-expanded", "false");
    handle.setAttribute("aria-label", "Move or change:");
    // The cursor stays in the line it is in.
    handle.addEventListener("pointerdown", (event) => { event.preventDefault(); });
    handle.addEventListener("click", () => { openMenu(ref, handle); });
    return handle;
  };
  box.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.isComposing || !["ArrowUp", "ArrowDown"].includes(event.key) || !mayChange()) return;
    const ref = event.target instanceof Element ? event.target.closest<HTMLElement>(".b")?.dataset["id"] : undefined;
    if (ref === undefined || !handles.has(ref)) return;
    event.preventDefault();
    const edit = step(blocks(), ref, event.key === "ArrowUp" ? "up" : "down");
    if (!edit) return;
    act([edit]);
    frames.get(ref)?.scrollIntoView({ block: "nearest" });
  }, { signal });
  /** A line that is in no document yet has nothing to move or change. */
  const isThere = (ref: Ref) => mayChange() && blocks().some((one) => one.ref === ref);
  return {
    framed(ref, frame) {
      const handle = handleOf(ref);
      if (frame.p) {
        // Its name has the words of the line, whatever is typed there.
        frame.p.t.id = `${handle.id}-line`;
        handle.setAttribute("aria-labelledby", `${handle.id} ${frame.p.t.id}`);
      }
      handle.hidden = !isThere(ref);
      handles.set(ref, handle);
      frame.prepend(handle);
    },
    drawing() {
      const there = new Set(mayChange() ? blocks().map(({ ref }) => ref) : []);
      for (const [ref, handle] of handles) {
        handle.hidden = !there.has(ref);
        if (!there.has(ref) && !handle.isConnected) handles.delete(ref);
      }
      if (on !== undefined && !there.has(on)) menu.close();
    },
  };
}
