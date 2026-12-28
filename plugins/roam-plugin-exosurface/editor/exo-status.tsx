// What Exo is doing, on the open surface: the status line with Pause and Resume above it, and the circle below.
import type { ReactNode } from "react";
import type { CauseState, ExoOnSurface } from "./exo-on-surface.ts";

type Say = (key: "exoPaused" | "exoLooks" | "exoWaits" | "exoNothing" | "exoChanged" | "exoIdle" | "exoPause" | "exoResume" | "exoWorks" | "exoRests" | "exoRestsPaused") => string;
interface Shown {
  readonly exo: Pick<ExoOnSurface, "working" | "paused" | "causes">;
  /** A look of this page's that Exo's report does not list yet. */
  readonly sending: boolean;
  /** The surface waits for the person to finish. */
  readonly waiting: boolean;
  readonly t: Say;
}

const isOpen = ({ state }: CauseState) => state === "saved" || state === "taken";

/** A look is on its way, whoever's it is. */
export const isLooking = ({ exo: { causes }, sending }: Pick<Shown, "exo" | "sending">): boolean =>
  sending || causes.some((cause) => cause.kind === "edit" && isOpen(cause));

function lineOf({ exo, sending, waiting, t }: Shown): string {
  if (exo.paused) return t("exoPaused");
  if (isLooking({ exo, sending })) return t("exoLooks");
  if (waiting) return t("exoWaits");
  // What ended in one round ended at one moment.
  const newest = exo.causes.reduce((latest, { ended = "" }) => (ended > latest ? ended : latest), "");
  const last = exo.causes.filter(({ ended }) => ended !== undefined && ended === newest);
  if (last.some(({ state }) => state === "done")) return t("exoChanged");
  // Why another act failed is told where the person made it.
  const failed = last.flatMap(({ kind, state }) => (kind === "edit" && typeof state === "object" ? [state.say] : []))[0];
  if (failed !== undefined) return failed;
  // "Nothing to add" is of a look alone: beside an answer it would deny that one.
  return last.length > 0 && last.every(({ kind, state }) => kind === "edit" && state === "nothingToAdd") ? t("exoNothing") : t("exoIdle");
}

/** `onPause` is absent for a person who may not edit. `note` stands in place of what Exo does. `children` are other buttons of the bar. */
export function ExoBar({ onPause, note, children, ...shown }: Shown & { readonly note?: string | undefined; readonly onPause?: ((paused: boolean) => void) | undefined; readonly children?: ReactNode }) {
  const { exo: { paused }, t } = shown;
  return (
    <div className="exo-bar">
      <span className={paused ? "dot" : isLooking(shown) ? "dot busy" : "dot on"} />
      <span className="say" role="status">{note ?? lineOf(shown)}</span>
      {children}
      {onPause && <button type="button" onClick={() => { onPause(!paused); }}>{t(paused ? "exoResume" : "exoPause")}</button>}
    </div>
  );
}

/** At work while Exo works, or has yet to pick up what a person asked it. */
export function ExoCircle({ exo: { working, paused, causes }, t }: Pick<Shown, "exo" | "t">) {
  const busy = working || causes.some(({ kind, state }) => kind !== "edit" && state === "saved");
  return (
    <span className="exo-circle">
      <span role="img" aria-label={t(busy ? "exoWorks" : paused ? "exoRestsPaused" : "exoRests")} className={busy ? "busy" : paused ? "off" : ""}>Exo</span>
    </span>
  );
}
