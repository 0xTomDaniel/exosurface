// The comments on the open surface's blocks: which block's are open, what a person writes and sends, and what they have read.
// The screen is editor/comments.tsx, the places on the page are editor/comment-places.ts, and the rules are editor/threads.ts.
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, slotOf, useAction, useHeld, useHost, useMe, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { Component, memo, type ReactNode, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Report, SurfaceActs } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot } from "./deliver.ts";
import { Arriving } from "./editor/arriving.ts";
import { type Writing, watchWriting } from "./editor/arriving-here.ts";
import type { Ref } from "./editor/blocks.ts";
import type { CommentPlaces } from "./editor/comment-places.ts";
import { Comments } from "./editor/comments.tsx";
import "./editor/comments.css";
import "./editor/comment-marks.css";
import { linesOf, threadsFrom } from "./editor/live-threads.ts";
import type { ExoMarks } from "./editor/exo-marks-drawing.ts";
import { type AskResponses, useResponses } from "./editor/exo-marks-live.tsx";
import { type Questions, Refused, refusedIn } from "./editor/exo-asks.tsx";
import { InWords } from "./editor/in-words.tsx";
import { actIn, receiptOf } from "./editor/receipt.ts";
import { ResponseRow } from "./editor/response-row.tsx";
import { type Response, under } from "./editor/responses.ts";
import { isAtTop, steady } from "./editor/steady.ts";
import { draftKey, draftOn, isBy, type PersonId, type ThreadId, type Threads, threadsOn, threadToOpen, type Time, unreadIn } from "./editor/threads.ts";
import { withoutMarks } from "./editor/word-marks.ts";
import { messages as texts } from "./messages.ts";
import type { OwnPlace } from "./own-page.tsx";
import { SurfaceThreads } from "./surface-threads-contract.ts";
import { arrived, begunOn, type SentComment, sending, shownWords, takenBack, UnsentSlot, withSent, written } from "./unsent-comments.ts";

/** A new thread on a block, its id made by the page, or a reply. */
type Comment = Readonly<{ cause: string; message: string; text: string; on: Readonly<{ block: string; thread: string }> | Readonly<{ thread: string }>; finished?: readonly Ref[]; at?: number }>;
/** Sends one comment, as an act of `page`: the one way a comment is posted. */
type Post = Held<typeof SurfaceActs>["plain"]["comment"];

type Live = Held<typeof SurfaceThreads, ["messages", "resolved", "joined", "mine"]>;
type OnThread = Readonly<{ act: string; thread: string }>;
type Calls = Readonly<{ comment: Call<Comment, unknown>; resolve: Call<OnThread, unknown>; reopen: Call<OnThread, unknown> }>;

interface Props {
  readonly session: SessionId;
  readonly place: OwnPlace;
  readonly places: CommentPlaces;
  readonly post: Post;
  /** What became of each act for Exo. */
  readonly causes: Report["causes"];
  /** What Exo answered in words that are not on the surface, by act. */
  readonly undelivered: Report["undelivered"];
  /** What Exo asked on this surface and is over. */
  readonly asked: Questions["closed"];
  /** Resolves once what the person did before is saved, words and new lines, with the revision the page has then: a comment is on those, and whoever answers it reads them. */
  readonly saved: () => Promise<number>;
  /** What the person finished and Exo has not heard of: it goes along with a comment. */
  readonly takeAlong: () => readonly Ref[];
  /** The comment did not get there: Exo is to hear of these some other way. */
  readonly notTold: (finished: readonly Ref[]) => void;
  /** Gets what opens a block's comments at a thread, without the focus: for a comment sent from elsewhere on the page, once it was taken. */
  readonly opener?: RefObject<((block: Ref, thread: ThreadId, sought?: boolean) => void) | null>;
  /** The person goes to a block's replies by the bar: opens the folds around it. */
  readonly leadsTo?: (block: Ref) => void;
  /** Where the button stands that leads to what the person has not read. */
  readonly news?: HTMLElement | null;
  /** Gets what that button says, before it is drawn; "": it is gone and its place is kept; undefined: there is nothing to lead to. */
  readonly newsSay?: (words: string | undefined) => void;
  /** What Exo did for each act about a line, and the marks that show it. */
  readonly did: {
    readonly marks: ExoMarks;
    readonly responses: AskResponses;
    /** The newest revision that was more than typing. */
    readonly newest: number;
    readonly mayEdit: boolean;
  };
}

export function SurfaceComments(props: Props) {
  const me = useMe();
  const hold = useHeld(SurfaceThreads, { session: props.session }, ["messages", "resolved", "joined", "mine"]);
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  return hold.kind === "ready" && me?.kind === "person" ? <OnBlocks {...props} live={hold.held} me={{ person: me.person, name: me.name }} /> : null;
}

/** The latest value, for what is called later. */
function useLatest<T>(now: T): RefObject<T> {
  const latest = useRef(now);
  useLayoutEffect(() => {
    latest.current = now;
  }, [now]);
  return latest;
}

function useSending({ session, place: { page, lost }, saved, post, notTold }: Props, live: Live) {
  const host = useHost();
  const { plain } = live;
  const now = useLatest({ post, saved, notTold });
  const [delivery, setDelivery] = useState<Delivery<Calls>>();
  const older = lost && JSON.stringify(lost);
  useEffect(() => {
    if (older === undefined) return;
    const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
    const calls: Calls = {
      comment: {
        ready: async (act) => {
          const at = await now.current.saved();
          return act.finished === undefined ? act : { ...act, at };
        },
        send: ({ finished, ...act }, ctx) => now.current.post({ ...act, ...(finished !== undefined && { finished: [...finished] }), page }, ctx),
        // Also one that an older page left, and a try again.
        dropped: ({ finished = [] }) => { now.current.notTold(finished); },
      },
      resolve: { send: (act, ctx) => plain.resolve({ ...act, page }, ctx) },
      reopen: { send: (act, ctx) => plain.reopen({ ...act, page }, ctx) },
    };
    // A record of its own: a comment waits for no press.
    setDelivery(openDelivery<Calls>({ page, older: JSON.parse(older) as string[], recordOf: (one) => slotOf(host, WaitingActsSlot, `${session}:${one}:comments`), calls }, context));
    return () => {
      setDelivery(undefined);
      cancel(new Error("the surface is no longer this page's"));
    };
  }, [host, session, page, older, plain, now]);
  return delivery;
}

interface Open {
  readonly block: Ref;
  /** null: a new comment. */
  readonly thread: ThreadId | null;
  /** In that thread, others' messages later than this are marked New for as long as it is open. */
  readonly newAfter: Time;
  /** The box takes the focus once it is drawn. */
  readonly focused: boolean;
  /** The thread's newest message goes to the middle of the window once it is drawn. */
  readonly sought?: boolean;
}

function OnBlocks(props: Props & { readonly live: Live; readonly me: { readonly person: PersonId; readonly name: string } }) {
  const { session, places, live, me } = props;
  const { messages, resolved, joined, mine } = live.data;
  const { person, name } = me;
  const [unsent, setUnsent] = usePageSlot(UnsentSlot, session);
  const lineOf = useMemo(() => linesOf(joined), [joined]);
  const threads = useMemo(() => {
    const sent = unsent.sent.map((one) => ({ ...one, block: lineOf(one.block) }));
    return withSent(threadsFrom({ messages, resolved, joined, mine }, person), sent, { person, name });
  }, [messages, resolved, joined, mine, unsent.sent, lineOf, person, name]);
  const words = useMemo(() => shownWords(unsent, joined), [unsent, joined]);
  const blocks = useSyncExternalStore(places.subscribe, places.blocks);
  const [wanted, setOpen] = useState<Open | null>(null);
  /** The tries the person asked for on this page: the failure before one is not shown any more. */
  const [trying, setTrying] = useState<readonly string[]>([]);
  const [why, setWhy] = useState<{ readonly block: Ref; readonly say: string }>();
  const refusedOn = why && lineOf(why.block);
  const acting = useAction();
  const delivery = useSending(props, live);
  const box = useRef<HTMLTextAreaElement>(null);
  const { t } = useMessages(texts);

  const line = wanted && lineOf(wanted.block);
  // The page hears of the lines and of what was joined one after the other: for a moment the box may be on a line that is not drawn. It stays as it is, off the page.
  const about = blocks.find(({ ref }) => ref === line);
  const isShown = about !== undefined;
  const onBlock = line === null ? [] : threadsOn(threads, line);
  // A thread that never got there is a new comment again.
  const open = wanted && line !== null ? { block: line, begunOn: wanted.block, newAfter: wanted.newAfter, thread: onBlock.some(({ id }) => id === wanted.thread) ? wanted.thread : null } : null;
  const key = open && draftKey(open.thread === null ? { newOn: open.begunOn } : { replyTo: open.thread });

  /** The block whose mark takes the focus once its comments are closed. */
  const back = useRef<Ref>(null);
  const [arriving] = useState(() => new Arriving());
  const show = (block: Ref, thread: ThreadId | null, focused: boolean, sought = false) => {
    setOpen({ ...(thread === null ? { block: begunOn(unsent, block, joined), thread, newAfter: 0 } : { block, thread, newAfter: readTo(threads, thread, person) }), focused, sought });
  };
  useImperativeHandle(props.opener, () => (block: Ref, thread: ThreadId, sought = false) => {
    const byItself = arriving.touched();
    show(block, thread, false, sought);
    // They had opened by themselves in a fold.
    if (byItself) queueMicrotask(() => { reads.current(); });
  });
  const showBlock = (block: Ref, focused: boolean) => {
    const draft = draftOn(threads, words, block);
    show(block, draft === null ? threadToOpen(threads, block, person) : "replyTo" in draft ? draft.replyTo : null, focused);
  };
  /** From the menu of the block's handle. */
  const begin = useLatest((block: Ref) => {
    arriving.touched();
    show(block, null, true);
  });
  useEffect(() => {
    places.begunBy((block) => { begin.current(block); });
    return () => { places.begunBy(undefined); };
  }, [places, begin]);
  /** The button pressed goes away, and the focus would go with it. */
  const stay = () => { setOpen((was) => was && { ...was, focused: true }); };
  const close = (toMark: boolean) => {
    back.current = toMark && open ? open.block : null;
    setOpen(null);
    if (open?.block === refusedOn) setWhy(undefined);
  };
  useEffect(() => () => { queueMicrotask(() => { places.open(null); }); }, [places]);
  /** The cursor is in the open comments, or was when they went off the page. */
  const isIn = useRef(false);
  useEffect(() => {
    if (isShown && isIn.current && document.activeElement === document.body) queueMicrotask(() => { typeIn(box.current); });
  }, [isShown]);
  // After the page stands still again. Asked for with what is open, so that no draw before it takes the focus for nothing.
  const markOf = useLatest((block: Ref) => blocks.find(({ ref }) => ref === block)?.marks.querySelector("button"));
  useEffect(() => {
    // The box is on the page only once that is drawn.
    if (wanted?.focused) queueMicrotask(() => { typeIn(box.current); });
    else if (wanted === null && back.current !== null) {
      markOf.current(back.current)?.focus({ preventScroll: true });
      back.current = null;
    }
  }, [wanted, markOf]);

  /** Why an act of comments was not taken; undefined when it was, or when it is not decided here. */
  const refusal = async (end: Promise<Settled>): Promise<string | undefined> => {
    const told = await acting.overlap(async () => {
      const how = await end;
      if (how.how !== "refused") return undefined;
      if ("error" in how) throw how.error;
      return (how.answer as { readonly say?: string }).say ?? "";
    });
    return told.kind === "failed" ? told.error : told.value;
  };
  const isThere = useLatest((thread: string) => messages.some((one) => one.thread === thread));
  /** The comment did not get there: its words go back to be sent again. */
  const takeBack = (comment: SentComment) => { setUnsent((was) => takenBack(was, comment, isThere.current)); };
  const follow = async (comment: SentComment, end: Promise<Settled>) => {
    const say = await refusal(end);
    if (say === undefined) return;
    takeBack(comment);
    setWhy({ block: comment.block, say });
  };
  useEffect(() => { setUnsent((was) => arrived(was, messages)); }, [messages, setUnsent]);
  // What the pages before this one sent, once: its answer is still to come, or it never got on its way.
  const before = useLatest(() => {
    if (delivery === undefined) return;
    const waiting = new Set(delivery.waiting().map(({ id }) => id));
    for (const comment of unsent.sent)
      if (waiting.has(comment.cause)) void follow(comment, delivery.settled(comment.cause));
      else if (!messages.some(({ id }) => id === comment.message)) {
        takeBack(comment);
        props.notTold(comment.finished ?? []); // No act that could be refused holds them.
      }
  });
  useEffect(() => { before.current(); }, [delivery, before]);

  const send = () => {
    const text = box.current?.value.trim() ?? "";
    if (text === "" || open === null || key === null || delivery === undefined) return;
    const [cause, message] = [uuidv7(), uuidv7()];
    const { block } = open;
    const thread = open.thread ?? uuidv7();
    const comment = { cause, message, thread, block, first: open.thread === null, text, finished: [...props.takeAlong()] };
    setWhy(undefined);
    setUnsent((was) => sending(was, key, comment));
    setOpen({ block, thread, newAfter: newest(threads, thread), focused: false });
    void follow(comment, delivery.deliver("comment", cause, { cause, message, text, on: comment.first ? { block, thread } : { thread }, finished: comment.finished }));
  };
  /** Asks the person's newest message in a thread again, after `failed`: a new act on the same message. */
  const again = async (block: Ref, thread: ThreadId, failed: string) => {
    const last = onBlock.find(({ id }) => id === thread)?.messages.findLast((one) => isBy(one, person));
    if (delivery === undefined || last === undefined) return;
    const cause = againAfter(failed);
    const finished = props.takeAlong();
    setWhy(undefined);
    setTrying((was) => [...was, cause]);
    const say = await refusal(delivery.deliver("comment", cause, { cause, message: last.id, text: last.text, on: { thread }, finished }));
    if (say === undefined) return;
    setTrying((was) => was.filter((one) => one !== cause));
    setWhy({ block, say });
  };
  const act = async (does: "resolve" | "reopen", block: Ref, thread: ThreadId) => {
    const id = uuidv7();
    if (delivery === undefined) return;
    setWhy(undefined);
    const say = await refusal(delivery.deliver(does, id, { act: id, thread }));
    if (say !== undefined) setWhy({ block, say });
  };
  const resolve = (thread: ThreadId) => {
    if (open === null) return;
    const others = onBlock.some((one) => one.id !== thread && !one.resolved);
    if (!others && draftOn(threads, words, open.block) === null) close(true);
    else if (open.thread === thread && (words.get(draftKey({ replyTo: thread })) ?? "").trim() === "") show(open.block, null, true);
    else stay();
    void act("resolve", open.block, thread);
  };

  // A press or the focus elsewhere closes the comments, once the press has landed.
  // Off the page, with a line that is not drawn, they stay open for when it is back.
  const closing = useLatest(() => { if (isShown) close(false); });
  const isOpen = open !== null;
  const pressing = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    const life = new AbortController();
    const { signal } = life;
    const ours = (event: Event) => event.composedPath().some((one) => one === places.host || (one instanceof HTMLElement && (one.classList.contains("news") || one.classList.contains("marks") || one.classList.contains("menu"))));
    document.addEventListener("pointerdown", () => { pressing.current = true; }, { capture: true, signal });
    for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, () => { pressing.current = false; }, { capture: true, signal });
    document.addEventListener("click", (event) => { if (!ours(event)) closing.current(); }, { signal });
    places.host.addEventListener("focusin", () => { isIn.current = true; }, { signal });
    places.host.addEventListener("focusout", ({ relatedTarget }) => {
      if (relatedTarget !== null) isIn.current = false;
      if (!pressing.current && relatedTarget instanceof Node && !places.host.contains(relatedTarget)) closing.current();
    }, { signal });
    return () => {
      life.abort();
      isIn.current = false;
    };
  }, [isOpen, places, closing]);

  const newestOf = useLatest((thread: ThreadId) => threads.messages.filter((one) => one.thread === thread).reduce((last, one) => (one.at >= last.at ? one : last), { id: "", at: 0 }).id);
  const reads = useReading(live, threads, person, about?.ref ?? null, places.host, arriving);
  useLayoutEffect(() => { arriving.shows(open?.block ?? null); }, [arriving, open?.block]);
  useArriving(arriving, threads.messages, places.host, (at, busy) => {
    const writing = box.current !== null && (box.current.value.trim() !== "" || document.activeElement === box.current);
    const to = arriving.toOpen(at, threads, { person: mine === null ? null : person, busy, open: open && { block: open.block, thread: open.thread, writing } });
    if (to !== null) show(to.block, to.thread, false);
  });

  useEffect(() => {
    const thread = wanted?.sought ? wanted.thread : null;
    if (thread === null) return;
    queueMicrotask(() => {
      const last = places.host.querySelector(`[data-m="${CSS.escape(newestOf.current(thread))}"]`);
      last?.scrollIntoView({ block: "center" });
    });
    // It may have stood there before, and then nothing else asks whether it is read.
    const timer = setTimeout(() => { reads.current(); }, 500);
    return () => { clearTimeout(timer); };
  }, [wanted, places, newestOf, reads]);

  const openOn = open?.block ?? null;
  const { marks, responses, newest: lately, mayEdit } = props.did;
  const answers = useResponses(responses, openOn, lately, `${String(messages.length)} ${messages.at(-1)?.id ?? ""}`);
  const ofBlock = answers.filter((one) => one.thread === undefined);
  const rowsOf = (its: readonly Response[], named = false) => its.map((one) => <ResponseRow key={one.cause} marks={marks} response={one} mayEdit={mayEdit} named={named} />);
  const views = onBlock.map((thread) => {
    const receipt = receiptOf(thread, person, props.causes);
    const failed = receipt !== null && typeof receipt === "object" && "failed" in receipt ? receipt.cause : undefined;
    const isTrying = failed !== undefined && trying.includes(againAfter(failed));
    const isTold = !isTrying && !unsent.sent.some((one) => one.thread === thread.id);
    const inWords = isTold ? props.undelivered.find(({ cause }) => cause === failed) : undefined;
    const act = isTold && (receipt === "seen" || (receipt !== null && typeof receipt === "object" && "done" in receipt)) ? actIn(thread.id, person, props.causes) : undefined;
    return {
      thread,
      newAfter: thread.id === open?.thread ? open.newAfter : readTo(threads, thread.id, person),
      unread: unreadIn(threads, thread, person),
      // None while that message is on its way.
      did: new Map(Object.entries(Object.groupBy(answers.filter((one) => one.thread === thread.id), (one) => under(one, thread.messages) ?? "")).map(([message, its = []]) => [message, rowsOf(its)])),
      receipt: isTold ? receipt : null,
      inWords: inWords && <InWords key="words" text={inWords.text} />,
      refused: act && refusedIn(props.asked, act).map((one) => <Refused key={one.request} question={one} cause={act.cause} me={person} />),
    };
  });
  const commented = useMemo(() => new Set(threads.messages.map(({ block }) => block)), [threads]);
  const unreadOn = (block: Ref) => (commented.has(block) ? threadsOn(threads, block) : []).reduce((sum, one) => sum + unreadIn(threads, one, person), 0);
  /** What the button to them opened is open: its place is kept once all is read and it is gone. A press that comes late would hit what moved there, on a phone "Clear all but kept". */
  const isPlaceKept = wanted?.sought === true;
  const fresh = blocks.map(({ ref, line }) => ({ ref, line, unread: unreadOn(ref) })).filter(({ unread }) => unread > 0);
  const newsSays = fresh.length > 0 ? t("newReplies", fresh.reduce((sum, { unread }) => sum + unread, 0)) : isPlaceKept ? "" : undefined;
  const { newsSay } = props;
  useEffect(() => {
    newsSay?.(newsSays);
    return () => { newsSay?.(undefined); };
  }, [newsSay, newsSays]);
  /** Opens the next block with something unread, below the open one and then from the top. */
  const toNext = () => {
    const down = fresh.toSorted((one, other) => (one.line.compareDocumentPosition(other.line) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    const next = down[(down.findIndex(({ ref }) => ref === open?.block) + 1) % down.length]?.ref;
    if (next === undefined) return;
    arriving.touched();
    props.leadsTo?.(next);
    show(next, threadToOpen(threads, next, person), false, true);
  };
  const pressed = useLatest((ref: Ref, does: MarkPress) => {
    const isIt = open?.block === ref;
    const byItself = arriving.touched();
    // Pressed where they opened by themselves, the count reads them.
    if (isIt && does === "count" && byItself) {
      reads.current();
      return;
    }
    if (isIt && (does === "count" || (does === "comment" && onBlock.every((one) => one.resolved)))) close(false);
    else showBlock(ref, does !== "count");
  });
  return (
    <Steady places={places} open={open?.block ?? null}>
      {props.news && fresh.length > 0 && createPortal(
        // The person's cursor stays in its line, but not in the box, which is of another thread then.
        <button type="button" className="main" onMouseDown={(event) => { if (document.activeElement !== box.current) event.preventDefault(); }} onClick={toNext}>{newsSays}</button>,
        props.news,
      )}
      {props.news && fresh.length === 0 && isPlaceKept && createPortal(
        // As wide as the button. It takes the press, and the cursor stays where it is.
        <span className="place" onMouseDown={(event) => { event.preventDefault(); }}><button type="button" inert>{t("newReplies", 0)}</button></span>,
        props.news,
      )}
      {why !== undefined && (!isShown || refusedOn !== open?.block) && <ErrorLine text={why.say} />}
      {blocks.map(({ ref, line, marks }) => {
        const all = commented.has(ref) ? threadsOn(threads, ref) : [];
        const those = all.filter((one) => !one.resolved);
        return createPortal(
          <Marks
            block={ref}
            name={withoutMarks(line.textContent) || "empty block"}
            count={those.reduce((sum, one) => sum + one.messages.length, 0)}
            unread={unreadOn(ref)}
            resolved={all.length - those.length}
            draft={open?.block !== ref && words.size > 0 && draftOn(threads, words, ref) !== null}
            open={open?.block === ref}
            pressed={pressed}
          />,
          marks,
          ref,
        );
      })}
      {open && key !== null && createPortal(
        <div onInput={() => { setUnsent((was) => written(was, key, box.current?.value ?? "")); }}>
          <Comments
            about={withoutMarks(about?.line.textContent ?? "")}
            threads={views}
            did={ofBlock.length > 0 && rowsOf(ofBlock, true)}
            open={open.thread}
            person={person}
            agent="Exo"
            place={key}
            draft={unsent.words[key] ?? ""}
            box={box}
            onOpen={(thread) => { show(open.block, thread, true); }}
            onNew={() => { show(open.block, null, true); }}
            onSend={send}
            onResolve={resolve}
            onReopen={(thread) => {
              stay();
              void act("reopen", open.block, thread);
            }}
            onAgain={(thread, failed) => {
              stay();
              void again(open.block, thread, failed);
            }}
            onClose={() => { close(true); }}
            onTouched={() => {
              arriving.touched();
              reads.current();
            }}
          />
          {why !== undefined && refusedOn === open.block && <p role="alert" className="refused">{why.say}</p>}
        </div>,
        places.host,
      )}
    </Steady>
  );
}

function typeIn(box: HTMLTextAreaElement | null): void {
  box?.focus({ preventScroll: true });
  box?.parentElement?.scrollIntoView({ block: "nearest" });
}
/** The try after a failed act: always the same one, so that two presses or two windows ask once. */
const againAfter = (failed: string): string => `${failed}+`;
function readTo({ readers }: Threads, thread: ThreadId, person: PersonId): Time {
  const reader = readers.get(person);
  return Math.max(reader?.since ?? 0, reader?.upTo.get(thread) ?? 0);
}
function newest({ messages }: Threads, thread: ThreadId): Time {
  return messages.reduce((latest, one) => (one.thread === thread ? Math.max(latest, one.at) : latest), 0);
}
/** Asks `look` whenever a comment of Exo's that has come may open by itself. */
function useArriving(arriving: Arriving, messages: Threads["messages"], comments: HTMLElement, look: (at: Time, busy: boolean) => void): void {
  const now = useLatest(look);
  const writing = useRef<Writing>(null);
  useEffect(() => {
    const watched = watchWriting(comments, () => { arriving.wrote(Date.now()); });
    writing.current = watched;
    return () => { watched.close(); };
  }, [arriving, comments]);
  useEffect(() => {
    arriving.told(Date.now(), messages);
    let timer = 0;
    const again = () => {
      if (arriving.due === null) return;
      timer = window.setTimeout(() => {
        now.current(Date.now(), writing.current?.busy() === true);
        again();
      }, Math.max(0, arriving.due - Date.now()));
    };
    again();
    return () => { clearTimeout(timer); };
  }, [arriving, messages, now]);
}

/**
 * Saves what the person has read: a thread up to others' last message, once that has been on the screen for a moment, unless
 * it opened by itself and was not touched. What it gives saves it at once.
 */
function useReading({ plain }: Live, threads: Threads, person: PersonId, block: Ref | null, host: HTMLElement, arriving: Arriving): RefObject<() => void> {
  const now = useRef<() => void>(() => undefined);
  const told = useRef(new Map<ThreadId, string>());
  useEffect(() => {
    if (block === null) return;
    const look = () => {
      if (document.hidden || arriving.untouched !== null) return;
      const screen = scrollerOf(host)?.getBoundingClientRect() ?? { top: 0, bottom: innerHeight };
      for (const { id, messages } of threadsOn(threads, block)) {
        const last = messages.findLast((one) => !isBy(one, person));
        if (!last || last.at <= readTo(threads, id, person) || told.current.get(id) === last.id) continue;
        const shown = host.querySelector(`[data-m="${CSS.escape(last.id)}"]`)?.getBoundingClientRect();
        if (!shown || shown.height === 0 || shown.top > Math.min(innerHeight, screen.bottom) - 12 || shown.bottom < Math.max(0, screen.top) + 4) continue;
        told.current.set(id, last.id);
        // Not saved: it still counts as new, and goes again the next time it is looked at.
        const again = () => { told.current.delete(id); };
        plain.read({ thread: id, message: last.id }, BACKGROUND_CONTEXT).then(({ ok }) => { if (!ok) again(); }, again);
      }
    };
    now.current = look;
    let timer = 0;
    const soon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(look, 500);
    };
    soon();
    const life = new AbortController();
    for (const [on, what] of [[document, "scroll"], [document, "visibilitychange"], [window, "resize"]] as const) on.addEventListener(what, soon, { capture: true, passive: true, signal: life.signal });
    return () => {
      clearTimeout(timer);
      life.abort();
    };
  }, [plain, threads, person, block, host, arriving]);
  return now;
}

type MarkPress = "comment" | "count" | "draft";
interface MarksProps {
  readonly block: Ref;
  readonly name: string;
  /** Messages in its open threads. */
  readonly count: number;
  readonly unread: number;
  readonly resolved: number;
  /** It holds unsent words. */
  readonly draft: boolean;
  readonly open: boolean;
  readonly pressed: RefObject<(block: Ref, does: MarkPress) => void>;
}
const Marks = memo(function Marks({ block, name, count, unread, resolved, draft, open, pressed }: MarksProps) {
  const press = (does: MarkPress) => () => { pressed.current(block, does); };
  return (
    <>
      <span className="tail">
        {draft && <button type="button" className="dr" aria-label={`Unsent comment on ${name}`} onClick={press("draft")}>Draft</button>}
        {count > 0 && (
          <button type="button" className={unread > 0 ? "bub new" : "bub"} aria-label={`Comments on ${name}${unread > 0 ? `, ${String(unread)} new` : ""}`} aria-expanded={open} onClick={press("count")}>
            {String(count)}
            {unread > 0 && <span className="cnt">{unread > 99 ? "99+" : String(unread)}</span>}
          </button>
        )}
      </span>
      {count === 0 && (
        <button type="button" className={resolved > 0 ? "cm had" : "cm"} aria-label={`Comment on ${name}${resolved > 0 ? `, ${String(resolved)} resolved` : ""}`} title={resolved > 0 ? `${String(resolved)} resolved` : "Comment"} onClick={press("comment")}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 3h11v7.5H7.6L4.6 13v-2.5H2.5z" /></svg>
        </button>
      )}
    </>
  );
});

/** What scrolls around the page; null: the window. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let one = element.parentElement; one !== null; one = one.parentElement) if (["auto", "scroll"].includes(getComputedStyle(one).overflowY)) return one;
  return null;
}
interface Anchor {
  readonly element: Element;
  readonly top: number;
}
/** Whatever changes inside it, the comments of `open` coming or going too, the line or box the person is in keeps the focus and its place on the screen: the page scrolls by what came in above. Not at the page's top while nobody types. */
class Steady extends Component<{ readonly places: CommentPlaces; readonly open: Ref | null; readonly children: ReactNode }> {
  override getSnapshotBeforeUpdate(): readonly Anchor[] {
    const { host, blocks } = this.props.places;
    const frames = blocks().flatMap(({ marks }) => marks.closest(".b") ?? []);
    const seen = (one: Element) => {
      const { top, bottom } = one.getBoundingClientRect();
      return bottom > 60 && top < innerHeight;
    };
    const active = document.activeElement;
    const line = active instanceof HTMLTextAreaElement && host.contains(active) ? active : active?.closest(".b");
    const [first] = frames;
    if (first instanceof HTMLElement && isAtTop(scrollerOf(first))) return [];
    return [line, frames.find(seen)].flatMap((element) => (element && seen(element) ? [{ element, top: element.getBoundingClientRect().top }] : []));
  }
  override componentDidUpdate(was: Readonly<{ open: Ref | null }>, _state: unknown, anchors: readonly Anchor[]): void {
    const { places, open } = this.props;
    // It draws the page again, which has a React root of its own: not while this one is at work.
    queueMicrotask(() => {
      const sheet = places.blocks()[0]?.marks.closest<HTMLElement>(".sheet");
      if (sheet && open !== was.open) steady(sheet, scrollerOf(sheet), () => { places.open(open); });
      else places.open(open);
    });
    // A thread that goes, as a refused comment's does, has the box in it for a moment.
    const [first] = anchors;
    if (first?.element instanceof HTMLTextAreaElement && first.element.isConnected && document.activeElement !== first.element) first.element.focus({ preventScroll: true });
    const anchor = anchors.find(({ element }) => element.isConnected);
    if (!anchor) return;
    const moved = anchor.element.getBoundingClientRect().top - anchor.top;
    if (Math.abs(moved) <= 1) return;
    const scroller = scrollerOf(anchor.element as HTMLElement) ?? document.documentElement;
    // The browser would correct it a second time.
    scroller.style.overflowAnchor = "none";
    scroller.scrollBy(0, moved);
    requestAnimationFrame(() => requestAnimationFrame(() => { scroller.style.overflowAnchor = ""; }));
  }
  override render(): ReactNode {
    return this.props.children;
  }
}
