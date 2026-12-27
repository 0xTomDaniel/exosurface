// What a person does on the page, as arriving.ts asks for it: whether they write, and whether something is under way that a
// comment opening by itself would disturb.
export interface Writing {
  /** A menu is open, something is held down or dragged, or an input method is still composing a word. */
  busy(): boolean;
  close(): void;
}

/** Keys that change a line without an input event of their own: the page does what they do. */
const WRITES = new Set(["Enter", "Backspace", "Delete"]);

/** Tells of each change on the surface, not in its comments, which stand in `comments`. */
export function watchWriting(comments: HTMLElement, wrote: () => void): Writing {
  const life = new AbortController();
  let composing = false;
  let held = false;
  const on = <K extends keyof DocumentEventMap>(what: K, does: (event: DocumentEventMap[K]) => void) => {
    document.addEventListener(what, does, { capture: true, passive: true, signal: life.signal });
  };
  const wroteIn = ({ target }: Event) => {
    if (target instanceof Element && target.closest(".exo-editor") && !comments.contains(target)) wrote();
  };
  on("input", wroteIn);
  on("change", wroteIn);
  on("keydown", (event) => { if (WRITES.has(event.key)) wroteIn(event); });
  on("compositionstart", () => { composing = true; });
  on("compositionend", () => { composing = false; });
  on("pointerdown", () => { held = true; });
  for (const end of ["pointerup", "pointercancel"] as const) on(end, () => { held = false; });
  // Let go outside the window, a button is not told of.
  on("pointermove", ({ buttons }) => { if (buttons === 0) held = false; });
  return {
    busy: () => composing || held || document.querySelector(".exo-editor :popover-open, .exo-editor dialog[open]") !== null,
    close: () => { life.abort(); },
  };
}
