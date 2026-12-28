// The outline of the open surface: a button, and under it the headings, each under its parent; choosing one leads there. What is
// listed and what a fold hides is folding.ts and folds.ts; this draws it, and tells the folds which replies are new to this person.
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { SurfaceThreads } from "../surface-threads-contract.ts";
import { useBarPanel } from "./bar-panel.ts";
import type { Ref } from "./blocks.ts";
import { BarButton } from "./exo-more.tsx";
import type { OutlineEntry } from "./folding.ts";
import type { Folds } from "./folds.ts";
import { threadsFrom } from "./live-threads.ts";
import { type ThreadId, threadsOn, threadToOpen, unreadIn } from "./threads.ts";
import { withoutMarks } from "./word-marks.ts";
import "./outline.css";

interface Props {
  readonly folds: Folds;
  readonly session: SessionId;
  /** Opens a thread on a line. */
  readonly onReplies: (block: Ref, thread: ThreadId) => void;
}

export function SurfaceOutline({ folds, session, onReplies }: Props) {
  const [isOpen, setOpen] = useState(false);
  /** Opened by a key: the focus goes along. By a press the cursor stays in the line it is in. */
  const byKey = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLElement>(null);
  useReplies({ folds, session, onReplies });
  useBarPanel(isOpen, useCallback(() => { setOpen(false); }, []), panel, button);
  useLayoutEffect(() => {
    const all = panel.current;
    if (!isOpen || !all) return;
    const here = all.querySelector<HTMLElement>("[aria-current]");
    if (here) all.scrollTop += here.getBoundingClientRect().top - all.getBoundingClientRect().top - (all.clientHeight - here.offsetHeight) / 2;
  }, [isOpen]);
  useEffect(() => {
    if (isOpen && byKey.current) (panel.current?.querySelector<HTMLElement>("[aria-current]") ?? panel.current?.querySelector("button"))?.focus();
  }, [isOpen]);
  return (
    <>
      <BarButton id="outline" name="Outline"><button ref={button} type="button" aria-expanded={isOpen} onMouseDown={(event) => { event.preventDefault(); }} onClick={({ detail }) => {
        byKey.current = detail === 0;
        setOpen(!isOpen);
      }}>Outline</button></BarButton>
      {isOpen && (
        <nav ref={panel} className="outline" aria-label="Outline">
          <Headings folds={folds} onChoose={(ref) => {
            setOpen(false);
            // The drawing has a React root of its own, which draws at once: not while this one is at work.
            queueMicrotask(() => { void folds.goTo(ref); });
          }} />
        </nav>
      )}
    </>
  );
}

function Headings({ folds, onChoose }: { readonly folds: Folds; readonly onChoose: (ref: Ref) => void }) {
  const entries = useSyncExternalStore(folds.subscribe, folds.outline);
  const [here] = useState(() => folds.current());
  if (entries.length === 0) return <p>No headings yet</p>;
  const listed = (all: readonly OutlineEntry[]) => (
    <ul>
      {all.map(({ ref, words, isFolded, fresh, under }) => (
        <li key={ref}>
          <button type="button" aria-current={ref === here ? "location" : undefined} onClick={() => { onChoose(ref); }}>
            <span className="words">{withoutMarks(words).trim() || "Empty heading"}</span>
            {isFolded && <small>folded</small>}
            {fresh > 0 && <span className="fresh">{`${String(fresh)} new`}</span>}
          </button>
          {under.length > 0 && listed(under)}
        </li>
      ))}
    </ul>
  );
  return listed(entries);
}

/** Tells the folds how many replies are new to this person on each line, and how they are opened. */
function useReplies({ folds, session, onReplies }: Props): void {
  const me = useMe();
  const hold = useHeld(SurfaceThreads, { session }, ["messages", "resolved", "joined", "mine"]);
  const data = hold.kind === "ready" ? hold.held.data : undefined;
  const person = me?.kind === "person" ? me.person : undefined;
  const fresh = useMemo(() => {
    const all = new Map<Ref, { readonly count: number; readonly thread: ThreadId | null }>();
    if (data === undefined || person === undefined) return all;
    const threads = threadsFrom(data, person);
    for (const ref of new Set(threads.messages.map(({ block }) => block))) {
      const count = threadsOn(threads, ref).reduce((sum, thread) => sum + unreadIn(threads, thread, person), 0);
      if (count > 0) all.set(ref, { count, thread: threadToOpen(threads, ref, person) });
    }
    return all;
  }, [data, person]);
  const open = useRef(onReplies);
  useLayoutEffect(() => { open.current = onReplies; });
  useEffect(() => {
    folds.tell(new Map([...fresh].map(([ref, { count }]) => [ref, count])), (block) => {
      const thread = fresh.get(block)?.thread;
      if (thread) open.current(block, thread);
    });
  }, [folds, fresh]);
}
