// A panel that hangs from Exo's bar: the outline, what is under the three dots, all of what Exo does.
import { type RefObject, useEffect, useLayoutEffect } from "react";

/** Pixels between an open panel and the foot of the window, and how high it is at least. */
const [ROOM, LEAST] = [12, 80];

/** Keeps an open panel as high as there is room, and calls `close` at a press or the focus elsewhere and at Escape, which leads the focus from the panel back to its button. */
export function useBarPanel(isOpen: boolean, close: () => void, panel: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const all = panel.current;
    if (!isOpen || !all) return;
    const fit = () => { all.style.maxHeight = `${String(Math.max(innerHeight - all.getBoundingClientRect().top - ROOM, LEAST))}px`; };
    fit();
    // Where the bar ends is known only here, and may change under the open panel.
    const bar = new ResizeObserver(fit);
    if (all.offsetParent) bar.observe(all.offsetParent);
    window.addEventListener("resize", fit);
    return () => {
      bar.disconnect();
      window.removeEventListener("resize", fit);
    };
  }, [isOpen, panel]);
  useEffect(() => {
    if (!isOpen) return;
    const life = new AbortController();
    const elsewhere = ({ target }: Event) => {
      if (target instanceof Node && !panel.current?.contains(target) && !button.current?.contains(target)) close();
    };
    for (const what of ["pointerdown", "focusin"]) document.addEventListener(what, elsewhere, { capture: true, signal: life.signal });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      // It is for the panel alone: an old version under it stays.
      event.preventDefault();
      if (panel.current?.contains(document.activeElement)) button.current?.focus();
      close();
    }, { signal: life.signal });
    return () => { life.abort(); };
  }, [isOpen, close, panel, button]);
}
