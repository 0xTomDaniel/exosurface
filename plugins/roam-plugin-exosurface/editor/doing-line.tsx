// The one live line above Exo's circle, or above its open field: what Exo is doing now. It is there from the moment something
// waits for Exo until Exo is idle, and while its memory is made shorter, in a row that is always kept free for it, so nothing moves as it comes and goes.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { messages } from "../messages.ts";
import "./doing-line.css";
import type { CauseState, ExoOnSurface } from "./exo-on-surface.ts";
import { isLooking } from "./exo-status.tsx";

/** So long Exo's own words stand. After that they may be about what is over, and the kind of step stands again. */
const WORDS_MS = 180_000;
/** So long without a word of it, a compaction is over: the worker that told of it has died, or sleeps. */
const SILENT_MS = 60_000;
const STEPS = { reads: "doingReads", writes: "doingWrites", runs: "doingRuns", helper: "doingHelper", other: "doingOther" } as const;

/** Whether `since` was told longer than `ms` ago. What is there as the page opens is judged by the clock, what comes later from when it comes: a device's clock may be wrong. */
function useOld(since: string | undefined, ms: number): boolean {
  const [first] = useState(() => (since === undefined ? undefined : { since, left: Math.min(ms, Date.parse(since) + ms - Date.now()) }));
  const [old, setOld] = useState(first !== undefined && first.left <= 0 ? since : undefined);
  useEffect(() => {
    if (since === undefined) return undefined;
    const timer = setTimeout(() => { setOld(since); }, since === first?.since ? Math.max(0, first.left) : ms);
    return () => { clearTimeout(timer); };
  }, [since, ms, first]);
  return since !== undefined && old === since;
}
/** Whether Exo's memory is being made shorter now, for the line and the circle. */
export function useShortens({ shortens }: Pick<ExoOnSurface, "shortens">): boolean {
  const isSilent = useOld(shortens, SILENT_MS);
  return shortens !== undefined && !isSilent;
}

const useTexts = () => useMessages(messages).t;
type Texts = ReturnType<typeof useTexts>;

interface Now {
  readonly exo: Pick<ExoOnSurface, "working" | "paused" | "causes" | "doing">;
  /** `useShortens` says so. */
  readonly shortens: boolean;
  /** A look of this page's that Exo's report does not list yet. */
  readonly sending: boolean;
  /** Who reads it. */
  readonly person: string | undefined;
}

/** Chooses the line's words, here alone; undefined: Exo is idle, and there is no line. `areOld`: Exo's own words are. */
function wordsOf({ exo, shortens, sending, person }: Now, areOld: boolean, t: Texts): string | undefined {
  const { working, causes, doing } = exo;
  // Also while a turn goes on: that may have to wait for it.
  if (shortens) return t("doingShortens");
  /** Another person's name; undefined: it is the reader's own. */
  const nameIn = (acts: readonly CauseState[]) => {
    const names = acts.map(({ author }) => (author.kind === "person" && author.person !== person ? author.name : undefined));
    return names.includes(undefined) ? undefined : names[0];
  };
  const looks = () => {
    const name = sending ? undefined : nameIn(causes.filter(({ kind, state }) => kind === "edit" && (state === "saved" || state === "taken")));
    return name === undefined ? t("doingLooks") : t("doingLooksOf", name);
  };
  if (!working) {
    const waiting = causes.filter(({ kind, state }) => kind !== "edit" && state === "saved");
    if (waiting.length === 0) return isLooking({ exo, sending }) ? looks() : undefined;
    const name = nameIn(waiting);
    return name === undefined ? t("doingHas") : t("doingHasOf", name);
  }
  if (doing?.words !== undefined && !areOld) return doing.words;
  const isLook = causes.every(({ kind, state }) => kind === "edit" || state !== "taken");
  const step = doing?.step ?? "other";
  // To read is part of a look.
  return isLook && (step === "other" || step === "reads") ? looks() : t(STEPS[step]);
}

export function DoingLine(now: Now) {
  const t = useTexts();
  const areOld = useOld(now.exo.doing?.said, WORDS_MS);
  const words = wordsOf(now, areOld, t);
  const isBusy = words !== undefined;
  const [wasBusy, setWasBusy] = useState(isBusy);
  if (isBusy && !wasBusy) setWasBusy(true);
  return (
    <div className="doing">
      {isBusy && <p>{words}</p>}
      {/* A screen reader is told that Exo starts and that it is done, not each change of the line. */}
      <span className="vh" role="status">{isBusy ? t("exoWorks") : wasBusy ? t("exoRests") : ""}</span>
    </div>
  );
}
