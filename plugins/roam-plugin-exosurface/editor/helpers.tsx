// Exo's helpers on the open surface: how many are at work, in a row of its own between the live line and Exo's circle, and by a press
// which they are, with those that failed and why. They come with Exo's report (../report.ts), for whoever may read the surface.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useId, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { useBarPanel } from "./bar-panel.ts";
import type { ExoOnSurface } from "./exo-on-surface.ts";
import { helpersAtWork } from "./exo-status.tsx";
import "./helpers.css";

/** `hasLine`: the live line stands above; a list that opens then leaves it in sight. */
export function Helpers({ helpers = [], hasLine }: Pick<ExoOnSurface, "helpers"> & { readonly hasLine: boolean }) {
  const { t } = useMessages(messages);
  const [isOpen, setOpen] = useState(false);
  /** As it was when the list opened, which then stays where it is. */
  const [isRaised, setRaised] = useState(false);
  const button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const count = helpersAtWork({ helpers }), isAny = count > 0;
  const [wereAny, setWereAny] = useState(isAny);
  if (isAny && !wereAny) setWereAny(true);
  useBarPanel(isOpen, useCallback(() => { setOpen(false); }, []), panel, button);
  return (
    <>
      {/* Open, it stays when the last one is done, until the person closes it: nothing goes from under a finger. */}
      {(isAny || isOpen) && (
        <div className="helpers">
          <button ref={button} type="button" aria-expanded={isOpen} aria-controls={isOpen ? id : undefined} onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { setRaised(hasLine); setOpen(!isOpen); }}>
            {isAny ? t("helpersAtWork", count) : t("helpersDone")}
          </button>
          {isOpen && (
            <div ref={panel} id={id} className={isRaised ? "helpers-list raised" : "helpers-list"} role="group" aria-label={t("helpers")}>
              {helpers.length === 0 ? <p>{t("helpersDone")}</p> : (
                <ul>
                  {helpers.map(({ name, failed }, at) => (
                    <li key={`${name ?? ""} ${String(at)}`} className={failed === undefined ? undefined : "failed"}>
                      <b>{name ?? t("helperUnnamed")}</b> <span>{failed === undefined ? t("helperAtWork") : t("helperFailed", failed)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
      {/* A screen reader is told that they begin and that they are done, not how many are left. */}
      <span className="vh" role="status">{isAny ? t("helpersBegan") : wereAny ? t("helpersDone") : ""}</span>
    </>
  );
}
