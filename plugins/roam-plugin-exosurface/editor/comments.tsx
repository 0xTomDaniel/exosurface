// The comments under a block: its threads, one of them open for reply or none, and the box to write in. It draws what it
// is given and says what the person did; which thread is open, what is new and what gets saved are decided outside.
import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Receipt } from "./receipt.ts";
import { isBy, type Message, type PersonId, type Thread, type ThreadId, type Time } from "./threads.ts";

interface ThreadView {
  readonly thread: Thread;
  /** Others' messages later than this are marked New. */
  readonly newAfter: Time;
  readonly unread: number;
  /** null: the person has written nothing in it. */
  readonly receipt: Receipt | null;
  /** What Exo answered all the same, when that is not on the surface: it stands under the receipt. */
  readonly inWords?: ReactNode;
  /** What Exo asked for it and got a no to: under the receipt, which else would say no more than Seen or Done. */
  readonly refused?: ReactNode;
  /** What Exo did for the thread, by the message it stands under. */
  readonly did?: ReadonlyMap<Message["id"], ReactNode>;
}

export interface CommentsProps {
  /** The words of the block they are about. */
  readonly about: string;
  readonly threads: readonly ThreadView[];
  /** What Exo did for the block itself, as after an edit of it; it is no thread's. */
  readonly did?: ReactNode;
  /** The thread open for reply; null: the box writes a new comment. */
  readonly open: ThreadId | null;
  /** null while it is not known who is looking: then every person's words are theirs. */
  readonly person: PersonId | null;
  /** What the agent is called here. */
  readonly agent: string;
  /** Whose words the box holds: another place puts `draft` in it. */
  readonly place: string;
  /** The unsent words of `place` when it was opened. After that the box holds them; read them from `box`. */
  readonly draft: string;
  /** One element for as long as the comments are drawn: it moves between the threads and is never made again. */
  readonly box: RefObject<HTMLTextAreaElement | null>;
  readonly onOpen: (thread: ThreadId) => void;
  readonly onNew: () => void;
  readonly onSend: () => void;
  readonly onResolve: (thread: ThreadId) => void;
  readonly onReopen: (thread: ThreadId) => void;
  /** The person's newest message in this thread is to go to the agent again: `failed` is the act that failed there. */
  readonly onAgain: (thread: ThreadId, failed: string) => void;
  readonly onClose: () => void;
  /** Any click or key inside, before it does anything else. */
  readonly onTouched: () => void;
}

export function Comments(props: CommentsProps): ReactNode {
  const { about, threads, person, agent, place, draft, box } = props;
  const { onOpen, onNew, onResolve, onReopen, onAgain, onClose, onTouched } = props;
  const open = threads.find(({ thread }) => thread.id === props.open)?.thread;
  const section = useRef<HTMLElement>(null);
  // React would make the box again under another thread. It moves only when the person opens another thread, starts a new
  // comment or sends one; whatever others do goes in around it.
  const [row] = useState(() => {
    const made = document.createElement("div");
    made.className = "in";
    return made;
  });
  useLayoutEffect(() => {
    const to = section.current?.querySelector(".th.on") ?? section.current;
    if (!to || row.parentElement === to) return;
    const typing = document.activeElement === box.current;
    // For one case: the person sends a new comment and is composing the next before it is saved and has its thread.
    if (row.isConnected && to.isConnected && "moveBefore" in to) to.moveBefore(row, null);
    else to.append(row);
    if (typing && document.activeElement !== box.current) box.current?.focus({ preventScroll: true });
  });
  useLayoutEffect(() => {
    if (box.current) box.current.value = draft;
  }, [box, place, draft]);
  return (
    <section ref={section} className="thread" aria-label={`Comments on ${about || "this block"}`} onClickCapture={onTouched} onKeyDownCapture={onTouched}>
      <div className="top">
        <p className="dim">About: {about || "this block"}</p>
        <button type="button" className="shut" aria-label="Close comments" onClick={onClose}>
          ×
        </button>
      </div>
      {Boolean(props.did) && <div className="th">{props.did}</div>}
      <div className={open ? "list some" : "list"}>
        {threads.map((view) => (
          <div key={view.thread.id} data-t={view.thread.id} className={view.thread === open ? "th on" : "th"}>
            <div className="talks">
              {view.thread === open ? (
                <OpenThread view={view} person={person} agent={agent} onReopen={onReopen} onAgain={onAgain} />
              ) : view.thread.resolved ? (
                <ResolvedLine thread={view.thread} onOpen={onOpen} />
              ) : (
                <FoldedThread view={view} person={person} agent={agent} onOpen={onOpen} onResolve={onResolve} />
              )}
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="more" hidden={!open} onClick={onNew}>
        New comment
      </button>
      {createPortal(<ReplyBox {...props} thread={open} />, row)}
    </section>
  );
}

function ReplyBox({
  thread,
  box,
  onSend,
  onResolve,
  onClose,
}: CommentsProps & { readonly thread: Thread | undefined }): ReactNode {
  const hint = !thread ? "New comment" : thread.resolved ? "Reply and reopen" : "Reply";
  return (
    <>
      <textarea
        ref={box}
        rows={1}
        maxLength={4000}
        placeholder={hint}
        aria-label={hint}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            onSend();
          } else if (event.key === "Escape") onClose();
        }}
      />
      <button type="button" aria-label="Send comment" onClick={onSend}>
        {thread?.resolved ? "Reply and reopen" : "Send"}
      </button>
      <button
        type="button"
        aria-label="Resolve this thread"
        hidden={!thread || thread.resolved}
        onClick={() => {
          if (thread) onResolve(thread.id);
        }}
      >
        Resolve
      </button>
    </>
  );
}

function OpenThread({
  view: { thread, newAfter, receipt, inWords, refused, did },
  person,
  agent,
  onReopen,
  onAgain,
}: {
  readonly view: ThreadView;
  readonly onReopen: (thread: ThreadId) => void;
  readonly onAgain: (thread: ThreadId, failed: string) => void;
} & Reader): ReactNode {
  const newest = thread.messages.findLast((message) => isMine(message, person));
  return (
    <>
      {thread.messages.map((message) => [
        <Bubble
          key={message.id}
          message={message}
          person={person}
          agent={agent}
          fresh={!isMine(message, person) && message.at > newAfter}
        />,
        did?.get(message.id),
        message === newest && !thread.resolved && receipt !== null && (
          <p key="receipt" className={hasFailed(receipt) ? "dim rec failed" : "dim rec"}>
            {receiptWords(receipt)}
            {hasFailed(receipt) && (
              <button
                type="button"
                onClick={() => {
                  onAgain(thread.id, receipt.cause);
                }}
              >
                Try again
              </button>
            )}
          </p>
        ),
        message === newest && !thread.resolved && inWords,
        message === newest && !thread.resolved && refused,
      ])}
      {thread.resolved && (
        <div className="side">
          <span className="dim">Resolved</span>
          <button
            type="button"
            aria-label="Reopen this thread"
            onClick={() => {
              onReopen(thread.id);
            }}
          >
            Reopen
          </button>
        </div>
      )}
    </>
  );
}

// In a summary each run of words is one piece of text: in several, the browser sets its letters a little differently.

function ResolvedLine({
  thread,
  onOpen,
}: {
  readonly thread: Thread;
  readonly onOpen: (thread: ThreadId) => void;
}): ReactNode {
  const first = short(thread.messages[0].text);
  const replies = thread.messages.length - 1;
  return (
    <button
      type="button"
      className="fold res"
      aria-label={`Resolved: ${first}`}
      title={replies > 0 ? counted(replies) : ""}
      onClick={() => {
        onOpen(thread.id);
      }}
    >
      <b>Resolved</b>
      {` · ${first}`}
    </button>
  );
}

function FoldedThread({
  view: { thread, newAfter, unread, receipt, refused },
  person,
  agent,
  onOpen,
  onResolve,
}: {
  readonly view: ThreadView;
  readonly onOpen: (thread: ThreadId) => void;
  readonly onResolve: (thread: ThreadId) => void;
} & Reader): ReactNode {
  const first = thread.messages[0];
  const last = thread.messages.at(-1) ?? first;
  const replies = thread.messages.length - 1;
  const mine = isMine(first, person);
  const open = (): void => {
    onOpen(thread.id);
  };
  return (
    <>
      <Bubble
        message={first}
        person={person}
        agent={agent}
        fresh={!mine && first.at > newAfter}
        onPress={() => {
          if (!getSelection()?.toString()) open();
        }}
      />
      <div className={mine ? "side r" : "side"}>
        {unread > 0 && replies > 0 && (
          <span className="nw">{unread === 1 ? "New" : `${String(unread)} new`}</span>
        )}
        <button
          type="button"
          className="fold"
          aria-label={
            replies > 0
              ? `Open thread, ${counted(replies)}: ${short(first.text)}`
              : `Reply: ${short(first.text)}`
          }
          onClick={open}
        >
          {replies > 0 ? (
            <>
              {`${counted(replies)} · `}
              <b>{`${nameOf(last, person, agent)}: `}</b>
              {short(last.text)}
            </>
          ) : (
            "Reply"
          )}
        </button>
        {receipt !== null && <span className="dim rec">{hasFailed(receipt) ? "Not done" : receiptWords(receipt)}</span>}
        {typeof receipt === "object" && receipt !== null && "done" in receipt && last.author.kind === "exo" && (
          <button
            type="button"
            aria-label={`Resolve: ${short(first.text)}`}
            onClick={() => {
              onResolve(thread.id);
            }}
          >
            Resolve
          </button>
        )}
      </div>
      {refused}
    </>
  );
}

interface Reader {
  readonly person: PersonId | null;
  readonly agent: string;
}

/** One message. Also in the list of removed blocks. */
export function Bubble({
  message,
  person,
  agent,
  fresh,
  onPress,
}: {
  readonly message: Message;
  readonly fresh: boolean;
  readonly onPress?: () => void;
} & Reader): ReactNode {
  const mine = isMine(message, person);
  return (
    <p
      className={`msg${mine ? " me" : ""}${onPress ? " go" : ""}`}
      data-m={message.id}
      {...(onPress ? { onClick: onPress } : {})}
    >
      <b className={`${message.author.kind === "exo" ? "p" : "y"}${mine ? " vh" : ""}`}>
        {nameOf(message, person, agent)}
        <span className="vh">: </span>
      </b>
      {message.text}
      {fresh && <span className="nw">New</span>}
    </p>
  );
}

function isMine(message: Message, person: PersonId | null): boolean {
  return person === null ? message.author.kind === "person" : isBy(message, person);
}

function nameOf(message: Message, person: PersonId | null, agent: string): string {
  if (message.author.kind === "exo") return agent;
  return isMine(message, person) ? "You" : message.author.name || "Someone";
}

function counted(replies: number): string {
  return replies === 1 ? "1 reply" : `${String(replies)} replies`;
}

function short(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 140);
}

function hasFailed(receipt: Receipt): receipt is Extract<Receipt, { failed: string }> {
  return typeof receipt === "object" && "failed" in receipt;
}

function receiptWords(receipt: Receipt): string {
  if (receipt === "sent") return "Sent";
  if (receipt === "seen") return "Seen";
  if ("failed" in receipt) return receipt.failed;
  const minutes = Math.round(receipt.done / 60000);
  if (minutes < 1) return "Done in under a minute";
  if (minutes < 60) return `Done in ${String(minutes)} min`;
  return `Done in ${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
}
