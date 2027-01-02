// When a comment of Exo's opens by itself, what it waits for, and until when it counts as new though it is on the screen. It
// draws nothing and has no clock: every call says what time it is, and `due` says when to ask again.
import type { Ref } from "./blocks.ts";
import { type Message, type PersonId, type ThreadId, type Threads, threadsOn, type Time, unreadIn } from "./threads.ts";

/** What the person is doing. */
export interface Here {
  /** null while it is not known who is looking. */
  readonly person: PersonId | null;
  /** A menu is open, something is dragged, or an input method is still composing a word. */
  readonly busy: boolean;
  /** The comments that are open; null: none. */
  readonly open: {
    readonly block: Ref;
    /** null: a new comment. */
    readonly thread: ThreadId | null;
    /** Their box has unsent words or the cursor. */
    readonly writing: boolean;
  } | null;
  /** Whether the person's cursor is in the section this block is in. */
  readonly isIn: (block: Ref) => boolean;
}
export interface ToOpen {
  readonly block: Ref;
  readonly thread: ThreadId;
}

/** The person writes no more once they have written nothing for this long. */
const PAUSE = 3000;
/** Asked again after this long, with a menu, a drag or a word open. */
const BUSY = 700;

export class Arriving {
  /** The messages told so far; null before the first time, for none of those arrives. */
  #known: ReadonlySet<string> | null = null;
  /** Exo's newest, until it opens or gives way. */
  #heard: Message | null = null;
  /** The person had asked for what Exo was at as it wrote that. */
  #isAsked = false;
  #written: Time = -Infinity;
  #due: Time | null = null;
  #untouched: Ref | null = null;

  /** When to call `toOpen` next. null: there is nothing to wait for. */
  get due(): Time | null {
    return this.#due;
  }

  /** The block whose comments opened by themselves and were not touched since: what they show is not read. */
  get untouched(): Ref | null {
    return this.#untouched;
  }

  /** The comments as they are now. Only what comes after the first time can open by itself. `wasAsked`: whether Exo was at anything the person had asked for then. */
  told(at: Time, messages: readonly Message[], wasAsked: (written: Time) => boolean): void {
    const known = this.#known;
    this.#known = new Set(messages.map(({ id }) => id));
    if (known === null) return;
    const newest = messages.filter(({ id, author }) => author.kind === "exo" && !known.has(id)).reduce<Message | null>((last, one) => (last && last.at > one.at ? last : one), null);
    if (newest === null) return;
    this.#heard = newest;
    this.#isAsked = wasAsked(newest.at);
    this.#due = at;
  }

  /** The person wrote or changed something on the surface. */
  wrote(at: Time): void {
    this.#written = at;
  }

  /** The person clicked or typed in the open comments. True: they had opened by themselves, and are read from now on. */
  touched(): boolean {
    const was = this.#untouched !== null;
    this.#untouched = null;
    return was;
  }

  /** The comments of this block are open now; null: none are. */
  shows(block: Ref | null): void {
    if (this.#untouched !== block) this.#untouched = null;
  }

  /** The thread to open now, without the focus. null: none, or not yet, and then `due` says when to ask again. */
  toOpen(at: Time, threads: Threads, { person, busy, open, isIn }: Here): ToOpen | null {
    const heard = this.#heard;
    if (heard === null) return null;
    const until = person === null || busy ? at + BUSY : this.#written + PAUSE;
    if (until > at || person === null) {
      this.#due = until;
      return null;
    }
    this.#heard = this.#due = null;
    const { block } = heard;
    const thread = threadsOn(threads, block).find(({ id }) => id === heard.thread);
    if (!thread || unreadIn(threads, thread, person) === 0) return null;
    // What the person has open stays, unless it is the same block's and they are not writing there.
    if (open && (open.thread === thread.id || open.block !== block || (open.writing && this.#untouched !== block))) return null;
    // Somebody at work there is not to have a remark nobody asked for come between their lines: its count tells of it.
    if (!this.#isAsked && thread.messages.every(({ author }) => author.kind === "exo") && isIn(block)) return null;
    this.#untouched = block;
    return { block, thread: thread.id };
  }
}
