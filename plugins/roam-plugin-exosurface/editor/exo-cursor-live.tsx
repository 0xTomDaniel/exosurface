// Joins Exo's cursor to the open surface.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type ExoCursor, openExoCursor } from "./exo-cursor.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import "./exo-cursor.css";

/** `cursor` stands beside the lines in the page. `held`: the cursor itself, for whoever draws Exo's words. */
export function useExoCursor(box: HTMLElement | null, { at, working }: Pick<ExoOnSurface, "at" | "working">): { readonly cursor: ReactNode; readonly held: RefObject<ExoCursor | null> } {
  const { t } = useMessages(messages);
  const held = useRef<ExoCursor>(null);
  const [cursor, setCursor] = useState<HTMLElement | null>(null);
  const reads = t("exoReads"), is = t("exo");
  useEffect(() => {
    if (box === null || cursor === null) return;
    const opened = openExoCursor({ box, cursor, says: { reads, is } });
    held.current = opened;
    return () => {
      held.current = null;
      opened.close();
    };
  }, [box, cursor, reads, is]);
  useEffect(() => { held.current?.show({ at, working }); }, [box, cursor, reads, is, at, working]);
  return {
    held,
    // The status line tells a screen reader what Exo does.
    cursor: <div ref={setCursor} className="exo-cursor" aria-hidden="true" hidden><span /></div>,
  };
}
