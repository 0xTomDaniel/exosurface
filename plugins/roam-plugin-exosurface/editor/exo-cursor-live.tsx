// Joins Exo's cursor to the open surface, with Find Exo for the bar while the cursor is out of view.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type ExoCursor, openExoCursor } from "./exo-cursor.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import "./exo-cursor.css";

/** `cursor` stands beside the lines in the page, `find` in the bar. `held`: the cursor itself, for whoever draws Exo's words. `scrollerOf`: what scrolls the lines in a box; none: the window. */
export function useExoCursor(box: HTMLElement | null, { at, working }: Pick<ExoOnSurface, "at" | "working">, scrollerOf: (box: HTMLElement) => HTMLElement | null | undefined): { readonly cursor: ReactNode; readonly find: ReactNode; readonly held: RefObject<ExoCursor | null> } {
  const { t } = useMessages(messages);
  const held = useRef<ExoCursor>(null);
  const [cursor, setCursor] = useState<HTMLElement | null>(null);
  const [isOut, setOut] = useState(false);
  const reads = t("exoReads"), is = t("exo");
  useEffect(() => {
    if (box === null || cursor === null) return;
    const opened = openExoCursor({ box, scroller: scrollerOf(box) ?? window, cursor, says: { reads, is }, out: setOut });
    held.current = opened;
    return () => {
      held.current = null;
      opened.close();
    };
  }, [box, cursor, reads, is, scrollerOf]);
  useEffect(() => { held.current?.show({ at, working }); }, [box, cursor, reads, is, scrollerOf, at, working]);
  return {
    held,
    // The status line tells a screen reader what Exo does.
    cursor: <div ref={setCursor} className="exo-cursor" aria-hidden="true" hidden><span /></div>,
    // The person's cursor stays in its line.
    find: isOut && <button type="button" className="find" onPointerDown={(event) => { event.preventDefault(); }} onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { held.current?.find(); }}>{t("findExo")}</button>,
  };
}
