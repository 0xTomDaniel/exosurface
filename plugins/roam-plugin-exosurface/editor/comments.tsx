// The comments under a block, to read: its threads, one of them whole or none, and that the person answers. The words are written
// in Exo's field (asking.tsx). It draws what it is given and says what the person did; which thread is open, what is new and
// what gets saved are decided outside.
import type { ReactNode } from "react";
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
  /** The thread shown whole; null: none was opened. */
  readonly open: ThreadId | null;
  /** The thread the person writes a reply to: whole too, and outlined. */
  readonly writing: ThreadId | null;
  /** null while it is not known who is looking: then every person's words are theirs. */
  readonly person: PersonId | null;
  /** What the agent is called here. */
  readonly agent: string;
  readonly onOpen: (thread: ThreadId) => void;
  readonly onNew: () => void;
  readonly onReply: (thread: ThreadId) => void;
  readonly onResolve: (thread: ThreadId) => void;
  readonly onReopen: (thread: ThreadId) => void;
  /** The person's newest message in this thread is to go to the agent again: `failed` is the act that failed there. */
  readonly onAgain: (thread: ThreadId, failed: string) => void;
  readonly onClose: () => void;
  /** Any click or key inside, before it does anything else. */
  readonly onTouched: () => void;
}

export function Comments(props: CommentsProps): ReactNode {
  const { about, threads, person, agent, writing } = props;
  const { onOpen, onNew, onReply, onResolve, onReopen, onAgain, onClose, onTouched } = props;
  const isWhole = ({ id }: Thread): boolean => id === props.open || id === writing;
  return (
    <section
      className="thread"
      aria-label={`Comments on ${about || "this block"}`}
      onClickCapture={onTouched}
      onKeyDownCapture={onTouched}
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
    >
      <div className="top">
        <p className="dim">About: {about || "this block"}</p>
        <button type="button" className="shut" aria-label="Close comments" onClick={onClose}>
          ×
        </button>
      </div>
      {Boolean(props.did) && <div className="th">{props.did}</div>}
      <div className={threads.some(({ thread }) => isWhole(thread)) ? "list some" : "list"}>
        {threads.map((view) => (
          <div key={view.thread.id} data-t={view.thread.id} className={`th${isWhole(view.thread) ? " on" : ""}${view.thread.id === writing ? " to" : ""}`}>
            <div className="talks">
              {isWhole(view.thread) ? (
                <OpenThread view={view} person={person} agent={agent} onReply={onReply} onResolve={onResolve} onReopen={onReopen} onAgain={onAgain} />
              ) : view.thread.resolved ? (
                <ResolvedLine thread={view.thread} person={person} agent={agent} onOpen={onOpen} />
              ) : (
                <FoldedThread view={view} person={person} agent={agent} onOpen={onOpen} onReply={onReply} onResolve={onResolve} />
              )}
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="more" onClick={onNew}>
        New comment
      </button>
    </section>
  );
}

function OpenThread({
  view: { thread, newAfter, receipt, inWords, refused, did },
  person,
  agent,
  onReply,
  onResolve,
  onReopen,
  onAgain,
}: {
  readonly view: ThreadView;
  readonly onReply: (thread: ThreadId) => void;
  readonly onResolve: (thread: ThreadId) => void;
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
      <div className="side">
        {thread.resolved && <span className="dim">{resolvedWords(thread, person, agent)}</span>}
        <button
          type="button"
          className="answer"
          onClick={() => {
            onReply(thread.id);
          }}
        >
          Reply
        </button>
        {thread.resolved ? (
          <button
            type="button"
            aria-label="Reopen this thread"
            onClick={() => {
              onReopen(thread.id);
            }}
          >
            Reopen
          </button>
        ) : (
          <button
            type="button"
            aria-label="Resolve this thread"
            onClick={() => {
              onResolve(thread.id);
            }}
          >
            Resolve
          </button>
        )}
      </div>
    </>
  );
}

// In a summary each run of words is one piece of text: in several, the browser sets its letters a little differently.

function ResolvedLine({
  thread,
  person,
  agent,
  onOpen,
}: {
  readonly thread: Thread;
  readonly onOpen: (thread: ThreadId) => void;
} & Reader): ReactNode {
  const resolved = resolvedWords(thread, person, agent);
  const first = short(thread.messages[0].text);
  const replies = thread.messages.length - 1;
  return (
    <button
      type="button"
      className="fold res"
      aria-label={`${resolved}: ${first}`}
      title={replies > 0 ? counted(replies) : ""}
      onClick={() => {
        onOpen(thread.id);
      }}
    >
      <b>{resolved}</b>
      {` · ${first}`}
    </button>
  );
}

function FoldedThread({
  view: { thread, newAfter, unread, receipt, refused },
  person,
  agent,
  onOpen,
  onReply,
  onResolve,
}: {
  readonly view: ThreadView;
  readonly onOpen: (thread: ThreadId) => void;
  readonly onReply: (thread: ThreadId) => void;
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
          onClick={
            replies > 0
              ? open
              : () => {
                  onReply(thread.id);
                }
          }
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

function isMine(message: Pick<Message, "author">, person: PersonId | null): boolean {
  return person === null ? message.author.kind === "person" : isBy(message, person);
}

function nameOf(message: Message, person: PersonId | null, agent: string): string {
  if (message.author.kind === "exo") return agent;
  return isMine(message, person) ? "You" : message.author.name || "Someone";
}

/** Who resolved it, where that is known: never a guess. */
function resolvedWords({ resolvedBy: by }: Thread, person: PersonId | null, agent: string): string {
  if (by === undefined) return "Resolved";
  if (by.kind === "exo") return `Resolved by ${agent}`;
  return `Resolved by ${isMine({ author: by }, person) ? "you" : by.name || "someone"}`;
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
