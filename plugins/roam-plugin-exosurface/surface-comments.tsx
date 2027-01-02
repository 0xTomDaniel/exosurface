// The comments on the open surface's blocks: which block's are open, what a person sends, and what they have read. The words are
// written in Exo's field (editor/asking.tsx), which this opens for them. The screen is editor/comments.tsx, the places on the page are editor/comment-places.ts, and the rules are editor/threads.ts.
import { BACKGROUND_CONTEXT, type SessionId, uuidv7, withCancel } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, slotOf, useAction, useHeld, useHost, useMe, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { Component, memo, type ReactNode, type RefObject, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import type { Report, SurfaceActs } from "./contract.ts";
import { type Call, type Delivery, openDelivery, type Settled, WaitingActsSlot } from "./deliver.ts";
import { type CommentTarget, type FieldAt, offerField, shutField } from "./editor/asking.tsx";
import type { TargetNow } from "./editor/asking-live.tsx";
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
import { actIn, receiptOf, wasAsked } from "./editor/receipt.ts";
import { ResponseRow } from "./editor/response-row.tsx";
import { type Response, under } from "./editor/responses.ts";
import { isAtTop, steady } from "./editor/steady.ts";
import { useLate } from "./editor/status-line.tsx";
import { draftKey, draftOn, isBy, type PersonId, type ThreadId, type Threads, threadsOn, threadToOpen, type Time, unreadIn } from "./editor/threads.ts";
import { withoutMarks } from "./editor/word-marks.ts";
import { messages as texts } from "./messages.ts";
import type { OwnPlace } from "./own-page.tsx";
import { SurfaceThreads } from "./surface-threads-contract.ts";
import { arrived, begunOn, keyOf, placed, repliesOn, type SentComment, sending, shownWords, takenBack, UnsentSlot, withSent } from "./unsent-comments.ts";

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
  readonly field: FieldAt;
  readonly onField: (change: FieldAt | ((was: FieldAt) => FieldAt)) => void;
  /** Gets what the comments know and do of what the field is for; undefined: it is for none of theirs. */
  readonly onTarget: (now: TargetNow | undefined) => void;
  /** The person goes to a block's replies by the bar: opens the folds around it. */
  readonly leadsTo?: (block: Ref) => void;
  /** The heading of the section a block is in; null: none. */
  readonly sectionOf: (block: Ref) => Ref | null;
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
  /** The one shown whole; null: none. */
  readonly thread: ThreadId | null;
  /** In that thread, others' messages later than this are marked New for as long as it is open. */
  readonly newAfter: Time;
  /** The thread's newest message goes to the middle of the window once it is drawn. */
  readonly sought?: boolean;
}

function OnBlocks(props: Props & { readonly live: Live; readonly me: { readonly person: PersonId; readonly name: string } }) {
  const { session, places, live, me, field, onField, onTarget } = props;
  const { messages, resolved, joined, mine } = live.data;
  const { person, name } = me;
  const [unsent, setUnsent] = usePageSlot(UnsentSlot, session);
  const lineOf = useMemo(() => linesOf(joined), [joined]);
  const threads = useMemo(() => {
    const sent = unsent.sent.map((one) => ({ ...one, block: lineOf(one.block) }));
    return withSent(threadsFrom({ messages, resolved, joined, mine }, person), sent, { person, name });
  }, [messages, resolved, joined, mine, unsent.sent, lineOf, person, name]);
  const words = useMemo(() => shownWords(unsent, joined), [unsent, joined]);
  const replies = useMemo(() => repliesOn(unsent, joined), [unsent, joined]);
  useEffect(() => { setUnsent((was) => placed(was, [...messages, ...was.sent])); }, [messages, unsent, setUnsent]);
  const blocks = useSyncExternalStore(places.subscribe, places.blocks);
  const [wanted, setOpen] = useState<Open | null>(null);
  /** The tries the person asked for on this page: the failure before one is not shown any more. */
  const [trying, setTrying] = useState<readonly string[]>([]);
  const [why, setWhy] = useState<{ readonly block: Ref; readonly say: string }>();
  const refusedOn = why && lineOf(why.block);
  const acting = useAction();
  const delivery = useSending(props, live);
  const { t } = useMessages(texts);

  /** What the person writes, while the field is open for it. */
  const target = field.open && field.target.to !== "exo" ? field.target : null;
  const key = target && keyOf(target);
  // Whatever the person writes about is open.
  const line = target ? lineOf(target.block) : wanted && lineOf(wanted.block);
  // The page hears of the lines and of what was joined one after the other: for a moment they may be on a line that is not drawn. They stay as they are, off the page.
  const about = blocks.find(({ ref }) => ref === line);
  const isShown = about !== undefined;
  const onBlock = line === null ? [] : threadsOn(threads, line);
  const isOnLine = wanted !== null && lineOf(wanted.block) === line;
  const open = line === null ? null : { block: line, newAfter: isOnLine ? wanted.newAfter : 0, thread: isOnLine && onBlock.some(({ id }) => id === wanted.thread) ? wanted.thread : null };

  /** The block whose mark takes the focus once its comments are closed. */
  const back = useRef<Ref>(null);
  const [arriving] = useState(() => new Arriving());
  const show = (block: Ref, thread: ThreadId | null, sought = false) => {
    setOpen({ block, thread, newAfter: thread === null ? 0 : readTo(threads, thread, person), sought });
  };
  useImperativeHandle(props.opener, () => (block: Ref, thread: ThreadId, sought = false) => {
    const byItself = arriving.touched();
    show(block, thread, sought);
    // They had opened by themselves in a fold.
    if (byItself) queueMicrotask(() => { reads.current(); });
  });
  /** What the field was opened for, in the words it had then: a line may go, and a thread may go on. */
  const [named, setNamed] = useState<{ readonly key: string; readonly words: string }>();
  const wordsOn = (block: Ref) => {
    const its = blocks.find(({ ref }) => ref === block);
    return its && (withoutMarks(its.line.textContent).trim() || t("fieldEmptyLine"));
  };
  /** The words a reply answers: the newest that are not the person's own. */
  const answered = ({ block, thread }: CommentTarget & { readonly to: "reply" }) => {
    const its = threadsOn(threads, lineOf(block)).find(({ id }) => id === thread)?.messages;
    return (its?.findLast((one) => !isBy(one, person)) ?? its?.[0])?.text.replace(/\s+/g, " ").trim();
  };
  const noneOf = (to: CommentTarget) => t(to.to === "reply" ? "fieldNoThread" : "fieldNoLine");
  /** Opens the field for a new comment or a reply. */
  const write = (to: CommentTarget) => {
    const block = lineOf(to.block);
    setNamed({ key: keyOf(to), words: (to.to === "reply" ? answered(to) : wordsOn(block)) ?? noneOf(to) });
    // What is open already keeps what is New in it, and the place of the button that led there.
    const thread = to.to === "reply" ? to.thread : null;
    if (open?.block !== block || open.thread !== thread) show(block, thread);
    onField({ target: to, open: true, back: () => backTo.current(to) });
  };
  const newOn = (block: Ref): CommentTarget => ({ to: "comment", block: begunOn(unsent, block, joined) });
  const showBlock = (block: Ref) => {
    const draft = draftOn(threads, words, block);
    show(block, draft !== null && "replyTo" in draft ? draft.replyTo : threadToOpen(threads, block, person));
  };
  /** From the menu of the block's handle. */
  const begin = useLatest((block: Ref) => {
    arriving.touched();
    write(newOn(block));
  });
  useEffect(() => {
    places.begunBy((block) => { begin.current(block); });
    return () => { places.begunBy(undefined); };
  }, [places, begin]);
  /** The thread whose Reply gets the cursor once it is drawn, or the field when that is open for it: what was pressed goes, and the focus would go with it. */
  const landing = useRef<ThreadId>(null);
  useEffect(() => {
    const { current: thread } = landing;
    landing.current = null;
    if (thread !== null) queueMicrotask(() => {
      const its = threadIn(places.host, thread);
      const to = target?.to === "reply" && target.thread === thread ? places.host.closest(".exo-editor")?.querySelector<HTMLElement>(".asking textarea") : its?.querySelector<HTMLElement>(".answer");
      to?.focus({ preventScroll: true });
      if (its) reveal(its);
    });
  });
  const close = (toMark: boolean) => {
    back.current = toMark && open ? open.block : null;
    setOpen(null);
    onField((was) => (was.target.to === "exo" ? was : shutField(was)));
    if (open?.block === refusedOn) setWhy(undefined);
  };
  useEffect(() => () => { queueMicrotask(() => { places.open(null); }); }, [places]);
  // After the page stands still again. Asked for with what is open, so that no draw before it takes the focus for nothing.
  const markOf = useLatest((block: Ref) => blocks.find(({ ref }) => ref === block)?.marks.querySelector("button"));
  useEffect(() => {
    if (wanted !== null || back.current === null) return;
    markOf.current(back.current)?.focus({ preventScroll: true });
    back.current = null;
  }, [wanted, markOf]);
  /** What gets the cursor once the field is closed by hand: where the person came from. */
  const backTo = useLatest((from: CommentTarget): HTMLElement | null | undefined => {
    const block = lineOf(from.block);
    const isEmpty = threadsOn(threads, block).length === 0;
    if (isEmpty) setOpen(null);
    return (isEmpty ? null : places.host.querySelector<HTMLElement>(from.to === "reply" ? `[data-t="${CSS.escape(from.thread)}"] .answer` : ".more")) ?? markOf.current(block);
  });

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
  /** The comment did not get there: its words go back to be sent again. */
  const takeBack = (comment: SentComment) => { setUnsent((was) => takenBack(was, comment)); };
  const follow = async (comment: SentComment, end: Promise<Settled>) => {
    const say = await refusal(end);
    if (say === undefined) return;
    takeBack(comment);
    setWhy({ block: comment.block, say });
    const { block, thread, first } = comment;
    onField(offerField(first ? { to: "comment", block } : { to: "reply", block, thread }, () => markOf.current(lineOf(block))));
  };
  useEffect(() => { setUnsent((was) => arrived(was, messages)); }, [messages, setUnsent]);
  // What the pages before this one sent, once: its answer is still to come, or it never got on its way.
  const earlier = useLatest(() => {
    if (delivery === undefined) return;
    const waiting = new Set(delivery.waiting().map(({ id }) => id));
    for (const comment of unsent.sent)
      if (waiting.has(comment.cause)) void follow(comment, delivery.settled(comment.cause));
      else if (!messages.some(({ id }) => id === comment.message)) {
        takeBack(comment);
        props.notTold(comment.finished ?? []); // No act that could be refused holds them.
      }
  });
  useEffect(() => { earlier.current(); }, [delivery, earlier]);

  const send = (text: string) => {
    if (field.target.to === "exo" || line === null || delivery === undefined) return;
    const { target: to } = field;
    const [cause, message] = [uuidv7(), uuidv7()];
    const first = to.to === "comment";
    const thread = first ? uuidv7() : to.thread;
    const comment = { cause, message, thread, block: line, first, text, finished: [...props.takeAlong()] };
    setWhy(undefined);
    setUnsent((was) => sending(was, keyOf(to), comment));
    setOpen({ block: line, thread, newAfter: newest(threads, thread) });
    landing.current = thread;
    void follow(comment, delivery.deliver("comment", cause, { cause, message, text, on: first ? { block: line, thread } : { thread }, finished: comment.finished }));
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
    const hasWords = (words.get(draftKey({ replyTo: thread })) ?? "").trim() !== "";
    if (!others && draftOn(threads, words, open.block, replies) === null) close(true);
    else if (hasWords) landing.current = thread;
    else {
      onField((was) => (was.target.to === "reply" && was.target.thread === thread ? shutField(was) : was));
      show(open.block, null);
    }
    void act("resolve", open.block, thread);
  };

  // A press or the focus elsewhere closes the comments, once the press has landed; in the field it is not elsewhere.
  // Off the page, with a line that is not drawn, they stay open for when it is back.
  const closing = useLatest(() => { if (isShown) close(false); });
  const isOpen = open !== null;
  const isWriting = useLatest(target !== null);
  const pressing = useRef(false);
  useEffect(() => {
    if (!isOpen) return;
    const life = new AbortController();
    const { signal } = life;
    const ours = (event: Event) => event.composedPath().some((one) => one === places.host || (one instanceof HTMLElement && (one.classList.contains("news") || one.classList.contains("marks") || one.classList.contains("menu") || one.classList.contains(isWriting.current ? "foot" : "asking"))));
    document.addEventListener("pointerdown", () => { pressing.current = true; }, { capture: true, signal });
    for (const end of ["pointerup", "pointercancel"]) document.addEventListener(end, () => { pressing.current = false; }, { capture: true, signal });
    document.addEventListener("click", (event) => { if (!ours(event)) closing.current(); }, { signal });
    // While the person writes, theirs stay open.
    places.host.addEventListener("focusout", ({ relatedTarget }) => {
      if (!isWriting.current && !pressing.current && relatedTarget instanceof Element && !places.host.contains(relatedTarget) && !relatedTarget.closest(".asking")) closing.current();
    }, { signal });
    return () => { life.abort(); };
  }, [isOpen, places, closing, isWriting]);

  const newestOf = useLatest((thread: ThreadId) => threads.messages.filter((one) => one.thread === thread).reduce((last, one) => (one.at >= last.at ? one : last), { id: "", at: 0 }).id);
  const reads = useReading(live, threads, person, about?.ref ?? null, places.host, arriving);
  useLayoutEffect(() => { arriving.shows(open?.block ?? null); }, [arriving, open?.block]);
  useArriving(arriving, threads.messages, places.host, (written) => wasAsked(written, person, props.causes), (at, busy) => {
    const cursor = cursorIn();
    const isIn = (block: Ref) => cursor !== undefined && props.sectionOf(block) === props.sectionOf(cursor);
    const to = arriving.toOpen(at, threads, { person: mine === null ? null : person, busy, open: open && { block: open.block, thread: open.thread, writing: target !== null }, isIn });
    if (to !== null) show(to.block, to.thread);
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

  // What the field is told of what it is for.
  const isGone = useLate(target !== null && (!isShown || (target.to === "reply" && !onBlock.some(({ id }) => id === target.thread))), GONE_MS);
  const isResolved = target?.to === "reply" && onBlock.some(({ id, resolved }) => id === target.thread && resolved);
  const is = isGone ? (isShown ? "thread gone" : "line gone") : isResolved ? "resolved" : "there";
  const refused = why !== undefined && refusedOn === line ? why.say : undefined;
  const before = key !== null && named?.key === key ? named.words : undefined;
  const targetWords = target === null ? undefined : (target.to === "comment" ? wordsOn(lineOf(target.block)) ?? before : before ?? answered(target)) ?? noneOf(target);
  const writtenAbout = useLatest(() => (target?.to === "reply" ? threadIn(places.host, target.thread) : null) ?? about?.line);
  const sendNow = useLatest(send);
  const canSend = delivery !== undefined;
  const showNow = useLatest(() => {
    if (line === null) return;
    props.leadsTo?.(line);
    requestAnimationFrame(() => {
      const it = writtenAbout.current();
      if (it) reveal(it);
    });
  });
  useLayoutEffect(() => {
    onTarget(targetWords === undefined ? undefined : { words: targetWords, is, refused, send: canSend ? (words) => { sendNow.current(words); } : undefined, show: () => { showNow.current(); } });
  }, [onTarget, targetWords, is, refused, canSend, sendNow, showNow]);
  // The field takes room, and so does a phone's keyboard: what the person writes about stays in sight above them, unless they scrolled away from it.
  useEffect(() => {
    const foot = places.blocks()[0]?.marks.closest(".exo-editor")?.querySelector<HTMLElement>(".foot");
    if (key === null || !foot) return;
    let end = Infinity;
    const grows = new ResizeObserver(() => {
      const it = writtenAbout.current(), was = end;
      end = foot.getBoundingClientRect().top;
      const at = it?.getBoundingClientRect();
      if (it && at && (was === Infinity || (at.bottom > 0 && at.top < Math.max(was, end)))) reveal(it);
    });
    grows.observe(foot);
    grows.observe(scrollerOf(foot) ?? document.documentElement);
    return () => { grows.disconnect(); };
  }, [key, places, writtenAbout]);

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
    onField(shutField);
    show(next, threadToOpen(threads, next, person), true);
  };
  const pressed = useLatest((ref: Ref, does: MarkPress) => {
    const isIt = open?.block === ref;
    const byItself = arriving.touched();
    const draft = does === "draft" ? draftOn(threads, words, ref, replies) : null;
    if (does !== "count") {
      write(draft !== null && "replyTo" in draft ? { to: "reply", block: ref, thread: draft.replyTo } : newOn(ref));
      return;
    }
    onField(shutField);
    // Pressed where they opened by themselves, the count reads them.
    if (isIt && byItself) reads.current();
    else if (isIt) close(false);
    else showBlock(ref);
  });
  return (
    <Steady places={places} open={open?.block ?? null}>
      {props.news && fresh.length > 0 && createPortal(
        // The person's cursor stays in its line.
        <button type="button" className="main" onMouseDown={(event) => { event.preventDefault(); }} onClick={toNext}>{newsSays}</button>,
        props.news,
      )}
      {props.news && fresh.length === 0 && isPlaceKept && createPortal(
        // As wide as the button. It takes the press, and the cursor stays where it is.
        <span className="place" onMouseDown={(event) => { event.preventDefault(); }}><button type="button" inert>{t("newReplies", 0)}</button></span>,
        props.news,
      )}
      {why !== undefined && (!isShown || refusedOn !== open?.block) && target === null && <ErrorLine text={why.say} />}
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
            draft={(target === null || open?.block !== ref) && words.size > 0 && draftOn(threads, words, ref, replies) !== null}
            open={open?.block === ref}
            pressed={pressed}
          />,
          marks,
          ref,
        );
      })}
      {open && (views.length > 0 || ofBlock.length > 0) && createPortal(
        <>
          <Comments
            about={withoutMarks(about?.line.textContent ?? "")}
            threads={views}
            did={ofBlock.length > 0 && rowsOf(ofBlock, true)}
            open={open.thread}
            writing={target?.to === "reply" ? target.thread : null}
            person={person}
            agent="Exo"
            onOpen={(thread) => {
              show(open.block, thread);
              landing.current = thread;
            }}
            onNew={() => { write(newOn(open.block)); }}
            onReply={(thread) => { write({ to: "reply", block: open.block, thread }); }}
            onResolve={resolve}
            onReopen={(thread) => {
              landing.current = thread;
              void act("reopen", open.block, thread);
            }}
            onAgain={(thread, failed) => {
              landing.current = thread;
              void again(open.block, thread, failed);
            }}
            onClose={() => { close(true); }}
            onTouched={() => {
              arriving.touched();
              reads.current();
            }}
          />
          {why !== undefined && target === null && refusedOn === open.block && <p role="alert" className="refused">{why.say}</p>}
        </>,
        places.host,
      )}
    </Steady>
  );
}

/** The page draws a line anew, or its comments, one after the other: only what stays away is gone. */
const GONE_MS = 400;
/** Between what is written about and the field, or the bar. */
const AIR = 12;
const threadIn = (host: HTMLElement, thread: ThreadId) => host.querySelector(`[data-t="${CSS.escape(thread)}"]`);
/** Brings it between Exo's bar and the foot, by as little as that takes; of what is too high for that, its end. */
function reveal(one: Element): void {
  const page = one.closest(".exo-editor");
  const top = (page?.querySelector(".exo-bar")?.getBoundingClientRect().bottom ?? 0) + AIR;
  const end = (page?.querySelector(".foot")?.getBoundingClientRect().top ?? innerHeight) - AIR;
  const at = one.getBoundingClientRect();
  const by = at.bottom > end ? at.bottom - end : Math.min(0, Math.max(at.top - top, at.bottom - end));
  if (by !== 0) (scrollerOf(one as HTMLElement) ?? document.documentElement).scrollBy({ top: by, behavior: "instant" });
}
/** The block whose line or field the cursor is in, not one of its buttons. */
const cursorIn = (): Ref | undefined => document.activeElement?.closest(".sheet :is(.txt, .when, .val, textarea)")?.closest<HTMLElement>(".b")?.dataset["id"];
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
function useArriving(arriving: Arriving, messages: Threads["messages"], comments: HTMLElement, asked: (written: Time) => boolean, look: (at: Time, busy: boolean) => void): void {
  const now = useLatest(look), isAsked = useLatest(asked);
  const writing = useRef<Writing>(null);
  useEffect(() => {
    const watched = watchWriting(comments, () => { arriving.wrote(Date.now()); });
    writing.current = watched;
    return () => { watched.close(); };
  }, [arriving, comments]);
  useEffect(() => {
    arriving.told(Date.now(), messages, (written) => isAsked.current(written));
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
  }, [arriving, messages, now, isAsked]);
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
/** Whatever changes inside it, the comments of `open` coming or going too, the line the person is in keeps the focus and its place on the screen: the page scrolls by what came in above. Not at the page's top while nobody types. */
class Steady extends Component<{ readonly places: CommentPlaces; readonly open: Ref | null; readonly children: ReactNode }> {
  override getSnapshotBeforeUpdate(): readonly Anchor[] {
    const { blocks } = this.props.places;
    const frames = blocks().flatMap(({ marks }) => marks.closest(".b") ?? []);
    const seen = (one: Element) => {
      const { top, bottom } = one.getBoundingClientRect();
      return bottom > 60 && top < innerHeight;
    };
    const line = document.activeElement?.closest(".b");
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
