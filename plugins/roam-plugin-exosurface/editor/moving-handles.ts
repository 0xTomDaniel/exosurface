// The handles beside the blocks of a surface on the page, one above a set of columns too: a press opens the block's menu, a drag
// moves it, and Ctrl or Cmd with Shift and an arrow is a step up or down from the line someone is in.
import { menuOf, type MenuPage, openBlockMenu } from "./block-menu.ts";
import type { Ref } from "./blocks.ts";
import { step } from "./moving.ts";
import { isColumns, movable } from "./moving-ahead.ts";
import { openDragger } from "./moving-drag.ts";
import type { Beside } from "./surface-drawing.tsx";

export interface HandlesOptions extends MenuPage {
  /** Holds the drawn blocks. */
  readonly box: HTMLElement;
  /** What scrolls around it; null: the window. */
  readonly scroller: HTMLElement | null;
  /** The blocks' drawn frames, those of columns too. */
  readonly frames: ReadonlyMap<Ref, HTMLElement>;
  /** Whether this person may change the surface now: else there are no handles. */
  readonly mayChange: () => boolean;
  /** Ends with the page. */
  readonly signal: AbortSignal;
}
export interface Handles {
  /** A block has a new frame. */
  framed(ref: Ref, frame: HTMLElement & { readonly p?: { readonly t: HTMLElement } }): void;
  /** What to draw beside the blocks, which are drawn right after this. */
  beside(): readonly Beside[];
}

let named = 0;
export function openHandles({ box, scroller, frames, mayChange, signal, ...page }: HandlesOptions): Handles {
  const { blocks, act } = page;
  const menu = openBlockMenu(box, signal);
  const dragger = openDragger({ box, scroller, frames, ...page });
  signal.addEventListener("abort", () => { dragger.cancel(); });
  const handles = new Map<Ref, HTMLButtonElement>();
  /** Above each set of columns, which has no line of its own: the element with its handle. */
  const above = new Map<Ref, HTMLElement>();
  /** The block whose menu is open, or was last. */
  let on: Ref | undefined;

  const openMenu = (ref: Ref, handle: HTMLElement) => {
    const block = blocks().find((one) => one.ref === ref);
    if (block === undefined || !mayChange()) return;
    on = ref;
    menu.open(handle, menuOf(block, page));
  };
  const handleOf = (ref: Ref, name: string) => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "hd";
    handle.title = "Move or change this block";
    handle.id = `exo-handle-${String(++named)}`;
    handle.setAttribute("aria-haspopup", "menu");
    handle.setAttribute("aria-expanded", "false");
    handle.setAttribute("aria-label", name);
    handle.addEventListener("pointerdown", (event) => {
      // The cursor stays in the line it is in.
      event.preventDefault();
      if (mayChange()) dragger.grab(event, ref, () => { openMenu(ref, handle); });
    });
    // By a key: a pointer's press is told by its end.
    handle.addEventListener("click", ({ detail }) => { if (detail === 0) openMenu(ref, handle); });
    return handle;
  };
  box.addEventListener("keydown", (event) => {
    if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.isComposing || !["ArrowUp", "ArrowDown"].includes(event.key) || !mayChange()) return;
    const ref = event.target instanceof Element ? event.target.closest<HTMLElement>(".b, .thread")?.dataset["id"] : undefined;
    if (ref === undefined || !having().has(ref)) return;
    event.preventDefault();
    const edit = step(blocks(), ref, event.key === "ArrowUp" ? "up" : "down");
    if (!edit) return;
    act([edit]);
    frames.get(ref)?.scrollIntoView({ block: "nearest" });
  }, { signal });
  /** The blocks that have a handle now. A line that is in no document yet has nothing to move or change. */
  const having = () => movable(mayChange() ? blocks() : []);
  /** The same at the last draw, for the frames that it makes. */
  let there: ReadonlySet<Ref> = new Set();
  return {
    framed(ref, frame) {
      const handle = handleOf(ref, "Move or change:");
      if (frame.p) {
        // Its name has the words of the line, whatever is typed there.
        frame.p.t.id = `${handle.id}-line`;
        handle.setAttribute("aria-labelledby", `${handle.id} ${frame.p.t.id}`);
      }
      handle.hidden = !there.has(ref);
      handles.set(ref, handle);
      frame.prepend(handle);
    },
    beside() {
      const now = mayChange() ? blocks() : [];
      there = having();
      for (const [ref, handle] of handles) {
        handle.hidden = !there.has(ref);
        if (!there.has(ref) && !handle.isConnected) handles.delete(ref);
      }
      for (const ref of above.keys()) if (!there.has(ref)) above.delete(ref);
      if (on !== undefined && !there.has(on)) menu.close();
      if (now.length === 0) dragger.cancel();
      dragger.redrawn();
      return now.filter(isColumns).map(({ ref }) => {
        const element = above.get(ref) ?? document.createElement("div");
        if (!above.has(ref)) {
          element.className = "over";
          element.append(handleOf(ref, "Move or change: columns"));
          above.set(ref, element);
        }
        return { element, before: ref };
      });
    },
  };
}
