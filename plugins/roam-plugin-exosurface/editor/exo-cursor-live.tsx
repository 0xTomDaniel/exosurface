// Joins Exo's cursor to the open surface, with Find Exo for the bar while the cursor is out of view.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type ExoCursor, openExoCursor } from "./exo-cursor.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import type { Folds } from "./folds.ts";
import { BarButton } from "./exo-more.tsx";
import "./exo-cursor.css";

/** `cursor` stands beside the lines in the page, `find` in the bar. `isSilent`: Exo's model has sent nothing for too long. `held`: the cursor itself, for whoever draws Exo's words. `scrollerOf`: what scrolls the lines in a box; none: the window. `folds`: what the person folded, once the page is there. */
export function useExoCursor(box: HTMLElement | null, { at, working }: Pick<ExoOnSurface, "at" | "working">, isSilent: boolean, scrollerOf: (box: HTMLElement) => HTMLElement | null | undefined, folds: Folds | undefined): { readonly cursor: ReactNode; readonly find: ReactNode; readonly held: RefObject<ExoCursor | null> } {
  const { t } = useMessages(messages);
  const held = useRef<ExoCursor>(null);
  const [cursor, setCursor] = useState<HTMLElement | null>(null);
  const [isOut, setOut] = useState(false);
  const reads = t("exoReads"), is = t("exo");
  const folded = useRef(folds);
  useLayoutEffect(() => { folded.current = folds; }, [folds]);
  useEffect(() => {
    if (box === null || cursor === null) return;
    const opened = openExoCursor({ box, scroller: scrollerOf(box) ?? window, cursor, says: { reads, is }, out: setOut, folds: () => folded.current });
    held.current = opened;
    return () => {
      held.current = null;
      opened.close();
    };
  }, [box, cursor, reads, is, scrollerOf]);
  useEffect(() => { held.current?.show({ at, working, isSilent }); }, [box, cursor, reads, is, scrollerOf, at, working, isSilent]);
  return {
    held,
    // The live line tells a screen reader that Exo is at work.
    cursor: <div ref={setCursor} className="exo-cursor" aria-hidden="true" hidden><span /></div>,
    // The person's cursor stays in its line.
    find: isOut && <BarButton id="find" name={t("findExo")}><button type="button" className="find" onPointerDown={(event) => { event.preventDefault(); }} onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { held.current?.find(); }}>{t("findExo")}</button></BarButton>,
  };
}
