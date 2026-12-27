// The page of a session's surface in Pi Roam: its live document, drawn and typed in by the editor (editor/live-page.ts). This file
// joins that to Pi Roam, and sends what a person presses. What a press sends is decided on the server: the page names the button alone.
import { BACKGROUND_CONTEXT, isChordError, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, NotAvailable, slotOf, type StoredSlotValue, useAction, useHeld, useHost, useMessages } from "@earendil-works/pi-roam/v1/web";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { SurfaceActs } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot, type Waits } from "./deliver.ts";
import { SurfaceDocument } from "./document-contract.ts";
import type { Ref } from "./editor/blocks.ts";
import { CommentPlaces } from "./editor/comment-places.ts";
import { KeptLetters, useKeptText, useLetters } from "./editor/kept-text.tsx";
import { type LivePage, openLivePage, type SentEdit, type Wanted } from "./editor/live-page.ts";
import type { NotRead } from "./editor/values.ts";
import type { DiagramPlace } from "./editor/surface-drawing.tsx";
import { Elsewhere, StatusLine, useReason } from "./editor/status-line.tsx";
import { messages } from "./messages.ts";
import { OwnPage, type OwnPlace } from "./own-page.tsx";
import { SurfaceComments } from "./surface-comments.tsx";

type Doc = Held<typeof SurfaceDocument, ["live"]>;
type Acts = Held<typeof SurfaceActs>;

type Letters = ReturnType<typeof useLetters>;
type Operate = Doc["plain"]["operate"];
/** What `operate` is sent, as the device keeps it. */
type Operation = Readonly<{ id: string; seen: number; edits: readonly StoredSlotValue[] }>;
type PageCalls = Readonly<{
  press: Call<Readonly<{ cause: string; ref: string }>, Awaited<ReturnType<Acts["plain"]["press"]>>>;
  operate: Call<Operation, Awaited<ReturnType<Operate>>>;
}>;
const NOTHING: readonly Waits[] = [];

/** Sends an act on the lines, and says what became of the lines it makes to the letters typed in them, before the next act goes. */
async function operate(send: Operate, act: Operation, page: string, letters: Letters | null, ctx: Parameters<Operate>[1]) {
  const edits = act.edits as unknown as readonly SentEdit[];
  const words = edits.flatMap((edit) => (edit.do === "insert" && edit.words[""] ? [edit.words[""]] : edit.do === "text" ? [edit.new] : [])).join("\n");
  try {
    const answer = await send({ ...act, page, edits: act.edits as unknown as Parameters<Operate>[0]["edits"] }, ctx);
    if (answer.ok) letters?.landed(act.id);
    else if (answer.code !== "busy" && answer.code !== "elsewhere") letters?.notTaken(act.id, words);
    return answer;
  } catch (error) {
    if (isChordError(error) && ["invalid", "forbidden", "too_large"].includes(error.code)) letters?.notTaken(act.id, words);
    throw error;
  }
}

/** Sends the page's presses and acts on the lines, and first what the pages before it left. None before the page's claim is answered. */
function useDelivery(session: SessionId, { page, lost }: OwnPlace, document: Doc, acts: Acts, letters: RefObject<Letters | null>) {
  const host = useHost();
  const { plain } = acts;
  const { operate: send } = document.plain;
  const [delivery, setDelivery] = useState<Delivery<PageCalls>>();
  // As one word: the same pages in a new list are no reason to open it again.
  const older = lost && JSON.stringify(lost);
  useEffect(() => {
    if (older === undefined) return;
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    /** The words typed so far are saved first: the server offers what is saved, and an act on the lines is on those words. */
    const ready = async <A,>(act: A) => {
      await letters.current?.allSaved();
      return act;
    };
    const press: PageCalls["press"] = {
      ready,
      // An older page's act too goes as this page's.
      send: (act, ctx) => plain.press({ ...act, page }, ctx),
    };
    const calls = { press, operate: { ready, send: (act: Operation, ctx: Parameters<Operate>[1]) => operate(send, act, page, letters.current, ctx) } };
    setDelivery(openDelivery<PageCalls>({ page, older: JSON.parse(older) as string[], recordOf: (one) => slotOf(host, WaitingActsSlot, `${session}:${one}`), calls }, context));
    return () => {
      setDelivery(undefined);
      cancel(new Error("the surface is no longer this page's"));
    };
  }, [host, session, page, older, plain, send, letters]);
  const waiting = useSyncExternalStore(delivery?.subscribe ?? (() => () => undefined), delivery?.waiting ?? (() => NOTHING));
  return { delivery, waiting };
}

export function SurfaceOf({ session }: { readonly session: SessionId }) {
  return <OwnPage session={session}>{(place) => (place.open === false ? <Elsewhere claim={place.claim} /> : <Opened session={session} place={place} />)}</OwnPage>;
}

function Opened({ session, place }: { readonly session: SessionId; readonly place: OwnPlace }) {
  const document = useHeld(SurfaceDocument, { session }, ["live"]);
  const acts = useHeld(SurfaceActs, { session }, []);
  for (const hold of [document, acts]) {
    if (hold.kind === "unavailable") return <NotAvailable />;
    if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  }
  return document.kind === "ready" && acts.kind === "ready" ? <Page session={session} place={place} document={document.held} acts={acts.held} /> : null;
}

/** A component's calls for an effect: they are a new object whenever one starts or ends, which must not run the effect again. */
function useLatest<T>(now: T) {
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  }, [now]);
  return latest;
}

/** Holds one text open for the page, through the letters this device keeps. It draws nothing. */
function OpenText({ on, block, slot }: { readonly on: LivePage; readonly block: Ref; readonly slot: string }) {
  const text = useKeptText(block, slot);
  const open = text.kind === "open" ? text.session : undefined;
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

function Page({ session, place, document, acts }: { readonly session: SessionId; readonly place: OwnPlace; readonly document: Doc; readonly acts: Acts }) {
  const { t } = useMessages(messages);
  const { live } = document.data;
  const pressing = useAction(acts);
  const [said, setSaid] = useReason();
  /** The newest press was made before the page had the surface. No reason of `said`: beside a press that went it would ask for a second one. */
  const [unsent, setUnsent] = useState(false);
  /** Why the surface cannot be read. */
  const [unread, setUnread] = useState<string>();
  const [behind, setBehind] = useState(false);
  const letters = useRef<Letters>(null);
  const { delivery, waiting } = useDelivery(session, place, document, acts, letters);
  const [comments] = useState(() => new CommentPlaces());
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  const [page, setPage] = useState<LivePage>();
  const [wanted, setWanted] = useState<readonly Wanted[]>([]);
  const [diagrams, setDiagrams] = useState<ReadonlyMap<string, DiagramPlace>>(new Map());
  const press = useLatest((ref: Ref) => {
    const cause = uuidv7();
    // The buttons are drawn before the page's claim is answered: a press made then is dropped, and the person is told.
    setUnsent(delivery === undefined);
    if (delivery !== undefined) void pressing.run(async () => { setSaid(whyNot(await delivery.deliver("press", cause, { cause, ref }))); });
  });
  const act = useLatest((id: string, edits: readonly SentEdit[], seen: number) => {
    if (delivery === undefined) return undefined;
    return delivery.deliver("operate", id, { id, seen, edits: edits as unknown as Operation["edits"] }).then((end) => {
      if (end.how === "unknown") return undefined;
      setSaid(end.how === "answered" ? undefined : "error" in end ? t("notSaved") : whyNot(end));
      return end.how === "answered" && end.answer.ok ? end.answer.revision : null;
    });
  });
  const notRead = useLatest((what: NotRead) => { setSaid(t(what)); });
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
      opened = openLivePage({ box, pressed: (ref) => { press.current(ref); }, wanted: setWanted, ask: (since) => ask.current(since), act: (id, edits, seen) => act.current(id, edits, seen), newRef: uuidv7, comments,
        behind: setBehind,
        notRead: (what) => { notRead.current(what); },
        typedEarly: (ref, until, steps) => { letters.current?.typedEarly(ref, until, steps); },
        movedIn: (ref, use) => { if (letters.current) letters.current.movedIn(ref, use); else use(); },
        diagram: (id, to) => {
          setDiagrams((was) => new Map(to === null ? [...was].filter(([one]) => one !== id) : [...was, [id, to]]));
        },
      });
      setPage(opened);
    });
    return () => {
      left = true;
      opened?.close();
    };
  }, [box, press, ask, act, notRead, comments]);
  useEffect(() => {
    queueMicrotask(() => { page?.renewed(); });
  }, [page, place.page]);
  useEffect(() => {
    queueMicrotask(() => { page?.follow(live); });
  }, [page, live]);
  const mayType = place.open === true && live.mayEdit === true;
  useEffect(() => {
    queueMicrotask(() => { page?.allow(mayType); });
  }, [page, mayType]);
  // How the acts of older pages end is told as if they were made here.
  const telling = useLatest(pressing);
  useEffect(() => {
    if (delivery === undefined || delivery.waiting().length === 0) return;
    void telling.current.overlap(async () => { setSaid([...(await delivery.allSettled()).values()].map(whyNot).find((why) => why !== undefined)); });
  }, [delivery, telling]);
  const wrong = live.problem ?? unread ?? pressing.error ?? (unsent ? t("notSent") : said) ?? (waiting.some(({ kept }) => !kept) ? t("notKept") : undefined);
  return (
    <div className="exo-editor">
      <div ref={setBox} className="sheet" />
      <SurfaceComments session={session} place={place} places={comments} post={acts.plain.comment}
        saved={async () => {
          await delivery?.allSettled();
          await letters.current?.allSaved();
        }} />
      {/* Drawn from here: Pi Roam's diagram engine comes through its own React tree, which the drawing's root is not in. */}
      {[...diagrams].map(([id, { place: into, source }]) => createPortal(<Markdown text={fenced(source)} />, into, id))}
      <KeptLetters session={session} page={place.page} older={place.lost}>
        <GiveLetters into={letters} acts={delivery} />
        {page && wanted.flatMap(({ ref, slots, again }) => slots.map((slot) => <OpenText key={`${ref} ${slot} ${String(again)}`} on={page} block={ref} slot={slot} />))}
        <StatusLine waits={waiting.length > 0} behind={behind} wrong={wrong} />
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
