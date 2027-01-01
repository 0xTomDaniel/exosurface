// The way of a person's acts from the page to the server: the one place that sends one again, since Pi Roam resends no call.
// An act is kept on the device before it is first sent, goes under the same id until the server has decided it, and only then
// the next one goes. What a page leaves behind, by a reload, a close or a crash, the page that has the surface next takes
// over. Only the page whose claim was answered may open a delivery: the server refuses any other (`elsewhere`).
import { type Context, isChordError, PluginError, sleep } from "@earendil-works/pi-roam/v1";
import { plugin, type SlotHandle, type StoredSlotValue } from "@earendil-works/pi-roam/v1/web";

/** One waiting act as the device keeps it. No interface: Pi Roam stores types only that say all they hold. */
type WaitingAct = Readonly<{
  /** Its number among the acts its record ever held, from 1: what a later page notes when it takes the record over. */
  n: number;
  /** What the server takes once: a press's cause, an edit's operation. It is inside `act` too. */
  id: string;
  /** Which of the page's calls takes it. */
  kind: string;
  /** What is sent; replaced once, by what `ready` gave. */
  act: StoredSlotValue;
  /** It may have reached the server: never changed again. */
  sent?: true;
}>;
/** The record of one page on one surface. That page alone writes it. */
export type WaitingActs = Readonly<{
  /** The number of the newest act it ever held. */
  last: number;
  /** In the order they go. */
  acts: readonly WaitingAct[];
  /** Up to which number the acts of older pages, by page, were taken over: by this page or one before it. */
  taken: Readonly<Record<string, number>>;
}>;

const isRecord = (value: unknown): value is WaitingActs =>
  typeof value === "object" && value !== null && "last" in value && "acts" in value && Array.isArray(value.acts) && "taken" in value;

/**
 * A page's record, its part `<session>:<page>`. The version stays 1: Pi Roam gives a record of another version to nobody, and
 * the acts in it would be lost. So a change only adds optional fields, or a new kind of act.
 */
export const WaitingActsSlot = plugin("exosurface.surfaces").pageSlot<WaitingActs>("waiting-acts", {
  initial: { last: 0, acts: [], taken: {} },
  stored: { version: 1, parse: (value) => (isRecord(value) ? value : undefined), evict: "last" },
});

/** One of the page's calls. */
export interface Call<Act, Answer> {
  /**
   * Before the first send only: gives the act to send, and may wait as long as it needs, the acts behind it too. What it gives
   * is kept before it goes. When it fails, the act ends refused and the acts behind it go on.
   */
  readonly ready?: (act: Act, context: Context) => Promise<Act>;
  readonly send: (act: Act, context: Context) => Promise<Answer>;
  /**
   * The act ends refused, for whatever reason, and leaves the device right after this: here the person gets back the words it
   * holds. A call without it has no words, or its caller keeps them until the act is settled.
   */
  readonly dropped?: (act: Act) => void;
}
/** Any call, whatever act it takes: its `ready` gives that act again. */
type Calls = Readonly<Record<string, { readonly ready?: (act: never, context: Context) => Promise<unknown>; readonly send: (act: never, context: Context) => Promise<unknown>; readonly dropped?: (act: never) => void }>>;
type ActOf<C> = C extends { readonly send: (act: infer Act, context: Context) => Promise<unknown> } ? Act : never;
type AnswerOf<C> = C extends { readonly send: (act: never, context: Context) => Promise<infer Answer> } ? Answer : never;

export type Settled<Answer = unknown> =
  | { readonly how: "answered"; readonly answer: Answer }
  /** The server's no as an answer, `ok: false`, or as an error; or what `ready` failed with. */
  | { readonly how: "refused"; readonly answer: Answer }
  | { readonly how: "refused"; readonly error: unknown }
  /** Not decided here: it is not waiting on this page, the page lost the surface, or no call of the page takes its kind. */
  | { readonly how: "unknown" };

/** An act that waits, for the page to show. */
export interface Waits {
  readonly id: string;
  readonly kind: string;
  /** False: the device could not keep it, so a reload loses it. */
  readonly kept: boolean;
  /** `again`: it was sent and has to go once more, as the server is away or busy. */
  readonly state: "preparing" | "sending" | "again";
}

export interface Delivery<C extends Calls> {
  /** Keeps the act, then sends it once every act before it is decided. The same id again is the same act. */
  deliver<K extends keyof C & string>(kind: K, id: string, act: ActOf<C[K]> & StoredSlotValue): Promise<Settled<AnswerOf<C[K]>>>;
  /** How an act ends, by its id: one an older page left too. */
  settled(id: string): Promise<Settled>;
  /** How every act waiting now ends, by id. */
  allSettled(): Promise<ReadonlyMap<string, Settled>>;
  /** The acts waiting now, in order: the same array until something changes. */
  readonly waiting: () => readonly Waits[];
  /** Whether no act is still to be decided. Not once the page lost the surface: then none waits here, and those left go on elsewhere. */
  readonly allDecided: () => boolean;
  readonly subscribe: (changed: () => void) => () => void;
}

const UNKNOWN = { how: "unknown" } as const;
const AGAIN_AFTER_MS = 500;

/** Whether an answer or an error says `code`. */
const says = (value: unknown, code: string): boolean => typeof value === "object" && value !== null && "code" in value && value.code === code;
const isNo = (answer: unknown): boolean => typeof answer === "object" && answer !== null && "ok" in answer && answer.ok === false;
/** The server could not decide it now: `busy` from the live document, `again` from a press. */
const isLater = (answer: unknown): boolean => says(answer, "busy") || (isNo(answer) && (answer as { readonly again?: unknown }).again === true);

/**
 * Opens the delivery of `page`, which has the surface: first what `older` pages left, oldest page first, then what the page
 * itself has waiting. `recordOf` gives a page's record. It ends with `context` or when the server says that the surface is
 * open elsewhere; what waits then ends as unknown and stays on the device.
 */
export function openDelivery<C extends Calls>(
  { page, older, recordOf, calls }: {
    readonly page: string;
    readonly older: readonly string[];
    readonly recordOf: (page: string) => Pick<SlotHandle<WaitingActs>, "read" | "set">;
    readonly calls: C;
  },
  context: Context,
): Delivery<C> {
  const own = recordOf(page);
  const ends = new Map<string, PromiseWithResolvers<Settled>>();
  const readers = new Set<() => void>();
  let record = takenOver(own.read(), older.map((one) => [one, recordOf(one).read()]));
  let kept = own.set(record);
  let state: Waits["state"] = "preparing";
  let shown: readonly Waits[] | undefined;
  let running = false;
  let over = false;

  const changed = () => {
    shown = undefined;
    for (const reader of readers) reader();
  };
  const keep = (next: WaitingActs) => {
    record = next;
    kept = own.set(next);
    changed();
  };
  const callOf = (kind: string) => (Object.hasOwn(calls, kind) ? (calls[kind] as unknown as Call<StoredSlotValue, unknown>) : undefined);
  const waitsHere = ({ kind }: WaitingAct) => callOf(kind) !== undefined;
  const nextHere = () => {
    const act = record.acts.find(waitsHere);
    const call = act && callOf(act.kind);
    return call && { act, call };
  };
  const endOf = (id: string) => {
    const known = ends.get(id) ?? Promise.withResolvers<Settled>();
    ends.set(id, known);
    return known;
  };
  const settle = (id: string, how: Settled) => {
    keep({ ...record, acts: record.acts.filter((one) => one.id !== id) });
    endOf(id).resolve(how);
    ends.delete(id);
  };
  const stop = () => {
    over = true;
    for (const { resolve } of ends.values()) resolve(UNKNOWN);
    ends.clear();
    changed();
  };

  /** Sends one act until it is decided; undefined when the delivery is over. */
  const decided = async (waiting: WaitingAct, call: Call<StoredSlotValue, unknown>): Promise<Settled | undefined> => {
    let { act } = waiting;
    state = waiting.sent ? "again" : "preparing";
    changed();
    if (!waiting.sent) {
      try {
        act = (await call.ready?.(act, context)) ?? act;
      } catch (error) {
        return { how: "refused", error };
      }
      if (context.abortSignal?.aborted) return undefined;
      state = "sending";
      // Kept as it goes, before it goes: whoever finds it later sends exactly this.
      keep({ ...record, acts: record.acts.map((one) => (one.id === waiting.id ? { ...one, act, sent: true } : one)) });
    }
    for (;;) {
      try {
        const answer = await call.send(act, context);
        if (says(answer, "elsewhere")) return undefined;
        if (!isLater(answer)) return isNo(answer) ? { how: "refused", answer } : { how: "answered", answer };
      } catch (error) {
        if (context.abortSignal?.aborted || (error instanceof PluginError && error.code === "elsewhere")) return undefined;
        if (!isChordError(error, "unavailable")) return { how: "refused", error };
      }
      state = "again";
      changed();
      await sleep(AGAIN_AFTER_MS, context);
    }
  };
  const run = async () => {
    if (running || over) return;
    running = true;
    try {
      for (let next = nextHere(); next; next = nextHere()) {
        const how = await decided(next.act, next.call).catch(() => undefined);
        if (how === undefined || context.abortSignal?.aborted) {
          stop();
          return;
        }
        if (how.how === "refused") next.call.dropped?.(next.act.act);
        settle(next.act.id, how);
      }
    } finally {
      running = false;
    }
  };

  const settled = (id: string): Promise<Settled> =>
    !over && record.acts.some((one) => one.id === id && waitsHere(one)) ? endOf(id).promise : Promise.resolve(UNKNOWN);
  void run();
  return {
    deliver: (kind, id, act) => {
      if (over) return Promise.resolve(UNKNOWN);
      if (!record.acts.some((one) => one.id === id)) {
        const n = record.last + 1;
        keep({ ...record, last: n, acts: [...record.acts, { n, id, kind, act }] });
      }
      const end = settled(id);
      void run();
      return end as never;
    },
    settled,
    allSettled: async () =>
      new Map(await Promise.all(record.acts.map(async ({ id }) => [id, await settled(id)] as const))),
    waiting: () =>
      (shown ??= over ? [] : record.acts.filter(waitsHere).map(({ id, kind, sent }, at) => ({ id, kind, kept, state: at === 0 ? state : sent ? "again" : "preparing" }))),
    allDecided: () => !over && !record.acts.some(waitsHere),
    subscribe: (reader) => {
      readers.add(reader);
      return () => { readers.delete(reader); };
    },
  };
}

/**
 * The page's own record with everything the older pages left and nobody took: in one write with the note of what was taken, so
 * that a page that dies right after it neither loses an act nor brings one back that is decided.
 */
function takenOver(own: WaitingActs, older: readonly (readonly [string, WaitingActs])[]): WaitingActs {
  const taken = { ...own.taken };
  for (const [, record] of older)
    for (const [page, n] of Object.entries(record.taken)) taken[page] = Math.max(taken[page] ?? 0, n);
  const left = older.flatMap(([page, { acts }]) => acts.filter(({ n }) => n > (taken[page] ?? 0)));
  for (const [page, { last }] of older) taken[page] = Math.max(taken[page] ?? 0, last);
  // A note is for a page the server still names and that ever held an act.
  const named = Object.fromEntries(older.flatMap(([page]) => (taken[page] ? [[page, taken[page]]] : [])));
  const ids = new Set(own.acts.map(({ id }) => id));
  const acts = left.filter(({ id }) => !ids.has(id) && ids.add(id));
  return {
    last: own.last + acts.length,
    acts: [...acts.map((act, at) => ({ ...act, n: own.last + at + 1 })), ...own.acts],
    taken: named,
  };
}
