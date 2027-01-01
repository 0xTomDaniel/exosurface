// Exo's field on the open surface (asking.tsx) with the words of each thing it can be for, all on the person's device: a request
// to Exo here, a comment or a reply in unsent-comments.ts. A request is sent from here, also one from a line; what is sent as a
// comment or reply is surface-comments.tsx's to send.
import { arr, bool, map, nullable, obj, opt, type SessionId, type Static, str } from "@earendil-works/pi-roam/v1";
import { plugin, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";
import type { Settled } from "../deliver.ts";
import { messages } from "../messages.ts";
import { brought, keyOf, takenBack, UnsentSlot, written } from "../unsent-comments.ts";
import { Asking, type AskingProps, isTyping, offerField } from "./asking.tsx";
import { type AskedPage, useLeft } from "./asking-blocks.ts";
import * as drafts from "./asking-drafts.ts";
import "./asking.css";
import { followLines, type LineAsk, OWN_LINE } from "./asking-line.ts";
import type { Ref } from "./blocks.ts";

/** The stored form, version 1: fields are only added, each `opt`, or a browser's older record is refused and its words are lost. */
const Asks = obj({
  /** The request being written, at `WHOLE`. A browser may still have words by a block there: they were to be a comment on it. */
  words: map(str()),
  /** The blocks that request is about, as the person selected them. Absent or empty: the whole surface. */
  about: opt(arr(str())),
  /** Other requests that were not sent, about something else than that one. */
  waiting: opt(arr(obj({ text: str(), about: arr(str()) }))),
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
    /** The selected blocks it is about: it stands nowhere on the surface. */
    about: opt(arr(str())),
    text: str(),
    /** What the person finished before it, which goes along. */
    finished: arr(str()),
  })),
  /** On this surface, when it was new, the field opened by itself, or the person was at work first. */
  met: opt(bool()),
});
type Asks = Readonly<Static<typeof Asks>>;
export type SentAsk = Readonly<Asks["sent"][number]>;
const WHOLE = "";
const draftsIn = ({ words, about = [], waiting = [] }: Asks): drafts.Drafts => [{ text: words[WHOLE] ?? "", about }, ...waiting];
const keep = ({ words, ...was }: Asks, [{ text, about }, ...waiting]: drafts.Drafts): Asks => {
  const others = Object.entries(words).filter(([block]) => block !== WHOLE);
  return { ...was, words: Object.fromEntries(text === "" ? others : [...others, [WHOLE, text]]), about: [...about], waiting: waiting.map((one) => ({ text: one.text, about: [...one.about] })) };
};
/** How long the circle is there alone on a new surface. */
const MEET_MS = 1200;

/** One for each surface: only one page of a browser has it open. */
const AsksSlot = plugin("exosurface.surfaces").pageSlot<Asks>("asks", {
  initial: { words: {}, sent: [] },
  stored: { version: 1, schema: Asks, evict: "last" },
});

/** Asks and comments that were on their way go back to where they were written, unsent; gives the words of all that is unsent. */
export function useAllUnsent(session: SessionId): readonly string[] {
  const [asks, setAsks] = usePageSlot(AsksSlot, session);
  const [unsent, setUnsent] = usePageSlot(UnsentSlot, session);
  useEffect(() => {
    if (unsent.sent.length > 0) setUnsent((was) => was.sent.reduce(takenBack, was));
  }, [unsent.sent, setUnsent]);
  useEffect(() => {
    if (asks.sent.length === 0) return;
    setUnsent((was) => asks.sent.reduce((all, { block, text }) => (block === null ? all : brought(all, keyOf({ to: "comment", block }), text)), was));
    setAsks((was) => asks.sent.reduce(
      (all, { cause, block, text, about = [] }) => ({ ...(block === null ? keep(all, drafts.cameBack(draftsIn(all), { text, about })) : all), sent: all.sent.filter((one) => one.cause !== cause) }), was));
  }, [asks.sent, setAsks, setUnsent]);
  return [...Object.values(unsent.words), ...draftsIn(asks).map(({ text }) => text)].filter((words) => words.trim() !== "");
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

/** What the comments know and do of the comment or reply that the field is for. What the field says and offers then is decided here. */
export interface TargetNow {
  /** The words of the block, or those answered. */
  readonly words: string;
  /** What has become of the block or thread. */
  readonly is: "there" | "resolved" | keyof typeof GONE;
  /** Why it was not taken when it was sent. */
  readonly refused: string | undefined;
  /** Absent: not now, as before the page is connected. */
  readonly send: ((words: string) => void) | undefined;
  /** Leads to the block or thread. */
  readonly show: () => void;
}
const GONE = {
  "line gone": { note: "fieldLineGone", off: "fieldLineOff" },
  "thread gone": { note: "fieldThreadGone", off: "fieldThreadOff" },
} as const;

export interface AskExoProps extends Pick<AskingProps, "at" | "onAt" | "line"> {
  readonly session: SessionId;
  /** What the blocks stand in, each a `.b` with its ref in `data-id`. */
  readonly box: HTMLElement | null;
  readonly wordsOf: (ref: Ref) => string;
  /** Where the person selects blocks. Undefined until it is there. */
  readonly page: AskedPage | undefined;
  /** Gets what opens the field for a request, about the blocks selected then if there are any. */
  readonly opener: RefObject<(() => void) | null>;
  /** Nothing was ever on the surface, and the person may write on it. */
  readonly isNew: boolean;
  /** Sends one, once however often it is given; another function once it goes another way. Absent: not now. */
  readonly send: ((ask: SentAsk) => Promise<Settled>) | undefined;
  readonly newId: () => string;
  /** The words of a request in the field, at each letter. */
  readonly wrote: (words: string) => void;
  /** This line went to Exo as a request. */
  readonly asked: (ref: Ref) => void;
  /** What the person finished and Exo has not heard of, to go along. */
  readonly takeAlong: () => readonly Ref[];
  /** A question sent on this page is there now, in this new thread. */
  readonly posted: (block: Ref, thread: string) => void;
  /** How one ended, for the person to be told why it was not taken. */
  readonly ended: (end: Settled) => void;
  /** Undefined until the comments are there. */
  readonly now: TargetNow | undefined;
  readonly children: ReactNode;
}

export function AskExo({ session, box, wordsOf, page, opener, isNew, send, newId, wrote, asked, takeAlong, posted, ended, at, onAt, now, line, children }: AskExoProps) {
  const [asks, setAsks] = usePageSlot(AsksSlot, session);
  const [unsent, setUnsent] = usePageSlot(UnsentSlot, session);
  const { t } = useMessages(messages);
  const { target } = at;
  const [draft, ...waiting] = draftsIn(asks);
  const about = draft.about.length > 0 ? draft.about : undefined;
  const change = (to: (was: drafts.Drafts) => drafts.Drafts) => { setAsks((was) => keep(was, to(draftsIn(was)))); };
  const { refs: left, words: onlyWords = "" } = useLeft(page, about ?? []);
  const askNow = () => {
    const chosen = page?.chosen() ?? [];
    // Selected anew, they take the place of those before; with none selected those stay.
    change(([now, ...others]) => (chosen.length > 0 ? [{ ...now, about: chosen }, ...others] : drafts.isBegun(now) ? [now, ...others] : drafts.next([now, ...others])));
    onAt({ target: { to: "exo" }, open: true });
  };
  useImperativeHandle(opener, () => askNow);
  /** What the person has selected now, for an answer that comes later. */
  const selected = useRef<() => readonly Ref[]>(() => []);
  useLayoutEffect(() => { selected.current = () => page?.chosen() ?? []; });
  const follow = async (ask: SentAsk, end: Promise<Settled>) => {
    const how = await end;
    // The next page that has the surface sends it.
    if (how.how === "unknown") return;
    const { block } = ask;
    if (how.how === "refused" && block !== null) setUnsent((was) => brought(was, keyOf({ to: "comment", block }), ask.text));
    const chosen = selected.current();
    setAsks((all) => {
      const was = { ...all, sent: all.sent.filter(({ cause }) => cause !== ask.cause) };
      if (how.how !== "refused" || block !== null) return was;
      const [now, ...others] = draftsIn(was);
      // Blocks that are selected are for the next request, also before the field is opened for it.
      const here = drafts.isBegun(now) || chosen.length === 0 ? now : { ...now, about: chosen };
      return keep(was, drafts.cameBack([here, ...others], { text: ask.text, about: ask.about ?? [] }));
    });
    ended(how);
    if (how.how !== "refused") return;
    onAt(offerField(block === null ? { to: "exo" } : { to: "comment", block }));
  };
  const again = useRef<() => void>(() => undefined);
  useLayoutEffect(() => {
    again.current = () => { if (send) for (const ask of asks.sent) void follow(ask, send(ask)); };
  });
  const ask = (what: Pick<SentAsk, "block" | "comment" | "line" | "about">, text: string, from: (was: Asks) => Asks = (was) => was) => {
    if (send === undefined) return;
    const one = { cause: newId(), ...what, text, finished: [...takeAlong()] };
    setAsks((was) => ({ ...from(was), sent: [...was.sent, one] }));
    const end = send(one);
    void follow(one, end);
    void end.then(({ how }) => {
      // Only while the cursor is in that very line, not in another field of its row: elsewhere it would move the lines the person aims at.
      const { activeElement: active } = document;
      if (how === "answered" && one.block !== null && one.comment && active?.matches(OWN_LINE) && active.closest<HTMLElement>(".b")?.dataset["id"] === one.block) posted(one.block, one.comment.thread);
    });
  };
  const commentOn = (block: Ref) => ({ block, comment: { message: newId(), thread: newId() } });
  const inLine = useRef<{ can: () => boolean; ask: (one: LineAsk) => void }>({ can: () => false, ask: () => undefined });
  useLayoutEffect(() => {
    inLine.current = {
      can: () => send !== undefined,
      ask: (one) => {
        asked(one.ref);
        ask(one.whole ? { block: one.ref, comment: null } : commentOn(one.ref), one.text);
      },
    };
  });
  useEffect(() => (box ? followLines({ box, can: () => inLine.current.can(), ask: (one) => { inLine.current.ask(one); } }) : undefined), [box]);
  // What was on its way when the page before this one went: the server takes it once.
  useEffect(() => { again.current(); }, [send]);
  const isOld = Object.keys(asks.words).some((block) => block !== WHOLE);
  useEffect(() => {
    if (!isOld) return;
    setUnsent((was) => Object.entries(asks.words).reduce((all, [block, words]) => (block === WHOLE ? all : brought(all, keyOf({ to: "comment", block }), words)), was));
    setAsks(({ words, ...was }) => ({ ...was, words: Object.fromEntries(Object.entries(words).filter(([block]) => block === WHOLE)) }));
  }, [isOld, asks.words, setAsks, setUnsent]);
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
      onAt((was) => (was.open ? was : { target: { to: "exo" }, open: true, quiet: from === undefined && isTyping(), back: () => (from?.isConnected ? from : null) }));
    }, MEET_MS);
    return () => {
      life.abort();
      clearTimeout(timer);
    };
  }, [meets, box, setAsks, onAt]);
  const gone = now === undefined || now.is === "there" || now.is === "resolved" ? undefined : GONE[now.is];
  const blocks = onlyWords.trim() !== "" ? `“${onlyWords}”` : t("fieldBlocks", left.length);
  const takeOff = () => {
    change(([now, ...others]) => [{ ...now, about: [] }, ...others]);
    page?.endChoice();
  };
  const field = target.to === "exo"
    ? {
      pill: about && {
        says: blocks, name: t("fieldAskAbout", blocks),
        onPress: () => { page?.show(left); },
        off: { says: t("fieldBlocksOff", about.length), onPress: takeOff },
      },
      note: about && left.length < about.length ? t("fieldBlocksGone", about.length - left.length, left.length) : undefined, hint: t("fieldAsk"), sends: t("fieldSend"),
      waits: waiting.length === 0 ? undefined : {
        says: t("fieldWaits", waiting.length), show: t("fieldWaitsShow"),
        onShow: () => {
          change(drafts.next);
          // What is selected is not what the other is about.
          page?.endChoice();
          onAt({ target: { to: "exo" }, open: true });
        },
      },
      words: draft.text,
      onWords: (text: string) => {
        wrote(text);
        change(([now, ...others]) => [{ ...now, text }, ...others]);
      },
      onSend: about && left.length === 0 ? undefined : send && ((text: string) => {
        ask({ block: null, comment: null, ...(about ? { about: [...left] } : { line: { ref: newId(), ...placeInView(box, wordsOf) } }) }, text, (was) => keep(was, [{ text: "", about: [] }, ...draftsIn(was).slice(1)]));
        page?.endChoice();
      }),
    }
    : {
      pill: {
        says: `${t(target.to === "comment" ? "fieldComment" : "fieldReply")} “${now?.words ?? wordsOf(target.block)}”`,
        onPress: () => { now?.show(); },
        off: gone && {
          says: t(gone.off),
          onPress: () => {
            const key = keyOf(target);
            // There first, then gone here: never in neither.
            const text = unsent.words[key] ?? "";
            if (text.trim() !== "") change((was) => drafts.brought(was, { text, about: [] }));
            setUnsent((was) => written(was, key, ""));
            onAt({ target: { to: "exo" }, open: true });
          },
        },
      },
      note: gone ? t(gone.note) : now?.refused ?? (now?.is === "resolved" ? t("fieldResolved") : undefined), hint: t(target.to === "comment" ? "fieldCommentHint" : "fieldReplyHint"), sends: t(now?.is === "resolved" ? "fieldReopen" : "fieldSend"),
      words: unsent.words[keyOf(target)] ?? "",
      onWords: (words: string) => { setUnsent((was) => written(was, keyOf(target), words)); },
      onSend: gone ? undefined : now?.send,
    };
  return (
    <Asking agent={t("exo")} at={at} onAt={onAt} onAsk={askNow} line={line} {...field}>
      {children}
    </Asking>
  );
}
