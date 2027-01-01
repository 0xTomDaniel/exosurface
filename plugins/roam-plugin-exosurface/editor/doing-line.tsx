// The one live line above Exo's circle, or above its open field: what Exo is doing now, and that it listens while the reader writes. It is
// there from the first letter a person types until Exo is idle, in a row that is always kept free for it, so nothing moves as it comes and
// goes. What Exo is at comes from the session's worker (../exo-activity.ts); that something waits for it, and whose, from its report.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { type Activity, ExoActivity } from "../contract.ts";
import { messages } from "../messages.ts";
import type { Ref } from "./blocks.ts";
import "./doing-line.css";
import type { CauseState, ExoOnSurface } from "./exo-on-surface.ts";
import { isBusy, isFinishing, isLooking } from "./exo-status.tsx";
import { CUT } from "./finished-changes.ts";
import type { OutlineEntry } from "./folding.ts";
import { Helpers } from "./helpers.tsx";
import type { LivePage } from "./live-page.ts";
import { withoutMarks } from "./word-marks.ts";

/** So long a line stands at least, to be read; of what came in between only the last is said. */
const STANDS_MS = 1_000;
/** The most letters of the surface's own words in the line: two rows of a narrow page hold it whole. */
const LONGEST = 40;

/**
 * What Exo is at now; undefined: nothing, or not known. Held from the moment Exo listens to the reader or the reader writes to it, or the report says that it works
 * or has something waiting, until nothing goes on any more: to hold it starts a worker that sleeps, so the look finds it awake.
 */
export function useActivity(session: SessionId, { working, causes }: Pick<ExoOnSurface, "working" | "causes">, isNear: boolean): Activity | undefined {
  const [goesOn, setGoesOn] = useState(false);
  const isAwaited = isNear || working || causes.some(({ state }) => state === "saved" || state === "taken");
  const hold = useHeld(ExoActivity, isAwaited || goesOn ? { session } : undefined, ["now"]);
  const now = hold.kind === "ready" ? hold.held.data.now ?? undefined : undefined;
  if ((now !== undefined) !== goesOn) setGoesOn(now !== undefined);
  return now;
}

/** Whether the person writes to Exo in its field, as long after a letter as at half a sentence; and what to call with the words at each letter. */
export function useWrites(): readonly [boolean, (words: string) => void] {
  const [writes, setWrites] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wrote = useCallback((words: string) => {
    clearTimeout(timer.current);
    setWrites(words.trim() !== "");
    timer.current = setTimeout(() => { setWrites(false); }, CUT);
  }, []);
  return [writes, wrote];
}

const useTexts = () => useMessages(messages).t;
type Texts = ReturnType<typeof useTexts>;

type Page = Pick<LivePage, "lines" | "folds" | "subscribe">;
const NEVER = () => () => undefined;
/** The first words of that block as the page shows them. */
function wordsAt({ lines }: Page, ref: Ref): string | undefined {
  const said = lines.said(ref);
  // A block without words says its type there.
  const first = said === null || said.kind.startsWith(`["${said.words}"`) ? "" : withoutMarks(said.words).trim().split("\n")[0] ?? "";
  if (first === "") return undefined;
  return first.length > LONGEST ? `${first.slice(0, LONGEST).trimEnd()}…` : first;
}
const refsOf = (entries: readonly OutlineEntry[]): readonly Ref[] => entries.flatMap(({ ref, under }) => [ref, ...refsOf(under)]);
/** The words of the heading that block stands under, or is. */
function sectionAt(page: Page, ref: Ref): string | undefined {
  const order = page.lines.order(), headings = new Set(refsOf(page.folds.outline()));
  const heading = order.slice(0, order.indexOf(ref) + 1).findLast((one) => headings.has(one));
  return heading === undefined ? undefined : wordsAt(page, heading);
}

/** What Exo is at, in words. */
function saidOf({ kind, says, ref }: Activity, page: Page | undefined, t: Texts): string {
  const own = () => (page && ref !== undefined ? wordsAt(page, ref) : undefined);
  const section = () => (page && ref !== undefined ? sectionAt(page, ref) : undefined);
  switch (kind) {
    case "shortens": return t("doingShortens");
    case "retries": return t("doingRetries");
    case "thinks": return says ?? t("doingThinks");
    case "answers": return t("doingAnswers");
    case "reads": return t("doingReads", section());
    case "searches": return t("doingSearches", says);
    case "changes": return t("doingChanges", own() ?? section());
    case "moves": return t("doingMoves", own() ?? section());
    case "removes": return t("doingRemoves", own() ?? section());
    case "inserts": return t("doingInserts", section());
    case "comments": return t("doingComments", section());
    case "replies": return t("doingReplies");
    case "resolves": return t("doingResolves");
    case "reopens": return t("doingReopens");
    case "readsFile": return t("doingReadsFile", says);
    case "writesFile": return t("doingWritesFile", says);
    case "runs": return t("doingRuns");
    case "issue": return t("doingIssue", says ?? "");
    case "pull": return t("doingPull", says ?? "");
    case "helper": return t("doingHelper");
    case "sets": return t("doingSets");
    case "works": return t("doingWorks");
  }
}

interface Now {
  readonly exo: Pick<ExoOnSurface, "working" | "paused" | "waitsForModel" | "causes" | "helpers">;
  readonly activity: Activity | undefined;
  /** Its model has sent nothing for too long: `activity` is then what it did before that. */
  readonly isSilent: boolean;
  /** The open surface, for the words of what Exo is at. */
  readonly on: Page | undefined;
  /** A look of this page's that Exo's report does not list yet. */
  readonly sending: boolean;
  /** The reader changed something that Exo has yet to look at. */
  readonly listens: boolean;
  /** Who reads it. */
  readonly person: string | undefined;
}

/** Chooses the line's words, with `wordsAtWork` here alone; undefined: Exo is idle, and there is no line. `said`: what Exo is at, in words. */
function wordsOf(now: Now, said: string | undefined, t: Texts): string | undefined {
  const { exo } = now, shortens = now.activity?.kind === "shortens";
  // Paused, a look alone is none that Exo will begin. Nor is it at anything itself while only its helpers work.
  if (exo.paused && !isBusy({ exo, shortens })) return undefined;
  const words = wordsAtWork(now, said, t);
  return words !== undefined && exo.paused && (exo.working || shortens) ? t("doingFinishes", words) : words;
}
function wordsAtWork({ exo, activity, isSilent, sending, person }: Now, said: string | undefined, t: Texts): string | undefined {
  const { working, causes } = exo;
  // Before all else: also between two tries, or while the work before is made shorter, the turn waits for that.
  if (working && isSilent) return t("doingWaits");
  // Also beside a turn, which may have to wait for it.
  if (activity?.kind === "shortens") return said;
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
    if (exo.waitsForModel === true) return t("doingNoModel");
    const name = nameIn(waiting);
    return name === undefined ? t("doingHas") : t("doingHasOf", name);
  }
  // Whose change it looks at says more than that it works or thinks.
  const taken = causes.filter(({ state }) => state === "taken");
  // In a turn that no act began it looks at nobody's.
  const isLook = taken.length > 0 && taken.every(({ kind }) => kind === "edit");
  if (isLook && (activity === undefined || activity.kind === "works" || (activity.kind === "thinks" && activity.says === undefined))) return looks();
  return said ?? t("doingWorks");
}

/** `words` once those before them stood long enough, but for `yields`, which never keep others waiting. The first come at once, and none stay when there are none. */
function useSteady(words: string | undefined, yields: string): string | undefined {
  const [shown, setShown] = useState<{ readonly words: string | undefined; readonly at: number }>({ words, at: 0 });
  useEffect(() => {
    if (words === shown.words) return undefined;
    const show = () => { setShown({ words, at: performance.now() }); };
    const left = words === undefined || shown.words === undefined || shown.words === yields ? 0 : shown.at + STANDS_MS - performance.now();
    const timer = setTimeout(show, Math.max(0, left));
    return () => { clearTimeout(timer); };
  }, [words, shown, yields]);
  return words === undefined ? undefined : shown.words ?? words;
}

export function DoingLine(now: Now) {
  const t = useTexts();
  const { activity, on, exo } = now, { paused } = exo;
  /** The page has its blocks a moment after it is there. */
  const isDrawn = useSyncExternalStore(on?.subscribe ?? NEVER, () => on !== undefined && on.lines.order().length > 0);
  // As the block said it when Exo came to it: it may be another, or gone, a moment later.
  const said = useMemo(() => activity && saidOf(activity, isDrawn ? on : undefined, t), [activity, on, isDrawn, t]);
  const does = wordsOf(now, said, t), listening = t("doingListens");
  const waits = exo.waitsForModel === true && !exo.working;
  // What Exo does comes first. Paused, or without a model to ask, it looks at nothing the person writes.
  const words = useSteady(does ?? (now.listens && !paused && !waits ? listening : undefined), listening);
  const isAtIt = (does !== undefined && !waits) || isFinishing({ exo, shortens: activity?.kind === "shortens" });
  const [wasAtIt, setWasAtIt] = useState(isAtIt);
  if (isAtIt && !wasAtIt) setWasAtIt(true);
  return (
    <div className="doing">
      {words !== undefined && <p>{words}</p>}
      {/* A screen reader is told that Exo starts and that it is done, or that it waits for a model, not each change of the line. */}
      <span className="vh" role="status">{isAtIt ? t(paused ? "exoFinishing" : "exoWorks") : waits && does !== undefined ? does : wasAtIt ? t(paused ? "exoRestsPaused" : "exoRests") : ""}</span>
      <Helpers helpers={exo.helpers} hasLine={words !== undefined} />
    </div>
  );
}
