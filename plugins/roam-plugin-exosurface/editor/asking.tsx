// Exo's one field: the circle, opened up. In it a person asks Exo, comments on a block and replies in a thread; what the words
// are stands as a pill inside it. It draws what it is given and says what the person did; whose words they are, where they are
// kept and how they are sent is decided outside.
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import { messages } from "../messages.ts";
import type { Ref } from "./blocks.ts";
import { whileSeen } from "./seen.ts";
import type { ThreadId } from "./threads.ts";

/** What the words begin or go on: a thread on a block, made only when they are sent, or the one they answer. */
export type CommentTarget = { readonly to: "comment"; readonly block: Ref } | { readonly to: "reply"; readonly block: Ref; readonly thread: ThreadId };
type Target = { readonly to: "exo" } | CommentTarget;

/** Whether the field is open, and what it is or was last for. A new one each time it is opened. */
export interface FieldAt {
  readonly target: Target;
  readonly open: boolean;
  /** It opened without the person asking for it, who is typing elsewhere: the cursor stays there. */
  readonly quiet?: boolean;
  /** Closed by hand, it gives the cursor to this; else to the circle. */
  readonly back?: (() => HTMLElement | null | undefined) | undefined;
}
export const CLOSED: FieldAt = { target: { to: "exo" }, open: false };
/** For whoever leads the person elsewhere on the surface: as a press there does. */
export const shutField = (was: FieldAt): FieldAt => (was.open ? { target: was.target, open: false } : was);
export const isTyping = (): boolean => document.activeElement?.matches("input, textarea, [contenteditable]:not([contenteditable=false])") === true;
/** For words that come back: opens the field for them, unless it is open, and leaves the cursor of whoever is typing. */
export const offerField = (target: Target, back?: FieldAt["back"]) => (was: FieldAt): FieldAt => (was.open ? was : { target, open: true, quiet: isTyping(), back });

/** A press here is not elsewhere: in the foot, where the field is, or on what opens the field or leads elsewhere by itself, and closes the field itself where it has to. */
const DECIDE = ".foot, .marks, .menu, .news";
const isIn = (path: readonly EventTarget[], where: string) => path.some((one) => one instanceof Element && one.matches(where));

export interface AskingProps {
  /** What the agent is called here. */
  readonly agent: string;
  readonly at: FieldAt;
  readonly onAt: (change: FieldAt | ((was: FieldAt) => FieldAt)) => void;
  /** The circle, or its key: the person wants to ask Exo. */
  readonly onAsk: () => void;
  /** What the words are and are about. Absent: a request about the whole surface. */
  readonly pill: {
    readonly says: string;
    /** The field's name, where that says more than the pill. */
    readonly name?: string;
    /** The person wants to see what they write about. */
    readonly onPress: () => void;
    /** Takes the pill off. Absent: it stays. */
    readonly off: { readonly says: string; readonly onPress: () => void } | undefined;
  } | undefined;
  /** What has become of that meanwhile, or why the words were not taken. */
  readonly note: string | undefined;
  /** Other words of the person's that were not sent, and what brings them here. */
  readonly waits?: { readonly says: string; readonly show: string; readonly onShow: () => void } | undefined;
  readonly hint: string;
  readonly words: string;
  readonly onWords: (now: string) => void;
  /** What the button says that sends. */
  readonly sends: string;
  /** Whoever cannot send the words brings them back. Absent: nothing can be sent now, and they stay. */
  readonly onSend: ((words: string) => void) | undefined;
  /** Stands above the circle or the field, outside its border. */
  readonly line: ReactNode;
  /** The circle itself; what it says is the button's description. */
  readonly children: ReactNode;
}

export function Asking({ agent, at, onAt, onAsk, pill, note, waits, hint, words, onWords, sends, onSend, line, children }: AskingProps) {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [circle, noted] = [useId(), useId()];
  const { t } = useMessages(messages);
  /** What gets the cursor once the field is closed. */
  const back = useRef<FieldAt["back"]>(undefined);

  const shut = () => {
    back.current = at.back ?? (() => go.current);
    onAt(shutField);
  };
  const press = () => {
    if (at.open) shut();
    else onAsk();
  };
  const send = () => {
    const said = words.trim();
    if (said === "" || onSend === undefined) return;
    // Where a comment or a reply leaves the cursor, the comments decide.
    if (at.target.to === "exo") back.current = () => go.current;
    onAt(shutField);
    onSend(said);
  };

  useLayoutEffect(() => {
    if (!at.open || at.quiet) return;
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
  }, [at]);
  useEffect(() => {
    const { current: to } = back;
    back.current = undefined;
    if (!at.open && to) (to() ?? go.current)?.focus({ preventScroll: true });
  }, [at]);
  // As each draw has it, for the listeners.
  const now = useRef(press);
  useLayoutEffect(() => { now.current = press; });
  useEffect(() => {
    const life = new AbortController();
    addEventListener("keydown", whileSeen(() => root.current, (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      now.current();
    }), { signal: life.signal });
    return () => { life.abort(); };
  }, []);
  const { open } = at;
  useEffect(() => {
    if (!open) return;
    const life = new AbortController();
    const { signal } = life;
    /** Where the button went down: words selected in the field may end outside it. */
    let from: readonly EventTarget[] = [];
    addEventListener("pointerdown", (event) => { from = event.composedPath(); }, { capture: true, signal });
    // A click, which a finger that scrolls does not make. What it is on has had it by now, and may have opened the field anew.
    document.addEventListener("click", (event) => {
      const path = [...from, ...event.composedPath()];
      from = [];
      if (isIn(path, DECIDE)) return;
      onAt((was) => (was.target.to !== "exo" && isIn(path, ".thread") ? was : shutField(was)));
    }, { signal });
    return () => { life.abort(); };
  }, [open, onAt]);
  // Where a phone's keyboard lies over the page, not beside it, the field stands on the keyboard.
  useEffect(() => {
    const { visualViewport: seen } = window;
    const { current: asking } = root;
    if (!open || !seen || !asking) return;
    const life = new AbortController();
    const stand = () => {
      const { current: field } = box;
      // The cursor behind the last word stays in sight when there is room for fewer rows.
      if (field && field.selectionStart === field.value.length) field.scrollTop = field.scrollHeight;
      asking.style.setProperty("--under", `${String(seen.scale === 1 ? Math.max(0, Math.round(innerHeight - seen.height - seen.offsetTop)) : 0)}px`);
    };
    stand();
    for (const what of ["resize", "scroll"]) seen.addEventListener(what, stand, { signal: life.signal });
    return () => {
      life.abort();
      asking.style.removeProperty("--under");
    };
  }, [open]);

  return (
    <div className="asking" ref={root}>
      {line}
      <div
        className="box"
        hidden={!open}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          shut();
        }}
      >
        {pill && (
          // The cursor stays where the person writes.
          <div className="what" onMouseDown={(event) => { event.preventDefault(); }}>
            <button type="button" className="pill" onClick={pill.onPress}>{pill.says}</button>
            {pill.off && <button type="button" className="take-off" aria-label={pill.off.says} title={pill.off.says} onClick={pill.off.onPress}>×</button>}
          </div>
        )}
        <textarea
          ref={box}
          rows={1}
          maxLength={4000}
          aria-label={pill ? pill.name ?? pill.says : `Ask ${agent}`}
          aria-describedby={note === undefined ? undefined : noted}
          placeholder={hint}
          value={words}
          onChange={({ currentTarget: { value } }) => { onWords(value); }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              send();
            }
          }}
        />
        {waits && (
          <p className="unsent-too">
            <span role="status">{waits.says}</span> <button type="button" onClick={waits.onShow}>{waits.show}</button>
          </p>
        )}
        <div className="end">
          {note !== undefined && <p id={noted} className="note" role="alert">{note}</p>}
          <button type="button" className="close" title={t("fieldCloseWhy")} onClick={shut}>{t("fieldClose")}</button>
          <button type="button" className="main" disabled={onSend === undefined} onClick={send}>{sends}</button>
        </div>
      </div>
      <button
        type="button"
        className="go"
        ref={go}
        hidden={open}
        aria-expanded={open}
        aria-label={`Ask ${agent}`}
        aria-describedby={circle}
        title={`Ask ${agent} (Cmd+J or Ctrl+J)`}
        onClick={press}
      >
        <span id={circle} className="circle">{children}</span>
      </button>
    </div>
  );
}
