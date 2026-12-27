// "Clear all but kept" in the bar over a surface, and at the foot of the page the offer to put the others back.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";
import { messages } from "../messages.ts";
import type { Cleared, LivePage } from "./live-page.ts";

/** `page` is absent while this person may not edit. */
export function useClearing(page: Pick<LivePage, "clear"> | undefined): { readonly button: ReactNode; readonly offer: ReactNode } {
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
    button: <button type="button" onClick={() => { void clear(); }}>{t("clear")}</button>,
    offer: cleared && (
      <div className="cleared" role="status">
        {t("cleared")}
        <button type="button" className="main" onClick={() => { void back(cleared); }}>{t("clearedBack")}</button>
      </div>
    ),
  };
}
