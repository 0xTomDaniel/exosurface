// Exo on the open surface: the bar above it, with Pause and Resume, which says how Exo stands there, and the circle below. What Exo is
// doing now is the live line's to say (doing-line.tsx).
import { type ReactNode, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useBarPanel } from "./bar-panel.ts";
import type { CauseState, ExoOnSurface } from "./exo-on-surface.ts";
import { BarButton, BarButtons } from "./exo-more.tsx";

type Say = (key: "exoPaused" | "exoFinishes" | "exoFinishing" | "exoWaits" | "exoNothing" | "exoChanged" | "exoIdle" | "exoPause" | "exoResume" | "exoWorks" | "exoRests" | "exoRestsPaused" | "barWhole") => string;
interface Shown {
  readonly exo: Pick<ExoOnSurface, "working" | "paused" | "waitsForModel" | "causes" | "helpers">;
  /** A look of this page's that Exo's report does not list yet. */
  readonly sending: boolean;
  /** Exo makes what it remembers shorter. */
  readonly shortens: boolean;
  /** The surface waits for the person to finish. */
  readonly waiting: boolean;
  readonly t: Say;
}

const isOpen = ({ state }: CauseState) => state === "saved" || state === "taken";

/** A look is on its way, whoever's it is. */
export const isLooking = ({ exo: { causes, waitsForModel }, sending }: Pick<Shown, "exo" | "sending">): boolean =>
  waitsForModel !== true && (sending || causes.some((cause) => cause.kind === "edit" && isOpen(cause)));

/** At work while Exo works, also on what it remembers, or has yet to pick up what a person asked it. */
export const isBusy = ({ exo: { working, causes, waitsForModel }, shortens }: Pick<Shown, "exo" | "shortens">): boolean =>
  working || shortens || (waitsForModel !== true && causes.some(({ kind, state }) => kind !== "edit" && state === "saved"));
/** How many helpers of Exo's are at work. */
export const helpersAtWork = ({ helpers = [] }: Pick<ExoOnSurface, "helpers">): number => helpers.filter(({ failed }) => failed === undefined).length;
/** Paused, Exo still is at something, or will be: a helper's report comes back to it. The bar, the live line and the circle all go by this. */
export const isFinishing = (now: Pick<Shown, "exo" | "shortens">): boolean => now.exo.paused && (isBusy(now) || helpersAtWork(now.exo) > 0);

function lineOf({ exo, sending, shortens, waiting, t }: Shown): string {
  if (exo.paused) return t(isFinishing({ exo, shortens }) ? "exoFinishes" : "exoPaused");
  if (waiting) return t("exoWaits");
  // What became of the look before says nothing of this one.
  if (isLooking({ exo, sending })) return t("exoIdle");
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

/** `onPause` is absent for a person who may not edit. `said` and else `note` stand in place of how Exo stands; the first has two lines. `asks`, what Exo asks the person, stands there before `said`, after `note`; it is given the words that else stand there, for as long as it has none of its own. `children` are other buttons of the bar, each a `BarButton`. */
export function ExoBar({ onPause, said, note, asks, children, ...shown }: Shown & { readonly asks?: ((words: ReactNode) => ReactNode) | undefined; readonly said?: string | undefined; readonly note?: string | undefined; readonly onPause?: ((paused: boolean) => void) | undefined; readonly children?: ReactNode }) {
  const { exo: { paused }, t } = shown;
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const press = t(paused ? "exoResume" : "exoPause");
  const words = <Words words={said ?? note ?? lineOf(shown)} isLong={said !== undefined} t={t} />;
  return (
    <div ref={setBar} className="exo-bar">
      <span className={paused ? "dot" : "dot on"} />
      {note === undefined && asks ? asks(words) : words}
      <BarButtons bar={bar}>
        {children}
        {/* By what it does: a press on Pause is none on Resume. */}
        {onPause && <BarButton key={press} id={paused ? "resume" : "pause"} name={press}><button type="button" aria-label={press} onClick={() => { onPause(!paused); }}><span>{paused ? "Resume" : "Pause"}<span className="whom"> Exo</span></span></button></BarButton>}
      </BarButtons>
    </div>
  );
}

/** What a bar says, `lead` in bold before it, in the room the buttons leave: one line, or two of what `isLong`. Where that cuts it, a press shows it whole, over the surface. */
export function Words({ lead, words, isLong, t }: { readonly lead?: ReactNode; readonly words: string; readonly isLong: boolean; readonly t: (key: "barWhole") => string }) {
  const say = useRef<HTMLSpanElement>(null), button = useRef<HTMLButtonElement>(null), whole = useRef<HTMLDivElement>(null);
  const [isCut, setCut] = useState(false);
  const [isOpen, setOpen] = useState(false);
  useLayoutEffect(() => {
    const all = say.current;
    if (!all) return;
    const measure = () => { setCut(all.scrollWidth > all.clientWidth || all.scrollHeight > all.clientHeight + 1); };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(all);
    return () => { sizes.disconnect(); };
  }, [lead, words, isLong]);
  const said = lead === undefined ? words : <><b>{lead}</b> {words}</>;
  if (isOpen && !isCut) setOpen(false);
  useBarPanel(isOpen, useCallback(() => { setOpen(false); }, []), whole, button);
  return (
    <>
      <span className="words">
        <span ref={say} className={isLong ? "say long" : "say"} role="status">{said}</span>
        {isCut && <button ref={button} type="button" className="show-whole" aria-label={t("barWhole")} aria-expanded={isOpen} onMouseDown={(event) => { event.preventDefault(); }} onClick={() => { setOpen(!isOpen); }} />}
      </span>
      {isCut && isOpen && <div ref={whole} className="whole">{said}</div>}
    </>
  );
}

export function ExoCircle({ exo, shortens, t }: Pick<Shown, "exo" | "shortens" | "t">) {
  const { paused } = exo, finishing = isFinishing({ exo, shortens }), busy = finishing || isBusy({ exo, shortens });
  return (
    <span className="exo-circle">
      <span role="img" aria-label={t(finishing ? "exoFinishing" : busy ? "exoWorks" : paused ? "exoRestsPaused" : "exoRests")} className={busy ? "busy" : paused ? "paused" : ""}>Exo</span>
    </span>
  );
}
