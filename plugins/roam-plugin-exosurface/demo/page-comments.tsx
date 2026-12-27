// The comments of the editor on the prototype's page: between what the page saves and the threads module, and between the
// page's script and the comments' screen. The server bundles it into the page as `comments`. It goes when the page goes.
import { createRoot } from "react-dom/client";
import { createPortal, flushSync } from "react-dom";
import { Bubble, Comments, type Receipt } from "../editor/comments.tsx";
import {
  draftKey,
  draftOn,
  isBy,
  propose,
  threadsOn,
  threadToOpen,
  unreadIn,
  type Act,
  type Drafts,
  type Message,
  type PersonId,
  type Thread,
  type ThreadId,
  type Threads,
  type Time,
} from "../editor/threads.ts";

/** A comment as the page saves it, under "m:" and its id. */
interface SavedMessage {
  readonly block: string;
  /** Its thread; without one, the block's oldest message without one. */
  readonly t?: string;
  readonly who: string;
  readonly person?: string;
  readonly name?: string;
  readonly text: string;
  readonly at: Time;
  /** On a reply of the agent's: the change is made. */
  readonly done?: boolean;
}

/**
 * Everything the page saves, by key. Beside the comments: "tr:" + thread, when it was resolved; "rd:" + person + thread,
 * the time read up to; "in:" + person, when they first opened the page; "sn:" + thread, when the agent last picked it up.
 */
type Saved = Record<string, unknown>;

/** null: not known who is looking; then every person's words are theirs. */
type Looking = PersonId | null;

/** A thread as the rest of the page reads it. */
interface PageThread {
  readonly id: ThreadId;
  readonly resolved: boolean;
  readonly msgs: readonly (SavedMessage & { readonly id: string })[];
}

export function threadsOf(saved: Saved, me: Looking, block: string): readonly PageThread[] {
  return threadsOn(threadsIn(saved, me), block).map(({ id, resolved, messages }) => ({
    id,
    resolved,
    msgs: messages.map((message) => ({ ...savedMessage(saved, message.id), id: message.id })),
  }));
}

export function unread(saved: Saved, me: Looking, block: string, thread: ThreadId): number {
  const threads = threadsIn(saved, me);
  const found = threadsOn(threads, block).find(({ id }) => id === thread);
  return found ? unreadIn(threads, found, me ?? "") : 0;
}

export function toOpen(saved: Saved, me: Looking, block: string): ThreadId | null {
  return threadToOpen(threadsIn(saved, me), block, me ?? "");
}

export function readTo(saved: Saved, me: Looking, thread: ThreadId): Time {
  return Math.max(time(saved[readKey(me, thread)]), me === null ? 0 : time(saved[`in:${me}`]));
}

/** The key of the unsent words for a reply in `thread`, or for a new comment on `block`. */
export function wordsKey(block: string, thread: ThreadId | null): string {
  return draftKey(thread === null ? { newOn: block } : { replyTo: thread });
}

/** Where `block` holds unsent words. undefined: nowhere; null: in a new comment. */
export function wordsOn(
  saved: Saved,
  me: Looking,
  drafts: Drafts,
  block: string,
): ThreadId | null | undefined {
  const place = draftOn(threadsIn(saved, me), drafts, block);
  if (place === null) return undefined;
  return "replyTo" in place ? place.replyTo : null;
}

type PageAct =
  | { readonly do: "add"; readonly block: string; readonly thread: ThreadId; readonly message: string; readonly text: string }
  | { readonly do: "reply"; readonly thread: ThreadId; readonly message: string; readonly text: string }
  | { readonly do: "resolve" | "reopen"; readonly thread: ThreadId }
  | { readonly do: "read"; readonly thread: ThreadId; readonly message: string };

/** Does a person's act on `saved`, the page's own copy inside one save. Throws what the person is told when it is refused. */
export function act(saved: Saved, me: Looking, name: string, what: PageAct): void {
  const author = { kind: "person", person: me ?? "", name } as const;
  // The page never tries an act again, so any id will do and the record of it is not saved.
  const whole: Act = { id: "", at: Date.now(), author, ...what };
  const answer = propose(threadsIn(saved, me), whole);
  if (!answer.ok) throw new Error(answer.say);
  for (const write of answer.writes) {
    if (write.write === "message") {
      const { id, block, thread, text, at } = write.message;
      const by = me === null ? {} : { person: me, name };
      saved[`m:${id}`] = { block, t: thread, who: "you", ...by, text, at } satisfies SavedMessage;
    } else if (write.write === "resolved") saved[`tr:${write.thread}`] = write.at ?? 0;
    else if (write.write === "read") saved[readKey(me, write.thread)] = write.upTo;
  }
}

export { orderAround } from "../editor/order-around.ts";

interface Shown {
  readonly saved: Saved;
  readonly me: Looking;
  /** Whether it is known who is looking, or never will be: else nothing is marked New. */
  readonly known: boolean;
  readonly agent: string;
  readonly block: string;
  readonly about: string;
  readonly open: ThreadId | null;
  /** In the open thread, others' messages later than this are marked New. */
  readonly since: Time;
}

interface Pressed {
  readonly open: (thread: ThreadId) => void;
  readonly fresh: () => void;
  readonly send: () => void;
  readonly resolve: (thread: ThreadId) => void;
  readonly reopen: (thread: ThreadId) => void;
  readonly close: () => void;
  readonly touched: () => void;
}

/** The open block's comments on the page. `show` has drawn when it returns. */
export class Card {
  /** Whose words the box holds, by `wordsKey`. */
  key = "";
  /** Drawn from outside the page straight into it: the section is the page's own child, which puts it in its place. */
  readonly #root = createRoot(document.createElement("div"));
  readonly #page: Element;
  #section: Element | null = null;
  readonly #box: { current: HTMLTextAreaElement | null } = { current: null };
  readonly #pressed: Pressed;
  #draft = "";

  constructor(pressed: Pressed) {
    const page = document.getElementById("page");
    if (!page) throw new Error("no #page to draw the comments in");
    this.#page = page;
    this.#pressed = pressed;
  }

  get el(): Element {
    if (!this.#section) throw new Error("the comments are not drawn yet");
    return this.#section;
  }

  get in(): HTMLTextAreaElement {
    if (!this.#box.current) throw new Error("the comments are not drawn yet");
    return this.#box.current;
  }

  get isConnected(): boolean {
    return this.#section?.isConnected === true;
  }

  contains(node: Node | null): boolean {
    return this.#section?.contains(node) === true;
  }

  /** The newest message of a thread that is drawn, else all of the comments. */
  newest(thread: ThreadId | null): Element | null {
    const row = [...this.el.querySelectorAll<HTMLElement>(".th")].find(({ dataset }) => dataset["t"] === thread);
    return row?.querySelector(".msg:last-of-type") ?? this.el;
  }

  message(id: string): Element | null {
    return this.el.querySelector(`[data-m="${CSS.escape(id)}"]`);
  }

  /** The words of another place go into `drafts`, this place's come out of it. */
  show({ saved, me, known, agent, block, about, open, since }: Shown, drafts: Map<string, string>): void {
    const key = wordsKey(block, open);
    const typing = this.key !== "" && document.activeElement === this.in;
    if (this.key !== key) {
      if (this.key !== "") drafts.set(this.key, this.in.value);
      this.#draft = drafts.get(key) ?? "";
      drafts.delete(key);
      this.key = key;
    }
    const threads = threadsIn(saved, me);
    const views = threadsOn(threads, block).map((thread) => ({
      thread,
      newAfter: thread.id === open ? since : known ? readTo(saved, me, thread.id) : Infinity,
      unread: known ? unreadIn(threads, thread, me ?? "") : 0,
      receipt: receipt(saved, me, thread),
    }));
    const pressed = this.#pressed;
    flushSync(() => {
      this.#root.render(
        createPortal(
          <Comments
            about={about}
            threads={views}
            open={open}
            person={me}
            agent={agent}
            place={key}
            draft={this.#draft}
            box={this.#box}
            onOpen={pressed.open}
            onNew={pressed.fresh}
            onSend={pressed.send}
            onResolve={pressed.resolve}
            onReopen={pressed.reopen}
            onClose={pressed.close}
            onTouched={pressed.touched}
          />,
          this.#page,
        ),
      );
    });
    this.#section ??= this.#page.querySelector(":scope > .thread");
    // Its thread can have gone from the page with the box in it.
    if (typing && document.activeElement !== this.in) this.in.focus({ preventScroll: true });
  }
}

/** A thread's messages for the list of removed blocks, which has no box to answer in. */
export function talk(saved: Saved, me: Looking, agent: string, block: string, thread: ThreadId): Element {
  const el = document.createElement("div");
  el.className = "talks";
  const found = threadsOn(threadsIn(saved, me), block).find(({ id }) => id === thread);
  flushSync(() => {
    createRoot(el).render(
      found?.messages.map((message) => (
        <Bubble key={message.id} message={message} person={me} agent={agent} fresh={false} />
      )),
    );
  });
  return el;
}

/** How far the agent is with the person's newest message in a thread. */
function receipt(saved: Saved, me: Looking, { id, messages }: Thread): Receipt | null {
  const mine = messages.findLast((message) => isBy(message, me ?? ""));
  if (!mine) return null;
  const replies = messages.filter((message) => message.author.kind === "exo" && message.at > mine.at);
  const done = replies.find((message) => savedMessage(saved, message.id).done === true);
  if (done) return { done: done.at - mine.at };
  return replies.length > 0 || time(saved[`sn:${id}`]) >= mine.at ? "seen" : "sent";
}

function threadsIn(saved: Saved, me: Looking): Threads {
  const resolved = new Map<ThreadId, Time>();
  const upTo = new Map<ThreadId, Time>();
  const ids: string[] = [];
  const read = readKey(me, "");
  for (const [key, value] of Object.entries(saved)) {
    if (!value) continue;
    if (key.startsWith("m:")) ids.push(key.slice(2));
    else if (key.startsWith("tr:")) resolved.set(key.slice(3), time(value));
    else if (key.startsWith(read)) upTo.set(key.slice(read.length), time(value));
  }
  const oldest = new Map<string, ThreadId>();
  const messages = ids
    .map((id) => ({ id, ...savedMessage(saved, id) }))
    .sort((a, b) => a.at - b.at)
    .map(({ id, block, t, who, person, name, text, at }): Message => {
      if (t === undefined && !oldest.has(block)) oldest.set(block, id);
      return {
        id,
        thread: t ?? oldest.get(block) ?? id,
        block,
        author:
          who === "pi"
            ? { kind: "exo", session: "" }
            : { kind: "person", person: me === null ? "" : (person ?? me), name: name ?? "" },
        text,
        at,
      };
    });
  const since = me === null ? 0 : time(saved[`in:${me}`]);
  return { messages, resolved, readers: new Map([[me ?? "", { since, upTo }]]), acts: new Map() };
}

function savedMessage(saved: Saved, id: string): SavedMessage {
  return saved[`m:${id}`] as SavedMessage;
}

function readKey(me: Looking, thread: ThreadId): string {
  return `rd:${me === null ? "" : `${me}:`}${thread}`;
}

function time(value: unknown): Time {
  return typeof value === "number" ? value : 0;
}
