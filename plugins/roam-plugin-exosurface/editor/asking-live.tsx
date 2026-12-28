// Asking Exo at the circle on the open surface. What a person writes there, and what they sent whose answer is not in, is on
// their device: each block has its own words, and a refused question comes back to where it was written. The input is asking.tsx.
import { arr, bool, map, nullable, obj, opt, type SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Settled } from "../deliver.ts";
import { type About, Asking, type AskingAt, broughtTo } from "./asking.tsx";
import "./asking.css";
import { followLines, type LineAsk, OWN_LINE } from "./asking-line.ts";
import type { Ref } from "./blocks.ts";

/** The stored form, version 1: fields are only added, each `opt`, or a browser's older record is refused and its words are lost. */
const Asks = obj({
  words: map(str()),
  /** The questions on their way. */
  sent: arr(obj({
    /** The act's own id, the same when it is sent again. */
    cause: str(),
    /** null: it is about the whole surface. */
    block: nullable(str()),
    /** A comment on its block, in a thread of its own; null: the block is itself the request, or a line is made for it. */
    comment: nullable(obj({ message: str(), thread: str() })),
    /** Where the words for the whole surface are to stand on it, as a new line `ref`. */
    line: opt(obj({ ref: str(), parent: nullable(str()), before: nullable(str()) })),
    text: str(),
    /** What the person finished before it, which goes along. */
    finished: arr(str()),
  })),
  /** On this surface, when it was new, the input opened by itself, or the person was at work first. */
  met: opt(bool()),
});
type Asks = Readonly<Static<typeof Asks>>;
export type SentAsk = Readonly<Asks["sent"][number]>;
/** How long the circle is there alone on a new surface. */
const MEET_MS = 1200;

/** One for each surface: only one page of a browser has it open. */
const AsksSlot = plugin("exosurface.surfaces").pageSlot<Asks>("asks", {
  initial: { words: {}, sent: [] },
  stored: { version: 1, schema: Asks, evict: "last" },
});

/** The block the person is in: its line or a field of it, or the comments open under it. */
function blockIn(box: HTMLElement | null): About {
  const active = document.activeElement;
  if (!box?.contains(active)) return null;
  // The comments of a row stand in its drawing's block.
  const own = active?.closest(".thread") ? null : active?.closest<HTMLElement>(".b");
  return (own ?? box.querySelector<HTMLElement>(".b.about"))?.dataset["id"] ?? null;
}
/** Room for one line above the circle. */
const LINE = 40;
/** Where a new line is in view: the lowest place between two of the surface's own blocks that is above the circle. Its last block counts for nothing while it is empty: it may be the line to write in, which is in no document. */
function placeInView(box: HTMLElement | null, wordsOf: (ref: Ref) => string): { readonly parent: null; readonly before: Ref | null } {
  const blocks = [...(box?.children ?? [])].flatMap((one) => (one instanceof HTMLElement && one.dataset["id"] !== undefined && one.checkVisibility() ? [{ ref: one.dataset["id"], at: one.getBoundingClientRect() }] : []));
  const last = blocks.at(-1);
  if (last !== undefined && wordsOf(last.ref).trim() === "") blocks.pop();
  const end = (box?.parentElement?.querySelector(".foot")?.getBoundingClientRect().top ?? innerHeight) - LINE;
  if ((blocks.at(-1)?.at.bottom ?? 0) <= end) return { parent: null, before: null };
  return { parent: null, before: (blocks.findLast(({ at }) => at.top <= end) ?? blocks[0])?.ref ?? null };
}
const isTyping = () => document.activeElement?.matches("input, textarea, [contenteditable]:not([contenteditable=false])") === true;

export interface AskExoProps {
  readonly session: SessionId;
  /** What the blocks stand in, each a `.b` with its ref in `data-id`. */
  readonly box: HTMLElement | null;
  readonly wordsOf: (ref: Ref) => string;
  /** Nothing was ever on the surface, and the person may write on it. */
  readonly isNew: boolean;
  /** Sends one, once however often it is given; another function once it goes another way. Absent: not now. */
  readonly send: ((ask: SentAsk) => Promise<Settled>) | undefined;
  readonly newId: () => string;
  /** This line went to Exo as a request. */
  readonly asked: (ref: Ref) => void;
  /** What the person finished and Exo has not heard of, to go along. */
  readonly takeAlong: () => readonly Ref[];
  /** A question sent on this page is there now, in this new thread. */
  readonly posted: (block: Ref, thread: string) => void;
  /** How one ended, for the person to be told why it was not taken. */
  readonly ended: (end: Settled) => void;
  readonly children: ReactNode;
}

export function AskExo({ session, box, wordsOf, isNew, send, newId, asked, takeAlong, posted, ended, children }: AskExoProps) {
  const [asks, setAsks] = usePageSlot(AsksSlot, session);
  const [at, setAt] = useState<AskingAt>({ about: null, open: false });
  const follow = async (ask: SentAsk, end: Promise<Settled>) => {
    const how = await end;
    // The next page that has the surface sends it.
    if (how.how === "unknown") return;
    setAsks(({ words, sent, ...was }) => ({
      ...was,
      words: how.how === "refused" ? broughtTo(words, ask.block, ask.text) : words,
      sent: sent.filter(({ cause }) => cause !== ask.cause),
    }));
    ended(how);
    if (how.how !== "refused") return;
    setAt((was) => (was.open ? was : { about: ask.block, open: true, quiet: isTyping() }));
  };
  const again = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    again.current = () => { if (send) for (const ask of asks.sent) void follow(ask, send(ask)); };
  });
  const ask = (about: Pick<SentAsk, "block" | "comment" | "line">, text: string, isInLine = false) => {
    if (send === undefined) return;
    const one = { cause: newId(), ...about, text, finished: [...takeAlong()] };
    setAsks((was) => ({ ...was, sent: [...was.sent, one] }));
    const end = send(one);
    void follow(one, end);
    void end.then(({ how }) => {
      // Not over a comment the person is writing meanwhile.
      const active = document.activeElement;
      if (how !== "answered" || one.block === null || !one.comment || active?.closest(".thread")) return;
      // Nor once they have gone on to another line: that would move the lines they aim at. One from a line opens only while the cursor is in that very line, not in another field of its row.
      const at = blockIn(box);
      if (isInLine ? at === one.block && active?.matches(OWN_LINE) : at === one.block || at === null) posted(one.block, one.comment.thread);
    });
  };
  const commentOn = (block: Ref) => ({ block, comment: { message: newId(), thread: newId() } });
  const inLine = useRef<{ can: () => boolean; ask: (one: LineAsk) => void }>({ can: () => false, ask: () => undefined });
  useLayoutEffect(() => {
    inLine.current = {
      can: () => send !== undefined,
      ask: (one) => {
        asked(one.ref);
        ask(one.whole ? { block: one.ref, comment: null } : commentOn(one.ref), one.text, true);
      },
    };
  });
  useEffect(() => (box ? followLines({ box, can: () => inLine.current.can(), ask: (one) => { inLine.current.ask(one); } }) : undefined), [box]);
  // What was on its way when the page before this one went: the server takes it once.
  useEffect(() => { again.current(); }, [send]);
  const meets = isNew && asks.met === undefined;
  useEffect(() => {
    if (!meets) return;
    const life = new AbortController();
    const met = () => { setAsks((was) => ({ ...was, met: true })); };
    // The cursor stands in the empty line by itself: only what the person does says that they are at work.
    for (const what of ["keydown", "beforeinput", "compositionstart", "pointerdown"]) addEventListener(what, met, { capture: true, signal: life.signal });
    const timer = setTimeout(() => {
      met();
      const active = document.activeElement;
      const from = active instanceof HTMLElement && box?.contains(active) ? active : undefined;
      setAt({ about: null, open: true, quiet: from === undefined && isTyping(), from });
    }, MEET_MS);
    return () => {
      life.abort();
      clearTimeout(timer);
    };
  }, [meets, box, setAsks]);
  return (
    <Asking
      agent="Exo"
      whole="surface"
      at={at}
      onAt={setAt}
      here={() => blockIn(box)}
      wordsOf={wordsOf}
      unsent={asks.words}
      onUnsent={(change) => { setAsks((was) => ({ ...was, words: change(was.words) })); }}
      onSend={send && ((about, text) => {
        ask(about === null ? { block: null, comment: null, line: { ref: newId(), ...placeInView(box, wordsOf) } } : commentOn(about), text);
      })}
    >
      {children}
    </Asking>
  );
}
