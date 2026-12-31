// What a person has to know of their work on the surface, at the foot of the page, where it moves no line they read or type in:
// that it is not saved yet, why something was not taken, and words that could not go in, to copy.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { useNoField } from "./cursor-back.ts";
import { InWords } from "./in-words.tsx";
import { type Offered, useLetters, type Why } from "./kept-text.tsx";
import { scrollerOf } from "./live-page.ts";

/** Saving is quicker than this when all is well. */
const LATE_MS = 3_000;

/** Whether `out` has been the same for so long, and is not nothing. */
export function useLate(out: boolean | string | undefined, ms = LATE_MS): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (out === undefined || out === false) return;
    const timer = setTimeout(() => { setLate(true); }, ms);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [out, ms]);
  return late;
}

/** How long a reason stands at least, so that it can be read. */
export const READ_MS = 5_000;
/** Why an act of the person's was not taken. Told that an act went well (undefined), it goes, unless it is too new to have been read, or came since that act was `made`: another one's, out at the same time. */
export function useReason() {
  const [reason, setReason] = useState<{ readonly text: string; readonly at: number }>();
  const tell = useCallback((text: string | undefined, made = Infinity) => {
    setReason((was) => (text !== undefined ? { text, at: Date.now() } : was && (was.at >= made || Date.now() - was.at < READ_MS) ? was : undefined));
  }, []);
  return [reason?.text, tell] as const;
}

/** How long the bar says that a value could not be read. */
const NOTE_MS = 5_000;
/** What the bar says for a moment of the time or number that a person wrote. `tell` it why the one `at` a field could not be read, or that it could. */
export function useNote() {
  const [note, setNote] = useState<{ readonly text: string; readonly at: string }>();
  useEffect(() => {
    if (note === undefined) return;
    const timer = setTimeout(() => { setNote(undefined); }, NOTE_MS);
    return () => { clearTimeout(timer); };
  }, [note]);
  const tell = useCallback((at: string, text: string | undefined) => {
    setNote((was) => (text !== undefined ? { text, at } : was?.at === at ? undefined : was));
  }, []);
  return [note?.text, tell] as const;
}

/** Between the line and the foot: the circle's edge, and a little air. */
const CLEAR = 12;
/**
 * Nobody types under the foot, Exo's circle in it: when it grows, the screen gets smaller, as by a phone's keyboard, or the cursor
 * moves, the page goes up by as much of the person's line as lies under it.
 */
export function useClearLine(foot: HTMLElement | null) {
  useEffect(() => {
    if (foot === null) return;
    const scroller = scrollerOf(foot);
    let height = innerHeight;
    const clear = () => {
      // A line that was in sight before the screen got smaller counts; one the person scrolled away from does not.
      const sight = Math.max(height, innerHeight);
      height = innerHeight;
      const field = document.activeElement, selection = getSelection();
      // Someone who selects, or holds the mouse down, moves the page on their own.
      if (!field?.matches(".exo-editor :is(.txt, input, textarea):not(:active, .foot *)") || selection?.isCollapsed === false) return;
      const all = field.getBoundingClientRect();
      const caret = selection?.focusNode && field.contains(selection.focusNode) ? selection.getRangeAt(0).getBoundingClientRect() : all;
      // Of a text too long for the screen the cursor's own row stays in it. An empty one has no box of its own.
      const { top } = caret.height > 0 ? caret : all;
      const room = top - (foot.parentElement?.querySelector(".exo-bar")?.getBoundingClientRect().bottom ?? 0);
      const under = Math.min(Math.ceil(all.bottom + CLEAR - foot.getBoundingClientRect().top), Math.floor(room) - CLEAR);
      if (under > 0 && top < sight) (scroller ?? document.documentElement).scrollBy({ top: under, behavior: "instant" });
    };
    const grows = new ResizeObserver(clear);
    grows.observe(foot);
    if (scroller) grows.observe(scroller);
    const events = ["selectionchange", "click"] as const;
    for (const what of events) document.addEventListener(what, clear);
    return () => {
      grows.disconnect();
      for (const what of events) document.removeEventListener(what, clear);
    };
  }, [foot]);
}

/** Why nothing can be saved, for as long as something still `waits` to be: each new try starts the store again, and the reason would go and come with it. */
function useStanding(problem: string | null, waits: boolean): string | null {
  const [standing, setStanding] = useState(problem);
  if (standing !== problem && (problem !== null || !waits)) setStanding(problem);
  return standing;
}

const REASONS = { mayNotWrite: "mayNotWrite", gone: "gone", place: "noPlace", refused: "notSaved", unknown: "maybeSaved" } as const satisfies Record<Why, string>;

/** Why something came to nothing. `words`: what Exo answered all the same, which is not on the surface. */
export interface Wrong {
  readonly why: string;
  /** The act it is about. */
  readonly cause?: string;
  readonly words?: string | undefined;
}

/** Stands inside `KeptLetters`. `waits`: an act of this page is not decided yet. `claiming`: the page has no answer yet whether it has the surface, or a text of it is not open yet. `problem`: why nothing can be saved now. `behind`: the page cannot get what others changed. `wrong`: why something was not taken or came to nothing; the same is said once. `children`: what else is offered there. */
export function StatusLine({ waits, claiming, problem, behind, wrong, children }: { readonly children?: ReactNode; readonly waits: boolean; readonly claiming: boolean; readonly problem: string | null; readonly behind: boolean; readonly wrong: readonly Wrong[] }) {
  const { t } = useMessages(messages);
  const { unsaved, kept, offered, dismiss } = useLetters();
  const late = useLate(unsaved || waits);
  const old = useLate(behind);
  const standing = useStanding(problem, unsaved || waits || claiming);
  /** The acts whose answer in words the person hid, for as long as this page is open. */
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const told = [...(standing === null ? [] : [{ why: standing }]), ...wrong].filter(({ cause }) => cause === undefined || !hidden.includes(cause));
  if (!children && !late && !old && kept && told.length === 0 && offered.length === 0) return null;
  return (
    <div className="status">
      {children}
      {[...new Map(told.map((one) => [JSON.stringify([one.why, one.words]), one]))].map(([key, { why, words }]) => (
        words === undefined ? <div role="alert" key={key}>{why}</div> : <Answered key={key} why={why} words={words} hide={() => {
          const those = told.flatMap((one) => (one.why === why && one.words === words && one.cause !== undefined ? [one.cause] : []));
          setHidden((was) => [...was, ...those]);
        }} />
      ))}
      {late && <div role="status">{t("notSavedYet")}</div>}
      {old && <div role="status">{t("behind")}</div>}
      {!kept && <div role="status">{t("lettersNotKept")}</div>}
      {offered.map((one) => <NotIn key={one.id} {...one} done={() => { dismiss(one.id); }} />)}
    </div>
  );
}

/** The words are opened by the person, each time anew: the sentence may stand for long, and they would take the surface's room. */
function Answered({ why, words, hide }: { readonly why: string; readonly words: string; readonly hide: () => void }) {
  const { t } = useMessages(messages);
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="answered">
        <div role="alert">{why}</div>
        <button type="button" aria-expanded={open} onClick={() => { setOpen(!open); }}>{t(open ? "hideAnswer" : "showAnswer")}</button>
        <button type="button" className="x" aria-label={t("hideThis")} onClick={({ currentTarget }) => {
          focusBeside(currentTarget);
          hide();
        }}>×</button>
      </div>
      {open && <InWords text={words} />}
    </>
  );
}

/** The button `gone` is about to go: the focus goes to the answer after it, else to the one before, else to Exo's circle. */
export function focusBeside(gone: HTMLElement): void {
  const foot = gone.closest(".foot");
  const rows = [...foot?.querySelectorAll(".answered") ?? []];
  const at = rows.findIndex((row) => row.contains(gone));
  const next = (rows[at + 1] ?? rows[at - 1])?.querySelector("button") ?? foot?.querySelector<HTMLElement>(".asking :is(.box:not([hidden]) textarea, .go)");
  next?.focus({ preventScroll: true });
}

/** Words that are not on the surface, to copy. Without `done` they stay: they stand elsewhere too. */
export function NotIn({ words, why, done }: Pick<Offered, "words" | "why"> & { readonly done?: () => void }) {
  const { t } = useMessages(messages);
  const said = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(words);
      setCopied(true);
    } catch {
      // Not every address may write to the clipboard: the words are selected for the person to copy.
      if (said.current) getSelection()?.selectAllChildren(said.current);
    }
  };
  return (
    <div className="refused" role="group" aria-label={t("notTaken")}>
      <div>{`${t("notTaken")} ${t(REASONS[why])}`}</div>
      <div className="said" ref={said}>{words}</div>
      <button type="button" className="main" onClick={() => { void copy(); }}>{t(copied ? "copied" : "copy")}</button>
      {done && <button type="button" onClick={done}>{t("remove")}</button>}
    </div>
  );
}

/** In place of a surface that another tab of this browser has. */
export function Elsewhere({ claim }: { readonly claim: () => void }) {
  useNoField(true);
  const { t } = useMessages(messages);
  return (
    <div className="exo-editor">
      <div className="status">
        <div className="refused">
          <div role="status" className="said">{t("elsewhere")}</div>
          <button type="button" className="main" onClick={claim}>{t("useHere")}</button>
        </div>
      </div>
    </div>
  );
}
