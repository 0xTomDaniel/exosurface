// What stands above a surface comes and goes without moving the page under a finger.
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { scrollerOf } from "../editor/live-page.ts";
import { isAtTop, steady } from "../editor/steady.ts";

/** A press counts as over after this, as not every one is told to end: another window or the system's menu may take it. */
const LONGEST_MS = 10_000;
/** The click of a tap comes after the finger has left, at the place it left. */
const CLICK_MS = 400;
const LOOK_MS = 50;

/**
 * `wanted`, once nobody presses. It names all that is drawn by it, with nothing left to wait for: undefined while that is not known, or
 * when nothing is to be drawn. That stands above the lines: those in sight stay where they are, but at the very top of the page, which
 * it pushes down. As long as it says the same it has to be the same one.
 */
export function useBetweenPresses<T extends string | object>(wanted: T | undefined): T | undefined {
  const [shown, setShown] = useState<T>();
  /** From when on nobody presses. */
  const free = useRef(0);
  useEffect(() => {
    const life = new AbortController();
    const on = (what: "pointerdown" | "pointerup" | "pointercancel" | "touchend" | "touchcancel", ms: number) => {
      document.addEventListener(what, (event) => {
        // Of a mouse the left button alone: another one opens a menu, which stands where it is. And a finger that begins to scroll is
        // called off as a pointer while it is still down: its touch tells when it leaves.
        if ("button" in event && (event.button > 0 || (what === "pointercancel" && event.pointerType === "touch"))) return;
        free.current = performance.now() + ms;
      }, { capture: true, passive: true, signal: life.signal });
    };
    on("pointerdown", LONGEST_MS);
    for (const end of ["pointerup", "pointercancel", "touchend", "touchcancel"] as const) on(end, CLICK_MS);
    return () => { life.abort(); };
  }, []);
  useEffect(() => {
    if (wanted === shown) return;
    const look = () => {
      if (performance.now() < free.current) return;
      const change = () => { flushSync(() => { setShown(wanted); }); };
      const sheet = document.querySelector<HTMLElement>(".exo-editor .sheet");
      const scroller = sheet && scrollerOf(sheet);
      const blank = sheet?.querySelector(".b.blank") ?? undefined;
      if (sheet === null || isAtTop(scroller, blank)) change();
      else steady(sheet, scroller, change, blank);
    };
    const first = setTimeout(look);
    const looks = setInterval(look, LOOK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(looks);
    };
  }, [wanted, shown]);
  return shown;
}
