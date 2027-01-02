// The page of a session's surface in Pi Roam: its live document, drawn and typed in by the editor (editor/live-page.ts). This file
// joins that to Pi Roam, and sends what a person presses. What a press sends is decided on the server: the page names the button alone.
import { BACKGROUND_CONTEXT, isChordError, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, NotAvailable, slotOf, useAction, useHeld, useHost, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { type Report, SurfaceActs, SurfaceReport } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot, type Waits } from "./deliver.ts";
import { SurfaceDocument } from "./document-contract.ts";
import { CLOSED } from "./editor/asking.tsx";
import { AskExo, type SentAsk, type TargetNow } from "./editor/asking-live.tsx";
import type { Ref } from "./editor/blocks.ts";
import { CommentPlaces } from "./editor/comment-places.ts";
import { SurfaceRemoved, useExoMarks, useRound } from "./editor/exo-marks-live.tsx";
import { DoingLine, useActivity, useWrites } from "./editor/doing-line.tsx";
import { useExoCursor } from "./editor/exo-cursor-live.tsx";
import { BarButton } from "./editor/exo-more.tsx";
import { askedOf, useQuestions } from "./editor/exo-asks.tsx";
import { ExoBar, ExoCircle } from "./editor/exo-status.tsx";
import { KeptLetters, useKeptText, useLetters } from "./editor/kept-text.tsx";
import { useCursorBack, useNoField } from "./editor/cursor-back.ts";
import { useClearing } from "./editor/keeping-bar.tsx";
import { type LivePage, openLivePage, scrollerOf, type SentEdit, type Wanted } from "./editor/live-page.ts";
import { type PickCall, pickIn, sendPick } from "./editor/picking.ts";
import { type Looking, openLooking } from "./editor/looking.ts";
import type { NotDone, NotRead } from "./editor/values.ts";
import type { DiagramPlace } from "./editor/surface-drawing.tsx";
import type { SurfaceEditorProps } from "./editor/surface-editor.ts";
import { SurfaceOutline } from "./editor/outline.tsx";
import { putInTitle, SurfaceTitle } from "./editor/title.tsx";
import { actIn } from "./editor/receipt.ts";
import type { CauseState } from "./editor/exo-on-surface.ts";
import type { Suggested } from "./editor/suggestion.ts";
import { type BringBack, useVersions } from "./editor/versions.tsx";
import { Elsewhere, READ_MS, StatusLine, useClearLine, useLate, useNote, useReason, type Wrong } from "./editor/status-line.tsx";
import { messages } from "./messages.ts";
import { type OperateCall, type Operation, operateCall, WrittenSince } from "./operate-call.ts";
import { useModelLines, useSilence } from "./way-back/lines.tsx";
import { OwnPage, type OwnPlace } from "./own-page.tsx";
import { againAfter, SurfaceComments } from "./surface-comments.tsx";
import { AGAIN_MS } from "./surface-refused.tsx";

type Doc = Held<typeof SurfaceDocument, ["live"]>;
type Acts = Held<typeof SurfaceActs>;

type Letters = ReturnType<typeof useLetters>;
/** What the person finished before an act, and the revision the page had saved when it asked: none until the act is first sent. */
type Finished = Readonly<{ finished: readonly Ref[]; at?: number }>;
type PageCalls = Readonly<{
  press: Call<Readonly<{ cause: string; ref: string }> & Partial<Finished>, Awaited<ReturnType<Acts["plain"]["press"]>>>;
  comment: Call<Readonly<{ cause: string; message: string; text: string; on: Readonly<{ block: string; thread: string }> }> & Finished, Awaited<ReturnType<Acts["plain"]["comment"]>>>;
  request: Call<Readonly<{ cause: string; text: string; ref: string | null; line?: NonNullable<SentAsk["line"]> }> & Finished, Awaited<ReturnType<Acts["plain"]["request"]>>>;
  look: Call<Readonly<{ cause: string }> & Finished, Awaited<ReturnType<Acts["plain"]["look"]>>>;
  pick: PickCall;
  bringBack: Call<BringBack, Awaited<ReturnType<Acts["plain"]["bringBack"]>>>;
  operate: OperateCall;
}>;
const NOTHING: readonly Waits[] = [];

/** Sends the page's presses, looks and acts on the lines, and first what the pages before it left. None before the page's claim is answered. */
function useDelivery(session: SessionId, { page, lost }: OwnPlace, document: Doc, acts: Acts, letters: RefObject<Letters | null>, revision: RefObject<number>, notTold: RefObject<(finished: readonly Ref[]) => void>, since: WrittenSince) {
  const host = useHost();
  const { plain } = acts;
  const { operate: send } = document.plain;
  const [delivery, setDelivery] = useState<Delivery<PageCalls>>();
  // As one word: the same pages in a new list are no reason to open it again.
  const older = lost && JSON.stringify(lost);
  useEffect(() => {
    // This page's own, there before this runs. Without them no act goes, and none is dropped: nobody would get its words.
    const own = letters.current;
    if (older === undefined || own === null) return;
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    /** The words typed so far are saved first: the server offers and tells what is saved, and an act on the lines is on those words. */
    const ready = async <A,>(act: A) => {
      await own.allSaved();
      return act;
    };
    const asOf = async <A extends Partial<Finished>>(act: A): Promise<A> => {
      await ready(act);
      return act.finished === undefined ? act : { ...act, at: revision.current };
    };
    /** For each act that takes along what was finished before it, one that an older page left too: refused, that goes with this page's next look. */
    const along = { ready: asOf, dropped: ({ finished = [] }: Partial<Finished>) => { notTold.current(finished); } };
    // An older page's act too goes as this page's.
    const press: PageCalls["press"] = {
      ...along,
      send: ({ finished, ...act }, ctx) => plain.press({ ...act, ...(finished !== undefined && { finished: [...finished] }), page }, ctx),
    };
    const comment: PageCalls["comment"] = {
      ...along,
      send: ({ finished, ...act }, ctx) => plain.comment({ ...act, finished: [...finished], page }, ctx),
    };
    const request: PageCalls["request"] = {
      ...along,
      send: ({ finished, ...act }, ctx) => plain.request({ ...act, finished: [...finished], page }, ctx),
    };
    const look: PageCalls["look"] = {
      ready: asOf,
      send: ({ cause, finished, at = 0 }, ctx) => plain.look({ cause, finished: [...finished], at, page }, ctx),
    };
    const pick: PageCalls["pick"] = {
      ...along,
      send: ({ finished, picked, ...act }, ctx) => plain.pick({ ...act, picked: [...picked], finished: [...finished], page }, ctx),
    };
    const bringBack: PageCalls["bringBack"] = {
      ready,
      send: async (act, ctx) => {
        const told = await plain.bringBack({ ...act, page }, ctx);
        // Exo hears of it as of any finished change: what the act changed goes with this page's next look, also when an older page began it.
        if (told.ok) notTold.current(told.refs);
        return told;
      },
    };
    const calls = { press, pick, bringBack, comment, request, look, operate: { ready, ...operateCall(send, page, own, since) } };
    setDelivery(openDelivery<PageCalls>({ page, older: JSON.parse(older) as string[], recordOf: (one) => slotOf(host, WaitingActsSlot, `${session}:${one}`), calls }, context));
    return () => {
      setDelivery(undefined);
      cancel(new Error("the surface is no longer this page's"));
    };
  }, [host, session, page, older, plain, send, letters, revision, notTold, since]);
  const waiting = useSyncExternalStore(delivery?.subscribe ?? (() => () => undefined), delivery?.waiting ?? (() => NOTHING));
  return { delivery, waiting };
}

type Title = Pick<SurfaceEditorProps, "name" | "rename">;

export function SurfaceOf({ session: named, ...title }: SurfaceEditorProps) {
  const session = named as SessionId; // Its host's word for it: a plain string there, Pi Roam's own type here.
  return <OwnPage session={session}>{(place) => (place.open === false ? <Elsewhere claim={place.claim} /> : <Opened session={session} place={place} title={title} />)}</OwnPage>;
}

function Opened({ session, place, title }: { readonly session: SessionId; readonly place: OwnPlace; readonly title: Title }) {
  const document = useHeld(SurfaceDocument, { session }, ["live"]);
  const acts = useHeld(SurfaceActs, { session }, []);
  const report = useHeld(SurfaceReport, { session }, ["exo"]);
  useNoField([document, acts, report].some(({ kind }) => kind === "unavailable"));
  for (const hold of [document, acts, report]) {
    if (hold.kind === "unavailable") return <NotAvailable />;
    if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  }
  // Read here too: Pi Roam warns of a page that is left before the others are there, and never read what it holds.
  const live = document.kind === "ready" ? document.held.data.live : undefined;
  const exo = report.kind === "ready" ? report.held.data.exo : undefined;
  return live !== undefined && document.kind === "ready" && acts.kind === "ready" && exo !== undefined
    ? <Page session={session} place={place} title={title} document={document.held} acts={acts.held} exo={exo} />
    : null;
}

/** A component's calls for an effect: they are a new object whenever one starts or ends, which must not run the effect again. */
function useLatest<T>(now: T) {
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  }, [now]);
  return latest;
}

/** Holds one text open for the page, through the letters this device keeps. It draws nothing. `opening`: counts the texts that are not open yet. */
function OpenText({ on, block, slot, opening }: { readonly on: LivePage; readonly block: Ref; readonly slot: string; readonly opening: (change: (count: number) => number) => void }) {
  const text = useKeptText(block, slot);
  const isOpening = text.kind === "loading";
  useEffect(() => {
    if (!isOpening) return;
    opening((count) => count + 1);
    return () => { opening((count) => count - 1); };
  }, [isOpening, opening]);
  const open = text.kind === "open" ? text.session : undefined;
  const refused = text.kind === "failed" || text.kind === "none";
  useEffect(() => {
    if (refused) queueMicrotask(() => { on.refused(block, slot); });
  }, [on, refused, block, slot]);
  const typed = useLatest(text);
  useLayoutEffect(() => {
    if (open === undefined) return;
    let left = false;
    let leave = () => { left = true; };
    // The drawing cannot draw while this React is at work: the line would keep the words it had, until something else draws it.
    queueMicrotask(() => {
      if (left) return;
      const held = on.opened(block, slot, {
        now: () => open.text.toString(),
        edit: (from, to, words) => { if (typed.current.kind === "open") typed.current.edit(from, to, words); },
        mark: (at) => open.anchor(at, at + 1),
        rangeOf: (mark) => open.rangeOf(mark),
      });
      const stop = open.follow(() => { held.changed(); });
      leave = () => {
        stop();
        held.closed();
      };
    });
    return () => { leave(); };
  }, [on, open, block, slot, typed]);
  return null;
}
/** Gives the page's delivery the letters of the page's own claim. `acts`: the delivery's, and once none waits no line is still to come. */
function GiveLetters({ into, acts }: { readonly into: RefObject<Letters | null>; readonly acts: Delivery<PageCalls> | undefined }) {
  const letters = useLetters();
  useLayoutEffect(() => {
    into.current = letters;
  }, [into, letters]);
  useEffect(() => {
    if (acts === undefined) return;
    // Asked as it is now: one may have come since.
    const look = () => { if (acts.waiting().length === 0) letters.landed(); };
    look();
    return acts.subscribe(look);
  }, [acts, letters]);
  return null;
}

function Page({ session, place, title, document, acts, exo }: { readonly session: SessionId; readonly place: OwnPlace; readonly title: Title; readonly document: Doc; readonly acts: Acts; readonly exo: Report }) {
  const me = useMe();
  const person = useLatest(me?.kind === "person" ? me.person : undefined);
  const { t } = useMessages(messages);
  const { live } = document.data;
  const pressing = useAction(acts);
  const [said, setSaid] = useReason();
  const [note, setNote] = useNote();
  /** The newest press was made before the page had the surface. No reason of `said`: beside a press that went it would ask for a second one. */
  const [unsent, setUnsent] = useState(false);
  /** Why the surface cannot be read. */
  const [unread, setUnread] = useState<string>();
  const [behind, setBehind] = useState(false);
  const [opening, setOpening] = useState(0);
  // The store starts again only at a call, and a person whose lines are not open can make none.
  const isStopped = live.problem !== null && opening > 0;
  const { round } = document.plain;
  useEffect(() => {
    if (!isStopped) return;
    const again = setInterval(() => { round(BACKGROUND_CONTEXT).catch(() => undefined); }, AGAIN_MS);
    return () => { clearInterval(again); };
  }, [isStopped, round]);
  const letters = useRef<Letters>(null);
  const revision = useLatest(live.revision);
  const [comments] = useState(() => new CommentPlaces());
  const opener = useRef<((block: Ref, thread: string, sought?: boolean) => void) | null>(null);
  const asker = useRef<(() => void) | null>(null);
  const [field, setField] = useState(CLOSED);
  const [target, setTarget] = useState<TargetNow>();
  const looking = useRef<Looking>(null);
  const [listens, setListens] = useState(false);
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState<LivePage>();
  const isSilent = useSilence(session);
  const presence = useExoCursor(box, exo, isSilent, scrollerOf, page?.folds);
  const { held: exoCursor } = presence;
  const name = useRef<HTMLElement>(null);
  const [foot, setFoot] = useState<HTMLElement | null>(null);
  const [news, setNews] = useState<HTMLElement | null>(null);
  const [newsSays, setNewsSays] = useState<string>();
  useClearLine(foot);
  useCursorBack(page, session, letters);
  const [wanted, setWanted] = useState<readonly Wanted[]>([]);
  const [diagrams, setDiagrams] = useState<ReadonlyMap<string, DiagramPlace>>(new Map());
  /** Of acts that did not reach Exo, before the page asks for looks. */
  const untold = useRef<readonly Ref[]>([]);
  const notTold = (finished: readonly Ref[]) => {
    if (looking.current) looking.current.notTold(finished);
    else untold.current = [...untold.current, ...finished];
  };
  const [since] = useState(() => new WrittenSince());
  const { delivery, waiting } = useDelivery(session, place, document, acts, letters, revision, useLatest(notTold), since);
  const press = useLatest(async (ref: Ref) => {
    const cause = uuidv7(), made = Date.now();
    // The buttons are drawn before the page's claim is answered: a press made then is dropped, and the person is told.
    setUnsent(delivery === undefined);
    if (delivery === undefined) return;
    // Each press counts, also while others are out: the delivery sends them in this order.
    await pressing.overlap(async () => {
      const finished = looking.current?.takeAlong() ?? [];
      setSaid(whyNot(await delivery.deliver("press", cause, { cause, ref, finished })), made);
    });
  });
  const openPage = useLatest(page);
  const sendAsk = useMemo(() => delivery && (({ cause, comment, block, line, about, text, finished }: SentAsk): Promise<Settled> => {
    if (line) openPage.current?.folds.await([line.ref]);
    return comment === null || block === null
      ? delivery.deliver("request", cause, { cause, text, ref: block, ...(line && { line }), ...(about && { about }), finished })
      : delivery.deliver("comment", cause, { cause, message: comment.message, text, on: { block, thread: comment.thread }, finished });
  }), [delivery, openPage]);
  // The drawing has a React root of its own, which draws at once: not while this one is at work.
  const openFolds = (block: Ref) => { queueMicrotask(() => { page?.folds.open([block]); }); };
  /** Opens a thread on its line, and the folds around that. `sought`: and brings its last message into view. */
  const openThread = (block: Ref, thread: string, sought = false) => {
    openFolds(block);
    opener.current?.(block, thread, sought);
  };
  const lookSaid = useRef<string>(undefined);
  const saidNow = useLatest(said);
  const look = useLatest((finished: readonly Ref[]) => {
    const cause = uuidv7();
    if (delivery === undefined) return;
    void pressing.overlap(async () => {
      const why = whyNot(await delivery.deliver("look", cause, { cause, finished }));
      // The page looks by itself: that takes away only what a look said, not why an act of the person's was refused.
      if (why !== undefined || saidNow.current === lookSaid.current) setSaid(why);
      lookSaid.current = why;
    });
  });
  const act = useLatest((id: string, edits: readonly SentEdit[], seen: number) => {
    if (delivery === undefined) return undefined;
    const pick = pickIn(edits);
    const sent = pick === undefined
      ? delivery.deliver("operate", id, { id, seen, edits: since.kept(id, edits) as unknown as Operation["edits"] })
      : sendPick(pick, id, { delivery, looking: looking.current });
    return sent.then((end) => {
      since.decided(id);
      if (end.how === "unknown") return undefined;
      setSaid(end.how === "answered" ? undefined : "error" in end ? t("notSaved") : whyNot(end));
      return end.how === "answered" && end.answer.ok ? end.answer.revision : null;
    });
  });
  const letGo = useLatest((one: Suggested) => pressing.overlap(async (ctx) => {
    const told = await document.plain.letGo({ ...one, page: place.page }, ctx);
    setSaid(told.ok ? undefined : told.say);
  }));
  const placed = useCallback((id: string, to: DiagramPlace | null) => {
    setDiagrams((was) => new Map(to === null ? [...was].filter(([one]) => one !== id) : [...was, [id, to]]));
  }, []);
  const marks = useExoMarks((edit) => {
    const id = uuidv7();
    const saved = act.current(id, [edit as unknown as SentEdit], live.revision);
    if (saved) page?.acted({ id, saved, refs: edit.do === "undo" ? edit.refs : [edit.ref] });
    return saved ?? Promise.resolve();
  });
  const mayType = place.open === true && live.mayEdit === true;
  const inOld = useCallback((id: string, to: DiagramPlace | null) => { placed(`old ${id}`, to); }, [placed]);
  const versions = useVersions({ calls: acts.plain, page, box, name: title.name, diagram: inOld,
    send: mayType && delivery ? (act) => delivery.deliver("bringBack", act.cause, act) : undefined,
    isAgain: waiting.some(({ kind, state }) => kind === "bringBack" && state === "again") });
  const versionsNow = useLatest(versions);
  const read = useLatest((at: string, wrong: NotRead | undefined) => { setNote(at, wrong && t(wrong)); });
  const notDone = useLatest((what: NotDone) => { setSaid(t(what)); });
  const ask = useLatest(async (since: number) => {
    try {
      const told = await (since === 0 ? document.plain.read(BACKGROUND_CONTEXT) : document.plain.changes({ since }, BACKGROUND_CONTEXT));
      setUnread(told.ok ? undefined : told.reason);
      return told.ok ? { order: null, ...told } : null;
    } catch (error) {
      if (!isChordError(error) || !["forbidden", "gone", "invalid"].includes(error.code)) return undefined;
      setUnread(t("unreadable"));
      return null;
    }
  });
  useEffect(() => {
    if (box === null) return;
    let opened: LivePage | undefined;
    let left = false;
    // The drawing has a React root of its own, which draws at once: not while this one is at work.
    queueMicrotask(() => {
      if (left) return;
      opened = openLivePage({ box, pressed: (ref) => press.current(ref), wanted: setWanted, changed: (change) => { looking.current?.changed(change); versionsNow.current.changed(); }, ask: (since) => ask.current(since), me: () => person.current, act: (id, edits, seen) => act.current(id, edits, seen), newRef: uuidv7, comments, marks,
        askExo: () => { asker.current?.(); },
        above: (at) => putInTitle(name.current, at),
        behind: setBehind,
        inked: (ref) => { exoCursor.current?.ink(ref); },
        letGo: async (one) => { await letGo.current(one); },
        read: (at, wrong) => { read.current(at, wrong); },
        notDone: (what) => { notDone.current(what); },
        typedEarly: (ref, until, steps) => { letters.current?.typedEarly(ref, until, steps); },
        movedIn: (ref, use) => { if (letters.current) letters.current.movedIn(ref, use); else use(); },
        neverIn: (ref, why) => { letters.current?.neverIn(ref, why); },
        diagram: placed,
      });
      looking.current = openLooking({ box, lines: opened.lines, look: (finished) => { look.current(finished); }, listens: setListens });
      looking.current.notTold(untold.current);
      untold.current = [];
      setPage(opened);
    });
    return () => {
      left = true;
      looking.current?.close();
      looking.current = null;
      opened?.close();
    };
  }, [box, press, look, ask, act, letGo, read, notDone, comments, marks, exoCursor, placed, versionsNow]);
  useEffect(() => {
    queueMicrotask(() => { page?.renewed(); });
  }, [page, place.page]);
  const { paused } = exo;
  const questions = useQuestions(session);
  // Of what was brought back Undo tells too, so an open question comes before it at once; before why something was not, once that was read.
  const isRead = useLate(versions.said, READ_MS);
  const mayAsk = versions.said === undefined || (questions.open.length > 0 && (versions.undo !== null || isRead));
  const looks = waiting.filter(({ kind }) => kind === "look");
  const [writes, wrote] = useWrites();
  const activity = useActivity(session, exo, listens || writes);
  const status = { exo, sending: looks.some(({ state }) => state !== "again"), shortens: activity?.kind === "shortens" };
  // While the page has no delivery, as when it takes the surface back, a look would go nowhere; of a person who may not edit it would be refused.
  const isLookOpen = delivery === undefined || live.mayEdit !== true || looks.length > 0;
  const mayNot = live.mayEdit === false;
  useEffect(() => {
    queueMicrotask(() => { looking.current?.follow({ paused, looking: isLookOpen, mayNot }); });
  }, [page, paused, mayNot, isLookOpen]);
  /** Not behind the presses, which may wait for long; one after the other, so that the last one pressed holds. */
  const pausing = useRef<Promise<unknown>>(Promise.resolve());
  const pause = (now: boolean) => {
    const before = pausing.current, made = Date.now();
    pausing.current = pressing.overlap(async (ctx) => {
      await before;
      const told = await acts.plain.pause({ page: place.page, paused: now }, ctx);
      setSaid(told.ok ? undefined : told.say, made);
    });
  };
  useEffect(() => {
    queueMicrotask(() => { page?.follow(live); });
  }, [page, live]);
  useRound(marks, document.plain.round, live.other, mayType, String(exo.working));
  const ofModel = useModelLines(session, mayType);
  const clearing = useClearing(mayType ? page : undefined, versions.undo !== null);
  useEffect(() => {
    queueMicrotask(() => { page?.allow(mayType); });
  }, [page, mayType]);
  // How the acts of older pages end is told as if they were made here.
  const telling = useLatest(pressing);
  useEffect(() => {
    if (delivery === undefined || delivery.waiting().length === 0) return;
    void telling.current.overlap(async () => { setSaid([...(await delivery.allSettled()).values()].map(whyNot).find((why) => why !== undefined)); });
  }, [delivery, telling]);
  // A refused act is in its own answer alone, a failed one in the report alone, for as long as that lists it.
  const wrong: readonly Wrong[] = [
    live.problem === null ? unread : undefined, pressing.error ?? (unsent ? t("notSent") : said),
    ...(me?.kind === "person" ? failuresOf(exo, me.person, (ref) => page?.lines.said(ref) !== null) : []),
    waiting.some(({ kept }) => !kept) ? t("notKept") : undefined,
  ].flatMap((one) => (typeof one === "string" ? [{ why: one }] : one ?? []));
  return (
    <div className={versions.isLooking ? "exo-editor looks" : "exo-editor"}>
      {versions.look}
      <ExoBar {...status} listens={listens} said={versions.said} note={note} asks={mayAsk ? askedOf(questions, exo, me?.kind === "person" ? me.person : undefined) : undefined} t={t} onPause={mayType ? pause : undefined}>
        {versions.undo}
        {newsSays !== undefined && <BarButton id="news" name={newsSays}><span ref={setNews} className="news" /></BarButton>}
        {presence.find}
        {page && <SurfaceOutline folds={page.folds} session={session} onReplies={(block, thread) => { openThread(block, thread, true); }} />}
        {versions.button}
        <SurfaceRemoved marks={marks} session={session} newest={live.other} mayEdit={mayType} removed={document.plain.removed} responses={document.plain.responses} />
        {clearing.button}
      </ExoBar>
      <SurfaceTitle {...title} field={name} said={setSaid} toLines={(at) => page?.toFirst(at) ?? false} />
      <div ref={setBox} className="sheet" />
      {presence.cursor}
      <SurfaceComments opener={opener} field={field} onField={setField} onTarget={setTarget} leadsTo={openFolds} news={news} newsSay={setNewsSays} session={session} place={place} places={comments} causes={exo.causes} undelivered={exo.undelivered} asked={questions.closed} post={acts.plain.comment} did={{ marks, responses: document.plain.responses, newest: live.other, mayEdit: mayType }} takeAlong={() => looking.current?.takeAlong() ?? []} notTold={notTold}
        saved={async () => {
          await delivery?.allSettled();
          await letters.current?.allSaved();
          return revision.current;
        }} />
      {/* Drawn from here: Pi Roam's diagram engine comes through its own React tree, which the drawing's root is not in. */}
      {[...diagrams].map(([id, { place: into, source }]) => createPortal(<Markdown text={fenced(source)} />, into, id))}
      <KeptLetters session={session} page={place.page} older={place.lost}>
        <GiveLetters into={letters} acts={delivery} />
        {page && wanted.flatMap(({ ref, slots, again }) => slots.map((slot) => <OpenText key={`${ref} ${slot} ${String(again)}`} on={page} block={ref} slot={slot} opening={setOpening} />))}
        <div className="foot" ref={setFoot}>
          <AskExo session={session} wrote={wrote} at={field} onAt={setField} now={target} send={sendAsk} newId={uuidv7} takeAlong={() => looking.current?.takeAlong() ?? []}
            box={box} page={page} opener={asker} isNew={page !== undefined && mayType && live.revision === 0} asked={(ref) => { looking.current?.asked(ref); }} wordsOf={(ref) => page?.lines.said(ref)?.words ?? ""}
            posted={(block, thread) => { openThread(block, thread); }}
            line={<DoingLine {...status} activity={activity} isSilent={isSilent} listens={listens} on={page} person={me?.kind === "person" ? me.person : undefined} />}
            ended={(end) => { void pressing.overlap(() => { setSaid(whyNot(end)); return Promise.resolve(); }); }}>
            <ExoCircle exo={exo} shortens={status.shortens} t={t} />
          </AskExo>
          <StatusLine waits={waiting.some(({ kind }) => kind !== "look")} claiming={place.open === null || opening > 0} problem={live.problem} behind={behind} wrong={wrong}>{clearing.offer || ofModel ? <>{clearing.offer}{ofModel}</> : null}</StatusLine>
        </div>
      </KeptLetters>
    </div>
  );
}

/** A Mermaid source as a block of Markdown, whatever backticks it holds. */
function fenced(source: string): string {
  const fence = "`".repeat(Math.max(3, ...[...source.matchAll(/`+/g)].map(([run]) => run.length + 1)));
  return `${fence}mermaid\n${source}\n${fence}`;
}

/** Why the server did not take an act, for the person; undefined when it did. Throws the error it ended with. */
function whyNot(end: Settled): string | undefined {
  if (end.how !== "refused") return undefined;
  if ("error" in end) throw end.error;
  return (end.answer as { readonly say?: string }).say;
}

const isUndelivered = ({ state }: CauseState): boolean => typeof state === "object" && state.failed === "undelivered";
/**
 * Whether the receipt in a thread, which is of the person's `newest` act there, leaves no room for what became of an older one. Words of the
 * older one never have any there; its own failure has none when the newest failed or was stopped, or is a try again of another.
 */
const standBehind = (older: CauseState, newest: CauseState | undefined): boolean =>
  newest !== undefined && newest.cause !== older.cause && (isUndelivered(older)
    || (!newest.cause.startsWith(againAfter(older.cause)) && (newest.cause.endsWith(againAfter("")) || newest.state === "stopped" || (typeof newest.state === "object" && !isUndelivered(newest)))));
/** Why the failed acts of `person` came to nothing, the newest first. A look that failed is the bar's to say, but Exo's words that answer one can be read here alone; and an act with a thread is its receipt's, while the block it is on `isThere`, or its words `standBehind`. */
const failuresOf = ({ causes, undelivered }: Report, person: string, isThere: (ref: Ref) => boolean): readonly Wrong[] =>
  causes.flatMap((act) => {
    const { cause, author, kind, ref, thread, state } = act;
    if (typeof state === "string" || author.kind !== "person" || author.person !== person || (thread !== undefined && ref !== null && isThere(ref) && !standBehind(act, actIn(thread, person, causes)))) return [];
    const words = undelivered.find((one) => one.cause === cause)?.text;
    // Without words here, an act in a thread has them with a newer one there.
    return words === undefined && (kind === "edit" || (thread !== undefined && isUndelivered(act))) ? [] : [{ why: state.say, cause, words }];
  }).reverse();
