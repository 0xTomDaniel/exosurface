// "Clear all but kept" in the bar over a surface, and at the foot of the page the offer to put the others back: its button is in the bar
// where that is narrow.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { messages } from "../messages.ts";
import { BarButton } from "./exo-more.tsx";
import type { Cleared, LivePage } from "./live-page.ts";

/** `page` is absent while this person may not edit. `isLater`: something else was done since that the bar offers to undo first. */
export function useClearing(page: Pick<LivePage, "clear"> | undefined, isLater: boolean): { readonly button: ReactNode; readonly offer: ReactNode } {
  const { t } = useMessages(messages);
  const [cleared, setCleared] = useState<Cleared>();
  if (page === undefined) return { button: null, offer: null };
  const clear = async () => {
    const now = page.clear();
    if (now && (await now.saved)) setCleared(now);
  };
  const back = async (them: Cleared) => {
    // Pressed once: a second press would find them back already. Refused, it is offered again.
    setCleared(undefined);
    if (!(await them.back())) setCleared((newer) => newer ?? them);
  };
  return {
    button: (
      <>
        {cleared && !isLater && <BarButton id="undo" name={t("clearedBack")} isNarrowOnly><button type="button" aria-label={t("clearedBack")} onClick={() => { void back(cleared); }}>{t("clearedBackShort")}</button></BarButton>}
        <BarButton id="clear" name={t("clear")}><button type="button" onClick={() => { void clear(); }}>{t("clear")}</button></BarButton>
      </>
    ),
    offer: cleared && (
      <div className="cleared" role="status">
        {t("cleared")}
        <button type="button" className="main" onClick={() => { void back(cleared); }}>{t("clearedBack")}</button>
      </div>
    ),
  };
}
