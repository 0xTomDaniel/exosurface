// The cursor of a page that is drawn anew, as an Apply of new page code does: Pi Roam takes the old page down, and the person types
// on. The old page leaves the place of the cursor to the next one of the same surface in the same tab.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useLayoutEffect } from "react";
import type { CursorPlace, LivePage } from "./live-page.ts";

/** Longer ago, the person does something else by now. */
const FRESH_MS = 2_000;

export function useCursorBack(page: LivePage | undefined, session: SessionId): void {
  useLayoutEffect(() => {
    if (page === undefined) return;
    const key = `exosurface.cursor:${session}`;
    const left = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if (left !== null) {
      const { until, ...place } = JSON.parse(left) as CursorPlace & { readonly until: number };
      queueMicrotask(() => { page.putBack(place, until); });
    }
    // While the old page is still there: its lines go right after this.
    return () => {
      const place = page.cursor();
      if (place) sessionStorage.setItem(key, JSON.stringify({ ...place, until: Date.now() + FRESH_MS }));
    };
  }, [page, session]);
}
