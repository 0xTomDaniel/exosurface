// What a person has to know of their work on the surface, at the foot of the page, where it moves no line they read or type in:
// that it is not saved yet, why something was not taken, and words that could not go in, to copy.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { messages } from "../messages.ts";
import { type Offered, useLetters, type Why } from "./kept-text.tsx";
import { scrollerOf } from "./live-page.ts";

/** Saving is quicker than this when all is well. */
const LATE_MS = 3_000;

/** Whether `out` has been true for so long that the person is told. */
function useLate(out: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (!out) return;
    const timer = setTimeout(() => { setLate(true); }, LATE_MS);
    return () => {
      clearTimeout(timer);
      setLate(false);
    };
  }, [out]);
  return late;
}

/** How long a reason stands at least, so that it can be read. */
const READ_MS = 5_000;
/** Why an act of the person's was not taken. Told that an act went well (undefined), it goes, unless it is too new to have been read. */
export function useReason() {
  const [reason, setReason] = useState<{ readonly text: string; readonly at: number }>();
  const tell = useCallback((text: string | undefined) => {
    setReason((was) => (text !== undefined ? { text, at: Date.now() } : was && Date.now() - was.at < READ_MS ? was : undefined));
  }, []);
  return [reason?.text, tell] as const;
}

/** Nobody types under `bar`: when it comes or grows, or the cursor moves, the page goes up by as much of the cursor's line as lies under it. */
function useClearLine(bar: HTMLElement | null) {
  useEffect(() => {
    if (bar === null) return;
    const clear = () => {
      const field = document.activeElement, selection = getSelection();
      // Someone who selects, or holds the mouse down, moves the page on their own.
      if (!field?.matches(".exo-editor :is(.txt, input, textarea):not(:active)") || selection?.isCollapsed === false) return;
      const all = field.getBoundingClientRect();
      const caret = selection?.focusNode && field.contains(selection.focusNode) ? selection.getRangeAt(0).getBoundingClientRect() : all;
      // In a long text the cursor's own line counts. An empty one has no box of its own.
      const { top, bottom } = caret.height > 0 ? { top: caret.top, bottom: Math.min(caret.bottom + 8, all.bottom) } : all;
      const under = Math.ceil(bottom - bar.getBoundingClientRect().top);
      if (under > 0 && top < innerHeight) (scrollerOf(bar) ?? document.documentElement).scrollBy({ top: under, behavior: "instant" });
    };
    const grows = new ResizeObserver(clear);
    grows.observe(bar);
    const events = ["selectionchange", "click"] as const;
    for (const what of events) document.addEventListener(what, clear);
    return () => {
      grows.disconnect();
      for (const what of events) document.removeEventListener(what, clear);
    };
  }, [bar]);
}

const REASONS = { mayNotWrite: "mayNotWrite", gone: "gone", place: "noPlace", refused: "notSaved", unknown: "maybeSaved" } as const satisfies Record<Why, string>;

/** Stands inside `KeptLetters`. `waits`: an act of this page is not decided yet. `behind`: the page cannot get what others changed. `wrong`: why something was not taken or came to nothing, or the surface cannot be saved; the same words are said once. `children`: what else is offered there. */
export function StatusLine({ waits, behind, wrong, children }: { readonly children?: ReactNode; readonly waits: boolean; readonly behind: boolean; readonly wrong: readonly string[] }) {
  const { t } = useMessages(messages);
  const { unsaved, kept, offered, dismiss } = useLetters();
  const [bar, setBar] = useState<HTMLElement | null>(null);
  useClearLine(bar);
  const late = useLate(unsaved || waits);
  const old = useLate(behind);
  if (!children && !late && !old && kept && wrong.length === 0 && offered.length === 0) return null;
  return (
    <div className="status" ref={setBar}>
      {children}
      {[...new Set(wrong)].map((why) => <div role="alert" key={why}>{why}</div>)}
      {late && <div role="status">{t("notSavedYet")}</div>}
      {old && <div role="status">{t("behind")}</div>}
      {!kept && <div role="status">{t("lettersNotKept")}</div>}
      {offered.map((one) => <Refused key={one.id} {...one} done={() => { dismiss(one.id); }} />)}
    </div>
  );
}

function Refused({ words, why, done }: Offered & { readonly done: () => void }) {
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
      <button type="button" onClick={done}>{t("remove")}</button>
    </div>
  );
}

/** In place of a surface that another tab of this browser has. */
export function Elsewhere({ claim }: { readonly claim: () => void }) {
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
