// The input at Exo's circle: it says what the words will be about, a block or the whole surface, and keeps the unsent ones of
// each. It draws what it is given and says what the person did; where the words are kept and sent is decided outside.
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef } from "react";
import type { Ref } from "./blocks.ts";
import { whileSeen } from "./seen.ts";
import { withoutMarks } from "./word-marks.ts";

/** What the words are about; null: the whole surface. */
export type About = Ref | null;
/** The words not sent yet, by what they are about. */
export type UnsentAsks = Readonly<Record<string, string>>;
/** Whether the input is open, and what it is or was last about. */
export interface AskingAt {
  readonly about: About;
  readonly open: boolean;
  /** It opened without the person asking for it, who is typing elsewhere: the cursor stays there. */
  readonly quiet?: boolean;
  /** It opened without the person asking for it, and took the cursor from here: closed by hand, it gives it back. */
  readonly from?: HTMLElement | undefined;
}

/** No ref is empty. */
const keyOf = (about: About) => about ?? "";
const unsentOn = (asks: UnsentAsks, about: About): string => asks[keyOf(about)] ?? "";
function writtenOn(asks: UnsentAsks, about: About, words: string): UnsentAsks {
  const others = Object.entries(asks).filter(([key]) => key !== keyOf(about));
  return Object.fromEntries(words === "" ? others : [...others, [keyOf(about), words]]);
}
/** Words that come to where others may stand already go in front of those: neither are lost. */
export function broughtTo(asks: UnsentAsks, about: About, words: string): UnsentAsks {
  const there = unsentOn(asks, about);
  return writtenOn(asks, about, there.trim() === "" ? words : words.trim() === "" ? there : `${words}\n${there}`);
}

export interface AskingProps {
  /** What the agent is called here, and what the blocks stand on. */
  readonly agent: string;
  readonly whole: "page" | "surface";
  readonly at: AskingAt;
  readonly onAt: (at: AskingAt) => void;
  /** The block the person is in. */
  readonly here: () => About;
  /** The words of a block. With none, or with the block gone, there is only the whole surface to be about. */
  readonly wordsOf: (ref: Ref) => string;
  readonly unsent: UnsentAsks;
  readonly onUnsent: (change: (was: UnsentAsks) => UnsentAsks) => void;
  /** The words are no longer in the input: whoever cannot send them brings them back (`broughtTo`). Absent: nothing can be sent now, and they stay. */
  readonly onSend: ((about: About, words: string) => void) | undefined;
  /** The circle itself; what it says is the button's description. */
  readonly children: ReactNode;
}

export function Asking({ agent, whole, at, onAt, here, wordsOf, unsent, onUnsent, onSend, children }: AskingProps) {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const go = useRef<HTMLButtonElement>(null);
  const circle = useId();
  const about = at.about !== null && wordsOf(at.about).trim() !== "" ? at.about : null;
  const words = unsentOn(unsent, about);

  /** The words written go along. */
  const toWhole = (from: Ref) => {
    onUnsent((was) => broughtTo(writtenOn(was, from, ""), null, unsentOn(was, from)));
    onAt({ about: null, open: true });
  };
  const close = () => { onAt({ about, open: false }); };
  const shut = () => {
    close();
    (at.from?.isConnected ? at.from : go.current)?.focus({ preventScroll: true });
  };
  const press = () => {
    if (at.open) shut();
    else onAt({ about: here(), open: true });
  };
  const send = () => {
    const said = words.trim();
    if (said === "" || onSend === undefined) return;
    onUnsent((was) => writtenOn(was, about, ""));
    close();
    onSend(about, said);
  };

  useLayoutEffect(() => {
    if (!at.open || at.quiet) return;
    box.current?.focus({ preventScroll: true });
    box.current?.setSelectionRange(box.current.value.length, box.current.value.length);
  }, [at.open, at.quiet]);
  // As each draw has them, for the listeners and for a block that goes while the person writes about it.
  const now = useRef({ press, close, toWhole });
  useLayoutEffect(() => { now.current = { press, close, toWhole }; });
  const gone = at.open && about === null ? at.about : null;
  useEffect(() => { if (gone !== null) now.current.toWhole(gone); }, [gone]);
  const isEmptyOpen = at.open && words.trim() === "";
  useEffect(() => {
    const life = new AbortController();
    const { signal } = life;
    addEventListener("keydown", whileSeen(() => root.current, (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "j") return;
      event.preventDefault();
      now.current.press();
    }), { signal });
    if (isEmptyOpen) addEventListener("pointerdown", ({ target }) => {
      if (!(target instanceof Node && root.current?.contains(target))) now.current.close();
    }, { capture: true, signal });
    return () => { life.abort(); };
  }, [isEmptyOpen]);

  return (
    <div className="asking" ref={root}>
      <div className="box" hidden={!at.open}>
        <div className="top">
          <span className="what">{about === null ? `About the whole ${whole}` : `About: ${withoutMarks(wordsOf(about))}`}</span>
          {about !== null && <button type="button" onClick={() => { toWhole(about); box.current?.focus(); }}>{`Whole ${whole}`}</button>}
        </div>
        <div className="in">
          <textarea
            ref={box}
            rows={1}
            maxLength={4000}
            aria-label={`Ask ${agent}`}
            placeholder={`Ask or tell ${agent} anything`}
            value={words}
            onChange={({ currentTarget: { value } }) => { onUnsent((was) => writtenOn(was, about, value)); }}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              } else if (event.key === "Escape") {
                event.preventDefault();
                shut();
              }
            }}
          />
          <button type="button" className="main" onClick={send}>Send</button>
        </div>
      </div>
      <button
        type="button"
        className="go"
        ref={go}
        aria-expanded={at.open}
        aria-label={`Ask ${agent}`}
        aria-describedby={circle}
        title={`Ask ${agent} (Cmd+J or Ctrl+J)`}
        // The person stays in their line until the input opens: that is what it is about.
        onPointerDown={(event) => { event.preventDefault(); }}
        onClick={press}
      >
        <span id={circle} className="circle">{children}</span>
      </button>
    </div>
  );
}
