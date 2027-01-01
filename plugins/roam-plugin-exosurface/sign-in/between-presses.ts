// What stands above a surface comes and goes without moving the page under a finger.
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { scrollerOf } from "../editor/live-page.ts";
import { isAtTop, steady } from "../editor/steady.ts";

/** The click of a tap comes after the finger has left, at the place it left. */
const CLICK_MS = 400;
const LOOK_MS = 50;

/** `wanted`, once nobody presses. What is drawn by it stands above the lines: those in sight stay where they are, but at the very top of the page, which it pushes down. */
export function useBetweenPresses(wanted: boolean): boolean {
  const [shown, setShown] = useState(wanted);
  /** From when on nobody presses. */
  const free = useRef(0);
  useEffect(() => {
    const life = new AbortController();
    const on = (what: "pointerdown" | "pointerup" | "pointercancel" | "pointermove", does: (event: PointerEvent) => void) => {
      document.addEventListener(what, does, { capture: true, passive: true, signal: life.signal });
    };
    const left = () => { free.current = performance.now() + CLICK_MS; };
    on("pointerdown", () => { free.current = Infinity; });
    on("pointerup", left);
    on("pointercancel", left);
    // Let go outside the window, a button is not told of.
    on("pointermove", ({ buttons }) => { if (buttons === 0 && free.current === Infinity) left(); });
    return () => { life.abort(); };
  }, []);
  useEffect(() => {
    if (wanted === shown) return;
    const look = () => {
      if (performance.now() < free.current) return;
      clearInterval(looks);
      const change = () => { flushSync(() => { setShown(wanted); }); };
      const sheet = document.querySelector<HTMLElement>(".exo-editor .sheet");
      const scroller = sheet && scrollerOf(sheet);
      const blank = sheet?.querySelector(".b.blank") ?? undefined;
      if (sheet === null || isAtTop(scroller, blank)) change();
      else steady(sheet, scroller, change, blank);
    };
    const looks = setInterval(look, LOOK_MS);
    const first = setTimeout(look);
    return () => { clearTimeout(first); clearInterval(looks); };
  }, [wanted, shown]);
  return shown;
}
