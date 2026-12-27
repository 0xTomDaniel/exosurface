// The cursor of a page that is drawn anew, as an Apply of new page code does: Pi Roam takes the old page down, and the person types
// on. The old page leaves the place of the cursor to the next one of the same surface in the same tab.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import type { CursorPlace, LivePage } from "./live-page.ts";

/** Longer ago, the person does something else by now. */
const FRESH_MS = 2_000;
/** Where the cursor was, by surface. In the tab's memory alone, which new page code finds as it was. */
const LeftSlot = plugin("exosurface.surfaces").pageSlot<{ readonly place: Pick<CursorPlace, keyof CursorPlace>; readonly until: number } | undefined>("cursor", { initial: undefined });

export function useCursorBack(page: LivePage | undefined, session: SessionId): void {
  const slot = slotOf(useHost(), LeftSlot, session);
  useLayoutEffect(() => {
    if (page === undefined) return;
    const left = slot.read();
    slot.remove();
    if (left) queueMicrotask(() => { page.putBack(left.place, left.until); });
    // While the old page is still there: its lines go right after this.
    return () => {
      const place = page.cursor();
      if (place) slot.set({ place, until: Date.now() + FRESH_MS });
    };
  }, [page, slot]);
}
