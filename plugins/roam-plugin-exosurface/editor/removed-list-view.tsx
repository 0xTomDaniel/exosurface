// The Removed list on the open surface: a button in its bar, and under it the blocks either side removed, their words, their
// comments and Put back. What is listed is removed-list.ts; this draws it and says what the person did.
import { type SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMe, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { repliesOn, shownWords, UnsentSlot } from "../unsent-comments.ts";
import type { Ref } from "./blocks.ts";
import { BarButton } from "./exo-more.tsx";
import { Bubble } from "./comments.tsx";
import { threadsFrom } from "./live-threads.ts";
import { type Removed, type RemovedEntry, removedEntries } from "./removed-list.ts";
import type { PersonId } from "./threads.ts";
import "./removed-list.css";

interface Props {
  readonly session: SessionId;
  /** Newest first, as the document last told them. */
  readonly removed: readonly Removed[];
  /** The blocks on the surface. */
  readonly standing: ReadonlySet<Ref>;
  /** Puts one back and resolves once that is decided. Absent for a person who may not edit. */
  readonly onPutBack: ((ref: Ref) => Promise<unknown>) | undefined;
  /** The rows of what Exo did for a line that is gone. */
  readonly answers: (ref: Ref) => ReactNode;
}

export function RemovedList({ session, removed, standing, onPutBack, answers }: Props) {
  const me = useMe();
  const hold = useHeld(SurfaceThreads, { session }, ["messages", "resolved", "joined", "mine"]);
  const [unsent] = usePageSlot(UnsentSlot, session);
  const person = me?.kind === "person" ? me.person : null;
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const entries = useMemo(
    () => (data === undefined || person === null ? [] : removedEntries({ removed, standing, threads: threadsFrom(data, person), drafts: shownWords(unsent, data.joined), replies: repliesOn(unsent, data.joined) })),
    [data, person, removed, standing, unsent],
  );
  return entries.length === 0 ? null : <Listed entries={entries} person={person} onPutBack={onPutBack} answers={answers} />;
}

const keyOf = ({ ref }: RemovedEntry) => ref ?? "";
/** The line itself, and those inside it whose comments stand under it. */
const linesOf = ({ ref, threads }: RemovedEntry) => [...new Set([...(ref === null ? [] : [ref]), ...threads.map(({ block }) => block)])];

function Listed({ entries, person, onPutBack, answers }: { readonly entries: readonly RemovedEntry[]; readonly person: PersonId | null } & Pick<Props, "onPutBack" | "answers">) {
  const [isOpen, setOpen] = useState(false);
  const [read, setRead] = useState<string | null>(null);
  /** On their way back: a second press would be a second act. */
  const [going, setGoing] = useState<ReadonlySet<Ref>>(new Set());
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!isOpen) return;
    panel.current?.querySelector("button")?.focus({ preventScroll: true });
    const outside = ({ target }: PointerEvent) => {
      if (target instanceof Node && !panel.current?.contains(target) && !button.current?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside, { capture: true });
    return () => { document.removeEventListener("pointerdown", outside, { capture: true }); };
  }, [isOpen]);
  const putBack = (ref: Ref) => {
    if (onPutBack === undefined) return;
    setOpen(false);
    setGoing((was) => new Set([...was, ref]));
    void onPutBack(ref).finally(() => { setGoing((was) => new Set([...was].filter((one) => one !== ref))); });
  };
  const name = `Removed ${String(entries.length)}`;
  return (
    <>
      <BarButton id="removed" name={name}><button ref={button} type="button" aria-haspopup="dialog" aria-expanded={isOpen} onClick={() => { setOpen(!isOpen); }}>Removed <span className="count">{entries.length}</span></button></BarButton>
      {isOpen && (
        <div ref={panel} className="gone" role="dialog" aria-label="Removed blocks" onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          setOpen(false);
          button.current?.focus();
        }}>
          {entries.map((entry) => {
            const { ref } = entry;
            const isRead = read === keyOf(entry);
            return (
              <div key={keyOf(entry)} className="it">
                <button type="button" className="open" aria-label={`${isRead ? "Hide" : "Show"} ${entry.words}`} aria-expanded={isRead} onClick={() => { setRead(isRead ? null : keyOf(entry)); }}>
                  <span>{entry.words}</span>
                  <div className="dim">{aboutOf(entry)}</div>
                </button>
                {ref !== null && onPutBack && <button type="button" aria-label={`Put back: ${entry.words}`} disabled={going.has(ref)} onClick={() => { putBack(ref); }}>Put back</button>}
                {isRead && <Said {...entry} person={person} />}
                {isRead && linesOf(entry).map((line) => <Fragment key={line}>{answers(line)}</Fragment>)}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function aboutOf({ threads, unsent, when }: RemovedEntry): string {
  const comments = threads.reduce((sum, { messages }) => sum + messages.length, 0);
  return [
    ...(comments > 0 ? [comments === 1 ? "1 comment" : `${String(comments)} comments`] : []),
    ...(unsent.length > 0 ? ["Not sent"] : []),
    ...(when === null ? [] : [new Date(when).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })]),
  ].join(" · ");
}

function Said({ threads, unsent, person }: RemovedEntry & { readonly person: PersonId | null }) {
  if (threads.length + unsent.length === 0) return null;
  return (
    <div className="full">
      {threads.map(({ id, messages }) => (
        <div key={id} className="talks">
          {messages.map((message) => <Bubble key={message.id} message={message} person={person} agent="Exo" fresh={false} />)}
        </div>
      ))}
      {unsent.map((words, at) => <Unsent key={at} words={words} />)}
    </div>
  );
}

function Unsent({ words }: { readonly words: string }) {
  const said = useRef<HTMLParagraphElement>(null);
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
    <div role="group" aria-label="Not sent">
      <div className="dim">Not sent</div>
      <p ref={said}>{words}</p>
      <button type="button" onClick={() => { void copy(); }}>{copied ? "Copied" : "Copy"}</button>
    </div>
  );
}
