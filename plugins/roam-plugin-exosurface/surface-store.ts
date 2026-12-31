// The store of every surface: its rows and its texts, all written by one object, so one save covers them. A save asks the
// document module first; a refusal throws, and Pi Roam's transaction then keeps nothing of it. Server code only: it checks
// no caller beyond what it is given.
//
// Every row is a key and the document module's plain JSON, so that later fields need no new table. Each changes only where
// a save touches it: a typed batch writes the head and one block, however large the surface and its past are.
import { isDeepStrictEqual } from "node:util";
import {
  and,
  arr,
  bool,
  type Context,
  type Ctx,
  eq,
  gt,
  lte,
  lt,
  int,
  invalid,
  type JobDefinition,
  type JobHandle,
  type JobImplementation,
  keyed,
  map,
  method,
  type NamedQuery,
  type PersonId,
  PluginError,
  nullable,
  obj,
  queries,
  type QueriesMember,
  query,
  type Static,
  type StoreSelf,
  str,
  SessionId,
} from "@earendil-works/pi-roam/v1";
import {
  apply,
  authorId,
  type Block,
  changes,
  type Edit,
  endOfRound,
  finish,
  type Finished,
  goneBefore,
  type Operation,
  type OperationRow,
  type Outcome,
  type Overruled,
  overruledAfter,
  overruledIn,
  readBlock,
  readHead,
  readSurface,
  recent,
  type RemovedRow,
  type Shown,
  type Suggestion,
  suggestionsAfter,
  type Surface,
  typed,
} from "../roam-page-code/built/live-document.js";
import { type ChangedState, causesIn, changedSince, earlierWords, type EarlierWords, isMidTyping, type LatestRound, latestRound, readsOn, type RemovedBlock, removedBlocks, type Rewording, type RoundBlock, roundBlocks, type TextRows, type WentBack, wentBack } from "../roam-page-code/built/live-before.js";
import { type MidTyping, type SinceRead, sumOf } from "../roam-page-code/built/live-write.js";
import { Suggested } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { type Access, isYes } from "./access.ts";
import { ACTS, type Changer } from "./dispatch.ts";
import { messages } from "./messages.ts";
import { OPEN_PAGES } from "./open-page.ts";
import { CURSORS } from "./exo-cursor.ts";
import { PAUSES } from "./pause.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerCtx, ServerHost, ServerTx } from "./server-host.ts";
import { isTextOf, LogSchema, nameOf, type Ran, runStep, StepMissed, type TextPlace, type TextsInHand, type TextStep, type TextStore, type TextWords, type TextWrite, wordsAfter, WordsSchema } from "./surface-text.ts";
import { type MadeComment, type threadsOf, THREADS } from "./threads-store.ts";
import { UNDELIVERED } from "./turns.ts";
import { type Listing, type UnreadableLine, type Step, type VersionLine, versionsOf, type Whole } from "./versions-store.ts";

/**
 * Writes that are saved with an accepted operation or finish or not at all, through `rows`: the caller's own helpers, on
 * tables this store's object holds for it. The caller checks them; this store never reads them. `made` is what the call will
 * answer: its revision, and the version a finish names, one recorded before too, or null for an operation that `finishes` nothing.
 */
export type Alongside<Rows> = (tx: ServerTx, rows: Rows, made: { readonly version: string | null; readonly revision: number }) => void | Promise<void>;
/** `Alongside` for a finish, with what that save sees of the surface. */
export type AlongsideFinish<Rows> = (...args: [...Parameters<Alongside<Rows>>, now: SaveNow]) => ReturnType<Alongside<Rows>>;
/** A page of a person's on a surface. The person is the signed-in one: a page's id alone names no page. */
export interface PageOf {
  readonly session: SessionId;
  readonly person: PersonId;
  readonly page: string;
}
/** Whether that page still has the surface. Asked inside the save that depends on it, and again when the save starts over. */
export type StillOpen<Rows> = (tx: ServerTx, rows: Rows, page: PageOf) => Promise<boolean>;
/** What a caller's save sees of the surface, in that very save. */
export interface SaveNow {
  /** The whole surface, read when asked for. */
  surface(): Promise<Surface>;
  /**
   * The words of one text, "" for one never stored. Those of a removed block are still there: whether a block is, the
   * surface says. In a `save` a text that is not in hand ends this run, and the save starts over with it.
   */
  words(ref: string, slot: string): string;
  /** The block `ref` itself, or the line its words went to at the end of a chain of joins; null when that one is gone too. */
  standsAt(ref: string): Promise<string | null>;
  /** Exo's last change of the surface in its `round`, or in the last round `before` one that made any; its blocks in reading order, new ones last. */
  exoChanged(of: { readonly round: number } | { readonly before: number }): Promise<{ readonly round: number; readonly refs: readonly string[] } | undefined>;
  /** What people changed after the moment `since`, typing too, the oldest first. */
  othersChanged(since: number): Promise<readonly OthersChange[]>;
}
/** What a person changed: a block, for one that is gone or went elsewhere where it stood (live-sections.ts), and when. */
interface OthersChange {
  readonly ref: string;
  readonly was?: { readonly parent: string | null; readonly before: string | null };
  readonly by: string;
  readonly at: number;
}
/**
 * A caller's own writes with no operation, through `rows`, on its own tables only: `tx` would take others, and must not be
 * given them. It may run more than once, and only the last run's rows are saved, so it does nothing else that lasts.
 */
export type CallersSave<Rows, T> = (tx: ServerTx, rows: Rows, now: SaveNow) => T | Promise<T>;
/**
 * What a caller's row helpers are made from: the store's `self`, with `job` written out for the reason server-host.ts gives.
 * `tx` is for the caller's own work outside a save; within one, the save's is the only one.
 */
export type RowsSelf = Pick<StoreSelf, "table" | "queries" | "tx" | "registry"> & {
  job<A, R, S>(
    definition: JobDefinition<A, R, S>,
    implementation: Pick<JobImplementation<A, R, S>, "finish"> & { readonly run: (args: A, ctx: Context & Pick<Ctx, "get">) => Promise<R> },
  ): JobHandle<A, R, S>;
};
/** The queries of callers' tables that the plugin's other objects read live, by a name of the caller's, as `queries` declares them. */
export type Live = Readonly<Record<string, QueriesMember>>;
/** What `self.queries` makes for each: the callers' rows hold them as `live`. */
type LiveOf<L extends Live> = {
  readonly [K in keyof L]: L[K] extends QueriesMember<infer Item, infer Args> ? { readonly [N in keyof Args]: NamedQuery<Static<Item>, Static<Args[N]>> } : never;
};
/** The callers' part of a session's removal: every row they keep of `session`, in the save that takes the surface away. Safe to repeat. */
export interface Forgetting {
  /** Where the acts of people are kept that Exo's operations name as their cause. */
  readonly dispatches?: { changedFor(tx: ServerTx, session: SessionId, commented: ReadonlySet<string>, causes?: readonly string[]): Promise<Changer[]> };
  /** The comments: what Exo wrote for an act is part of what it did for it, and is taken back with it. */
  readonly threads?: Pick<ReturnType<typeof threadsOf>, "madeIn" | "takeBack" | "putAgain">;
  forget(tx: ServerTx, session: SessionId): void | Promise<void>;
}
/** What a caller's rows must hold: their removal, and the queries `L` names. */
export type Holding<L extends Live> = Forgetting & (keyof L extends never ? unknown : { readonly live: LiveOf<L> });

const Logs = surfacesPlugin.document("words-log", {
  schema: LogSchema,
  version: 1,
  keyed: true,
  persist: true,
  initial: () => ({ lineage: "", first: 0, rows: [] }),
  checkpointWhen: (value, _ops, { deltasSinceBase }) => deltasSinceBase >= Math.max(16, value.rows.length),
});
const Snapshots = surfacesPlugin.document("words-snapshot", {
  schema: WordsSchema,
  version: 1,
  keyed: true,
  persist: true,
  initial: () => ({
    lineage: "",
    counter: 0,
    clients: 0,
    text: "",
    ids: { bunchIds: [], signedCounts: [], startCounterDeltas: [], startCounterValues: [] },
    members: [],
  }),
  checkpointWhen: () => true,
});
const Heads = surfacesPlugin.table("heads", { version: 1, columns: { session: SessionId, body: str() }, key: ["session"] });
const Orders = surfacesPlugin.table("orders", { version: 1, columns: { session: SessionId, body: str() }, key: ["session"] });
const Blocks = surfacesPlugin.table("blocks", { version: 1, columns: { session: SessionId, ref: str(), body: str(), typed: int(), other: int(), changed: int() }, key: ["session", "ref"], indexes: { by_changed: ["session", "changed"] } });
const Removed = surfacesPlugin.table("removed", { version: 1, columns: { session: SessionId, ref: str(), revision: int(), body: str() }, key: ["session", "ref"], indexes: { by_revision: ["session", "revision"] } });
const Operations = surfacesPlugin.table("operations", {
  version: 1,
  columns: { session: SessionId, kind: str(), author: str(), id: str(), revision: int(), body: str() },
  key: ["session", "kind", "author", "id"],
  indexes: { by_revision: ["session", "revision"] },
});
/**
 * Every text that was ever stored for a surface, and its plain words, written in the save that changes the text, which stays
 * the authority: so words are read without starting a text. One that is not here has none. The rest is of its last change.
 */
const StoredTexts = surfacesPlugin.table("texts", {
  version: 1,
  columns: { session: SessionId, ref: str(), slot: str(), words: str(), revision: int(), time: int(), typed: bool() },
  key: ["session", "ref", "slot"],
});
/** The revision each round of Exo's last changed the surface in: its operations are found only by reading all that came after it. */
const Rounds = surfacesPlugin.table("rounds", { version: 1, columns: { session: SessionId, round: int(), changed: int() }, key: ["session", "round"] });
/** The words a text had before a run of typing or an operation changed them: live-before.ts says when there is a row. */
const Earlier = surfacesPlugin.table("earlier-words", {
  version: 1,
  columns: { session: SessionId, ref: str(), slot: str(), revision: int(), after: int(), words: str() },
  key: ["session", "ref", "slot", "revision"],
});

const params = {};
const members = {
  logs: keyed(LogSchema),
  heads: queries(obj({ body: str() }), { of: obj({ session: SessionId }) }),
  /** The blocks changed last, newest first. */
  newest: queries(obj({ ref: str(), typed: int(), other: int() }), { of: obj({ session: SessionId }) }),
  /** The blocks that are gone, never their words: `into` is the line that a joined one's words went to. An undo or a putting back ends it. */
  gone: queries(obj({ ref: str(), into: nullable(str()) }), { of: obj({ session: SessionId }) }),
  /** Exo's values beside a person's, by surface: in memory alone. */
  suggested: map(arr(Suggested)),
  /** Takes away everything stored for a session's surface, its callers' rows too: the rows in one save, then the texts. Safe to repeat. */
  forget: method(obj({ session: SessionId })),
};
/** The object that owns them, with what callers let others read `live`. Pi Roam knows it by its form, so who serves it and who reads it name the same `live`. */
export const storeObject = <const L extends Live>(live: L) => surfacesPlugin.local("surface-store", { version: 1, params, members: { ...members, ...live } });
/** Its own members, the same whatever callers add: all this file and surfaces.ts know of it. */
export type OwnStore = ReturnType<typeof surfacesPlugin.local<"surface-store", typeof params, 1, typeof members>>;
/**
 * The live queries of the plugin's own callers, a line each: `self.liveQuery(self.get(StoreObject, {}).<name>.<query>, ...)`
 * reads one. The rows given to `serveSurfaces` must then hold it, or that call does not compile.
 */
export const LIVE = { ...ACTS, ...CURSORS, ...OPEN_PAGES, ...PAUSES, ...UNDELIVERED, ...THREADS };
/** The plugin's own. Hold it before calling a `SurfaceStore`. */
export const StoreObject = storeObject(LIVE);

/** All that Exo did for one act, as document-contract.ts has it. */
export interface Response extends Omit<Changer, "ref" | "savedAt"> {
  readonly on: string | null;
  readonly gone: boolean;
  readonly at: number;
  readonly rounds: number[];
  readonly blocks: RoundBlock[];
  readonly comments: ToldComment[];
}
/** A comment of a response's: `on` is the line it shows on now, null when that is gone; `own`: it stands in the thread of the act itself. */
export type ToldComment = Pick<MadeComment, "id" | "text" | "answered"> & { readonly on: string | null; readonly own: boolean };
/** An operation bears the time it was asked at, which may be this much before it was saved. */
const LATE_MS = 60_000;
type Made = Awaited<ReturnType<ReturnType<typeof threadsOf>["madeIn"]>>;

const wordsIn = (session: SessionId, read: (place: TextPlace) => string) => (ref: string, slot: string) => read({ session, ref, slot });
/** The document said no, or had taken this before: nothing is written, `outcome` is the answer. */
export class Answered<T> extends Error {
  readonly outcome: T;
  constructor(outcome: T) {
    super("answered without a write");
    this.outcome = outcome;
  }
}
export class Unreadable extends Error {}
/** The caller lacks the right a save needs when it is made. */
export class NoAccess extends Error {}
/** The page lost the surface to another. Typing gets this very error: on `invalid` or `forbidden` Pi Roam's text gives the words up. */
export class Elsewhere extends PluginError {
  constructor() {
    super("elsewhere", "This surface is open in another tab.", { message: messages.message("elsewhere") });
  }
}

const refusedTyping = (key: "gone" | "mayNotWrite" | "unreadable", say: string) =>
  invalid("args", `exosurface.surfaces: ${say}`, { message: messages.message(key) });

type Changed = Extract<ReturnType<typeof changes>, { ok: true }>;
type Done = Pick<Operation, "id" | "author" | "time">;
type Split = Extract<Edit, { do: "split" }>;
type Cut = Parameters<typeof apply>[2]["cut"];
/** A block, and the revision from which its changes are asked for. */
export interface Since {
  readonly ref: string;
  readonly since: number;
}
/** A value of Exo's that a person's took the place of unseen, after Exo was told that it was in. */
export type NotTaken = Overruled & { readonly words: string };
/** What a person took back of Exo's in one act, of revision `at`: each block as Exo had made it, and as that act left it. */
export interface TakenBack {
  readonly by: Extract<Author, { kind: "person" }>;
  readonly at: number;
  /** The act Exo had made it for; null: none, or several. */
  readonly cause: OperationRow["cause"];
  readonly blocks: readonly ChangedState[];
}
/** Where a person typed last, `ago` milliseconds, or still does. No `by` where the block's own row does not say who it was. */
export interface LastTyped { readonly ref: string; readonly by?: string; readonly ago: number; readonly isNow: boolean }
export interface SurfaceStore<Rows> extends TextStore {
  /** Every block with its words, in reading order, which texts someone is typing in just now, and where someone typed last, if that block is still there, from one save. It starts no text. Throws `Unreadable`. */
  shown(session: SessionId, ctx: ServerCtx): Promise<{ readonly revision: number; readonly blocks: Shown[]; readonly typing: MidTyping[]; readonly typed?: LastTyped }>;
  /** The surface now and what became of it after revision `since`, from one save. It starts no text. Throws `Unreadable`. */
  sinceRead(session: SessionId, since: number, ctx: ServerCtx): Promise<SinceRead>;
  /** What changed after revision `since`, from one save, read by what changed alone. It starts no text. Throws `Unreadable`. */
  changes(session: SessionId, since: number, ctx: ServerCtx): Promise<Changed>;
  /** Each block asked for as it was at its own revision `since` and as it is now, in that order, and what was taken back of Exo's after revision `backAfter`, and which values of its own a person's took the place of unseen since then (`overruled`, each with its line's words), from one save. A block that was is asked for from there on. It starts no text. Throws `Unreadable`. */
  changed(session: SessionId, asked: readonly Since[], backAfter: number | undefined, ctx: ServerCtx): Promise<{ readonly revision: number; readonly blocks: ChangedState[]; readonly back: TakenBack[]; readonly overruled: NotTaken[] }>;
  /** The blocks someone removed that are not back, newest first, from one save. It starts no text. Throws `Unreadable`. */
  removed(session: SessionId, ctx: ServerCtx): Promise<{ readonly revision: number; readonly blocks: RemovedBlock[] }>;
  /** What Exo's latest round, with every round that shares a cause with it, did that is still its doing, from one save; no `rounds` when it did nothing yet. It starts no text. Throws `Unreadable`. */
  round(session: SessionId, ctx: ServerCtx): Promise<{ readonly revision: number; readonly rounds: number[]; readonly blocks: RoundBlock[]; readonly comments: ToldComment[]; readonly responses?: Response[] }>;
  /** What Exo did for each act about the line `ref` that is still its doing, the oldest act first, from one save: it reads back to the oldest of those acts. It starts no text. Throws `Unreadable`. */
  responses(session: SessionId, ref: string, ctx: ServerCtx): Promise<{ readonly revision: number; readonly responses: Response[] }>;
  /** A surface as saved. Throws `Unreadable`. */
  read(session: SessionId, ctx: ServerCtx): Promise<Surface>;
  /** The surface's revision alone, however many blocks it has. Throws `Unreadable`. */
  revision(session: SessionId, ctx: ServerCtx): Promise<number>;
  /** Saves what `write` does, the texts it reads in hand, for someone who `may`. Throws `StepMissed`, `Unreadable` and what `write` throws. */
  save<T>(session: SessionId, may: () => Access, texts: TextsInHand, write: CallersSave<Rows, T>, ctx: ServerCtx): Promise<T>;
  /**
   * What `take` would answer now if every text it asks for were empty, before any is touched, with those it asks for and the
   * whole texts it sets. The save rules on it again: a refusal is sure only where it asks for none.
   */
  foresee(session: SessionId, operation: Operation, ctx: ServerCtx): Promise<{ readonly outcome: Outcome; readonly asks: readonly TextPlace[]; readonly sets: readonly TextWrite[] }>;
  /**
   * Takes `operation` with its texts and `alongside`, in one save. `sets` are those foreseen, among the texts in hand, or
   * null to save nothing: when the save rules that it sets others, it throws `StepMissed` with those. Throws `Answered`, `Unreadable` and `Elsewhere` too.
   * One that `finishes` is a finished change by itself: that save records the version of the surface with it too.
   */
  take(session: SessionId, operation: Operation, texts: TextsInHand, by: { readonly sets: readonly TextWrite[] | null; readonly mayEdit: () => Access; readonly page: PageOf | null; readonly finishes?: boolean | undefined; readonly alongside?: Alongside<Rows> | undefined }, ctx: ServerCtx): Promise<Outcome>;
  /** Rules an operation by `work`. Then what its outcome leaves of Exo's suggestions stands on the surface, and which of its values Exo has to be told of is noted. Of those under way at once the later revision counts, whichever ends first. */
  ruling(session: SessionId, work: () => Promise<Outcome>): Promise<Outcome>;
  /** Lets one go, if its value still stands there, for someone who may edit, on a page that has the surface. Throws `NoAccess` and `Elsewhere`. */
  letGo(session: SessionId, one: Omit<Suggestion, "at">, by: { readonly mayEdit: () => Access; readonly page: PageOf | null }, ctx: ServerCtx): Promise<void>;
  /** Records a finished change with `alongside`, in one save, its version made of the words as that save finds them. It starts no text and waits for none. Throws `Answered`, `Unreadable` and `Elsewhere`. */
  finish(session: SessionId, done: Done, by: { readonly mayEdit: () => Access; readonly page: PageOf | null; readonly alongside?: AlongsideFinish<Rows> | undefined }, ctx: ServerCtx): Promise<Finished>;
  /**
   * Records that the act `done` changed nothing on the surface as it was at `revision`: as a finished change is, but with no
   * version. False, and nothing saved, when that is not the newest any more, or when its author did an act of that id. Throws `Elsewhere`.
   */
  changedNothing(session: SessionId, done: Done & { readonly revision: number }, by: { readonly mayEdit: () => Access; readonly page: PageOf | null }, ctx: ServerCtx): Promise<boolean>;
  /**
   * Ends Exo's `round`: one version of the surface when the round changed it since its last one, else none, `version` null. Throws as `finish` does.
   */
  endRound(session: SessionId, ended: Omit<Done, "id"> & { readonly round: number }, mayEdit: () => Access, ctx: ServerCtx): Promise<Finished>;
  /** A version exactly as it was recorded, or null. Throws `Unreadable`. */
  version(session: SessionId, id: string, ctx: ServerCtx): Promise<unknown>;
  /**
   * The versions, newest first, `most` at a time, as `Listing` says. `wholes`: each of them, and then the one before the
   * last when there is one. `acts`: those of people that Exo made one for, by their cause. Throws `Unreadable`.
   */
  versions(session: SessionId, asked: Listing, ctx: ServerCtx): Promise<{ readonly versions: (VersionLine | UnreadableLine)[]; readonly wholes: readonly Whole[]; readonly acts: ReadonlyMap<string, Changer>; readonly more: boolean }>;
  /** Every version, the oldest first, by what changed from one to the next: read a little at a time, so that others are served in between. */
  steps(session: SessionId, ctx: ServerCtx): Promise<{ readonly steps: readonly Step[]; readonly unreadable: boolean }>;
  /** Every operation after revision `after` up to `to`. */
  operationsIn(session: SessionId, after: number, to: number, ctx: ServerCtx): Promise<readonly OperationRow[]>;
  /** The block `ref` as it was when it went; null for one that is there, or never was. */
  gone(session: SessionId, ref: string, ctx: ServerCtx): Promise<RemovedRow | null>;
  /** The operation of that author and id, once it was taken; null before. */
  operation(session: SessionId, author: Author, id: string, ctx: ServerCtx): Promise<OperationRow | null>;
}

function parsed(body: string): unknown {
  try {
    return JSON.parse(body);
  } catch {
    throw new Unreadable("This surface's saved work cannot be read: a row of it is damaged.");
  }
}
/** The line a joined block's words went to, from its saved row; null for a removed one, and for a row that does not say. */
const intoOf = (body: string): string | null => (parsed(body) as RemovedRow).into ?? null;
/** What a reader of the document module answered, or a throw that says why. Never an empty surface in its place. */
function whole<T extends { readonly ok: boolean }>(read: T | { readonly ok: false; readonly reason: string }): Extract<T, { readonly ok: true }> {
  if (!read.ok) throw new Unreadable((read as { readonly reason: string }).reason);
  return read as Extract<T, { readonly ok: true }>;
}
/** The revision in a saved head row. */
const headOf = (head: unknown): number => whole(readHead(head)).revision;
/** How many of the blocks changed last `recent` asks for. */
export const NEWEST = 33;
/** What a page that follows is told, from a head row and the `NEWEST` blocks changed last. */
export function followed(body: string | undefined, newest: Parameters<typeof recent>[0]) {
  try {
    const { revision, other } = whole(readHead(body === undefined ? undefined : parsed(body)));
    const last = recent(newest);
    // Every revision is an operation or in the block typed in. Were the head ever told before that block, the page must ask.
    const isWhole = Math.max(other, ...last.recent.map(({ typed }) => typed)) >= revision;
    return { revision, other, ...last, since: isWhole ? last.since : revision, problem: null };
  } catch (error) {
    if (!(error instanceof Unreadable)) throw error;
    return { revision: 0, other: 0, recent: [], since: 0, problem: error.message };
  }
}

export function serveStore<Rows extends Forgetting>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, stillOpen: StillOpen<Rows>, Store: OwnStore, liveOf: (rows: Rows) => object): SurfaceStore<Rows> {
  let current: Omit<SurfaceStore<Rows>, "logOf"> | undefined;
  const running = () => {
    if (current === undefined) throw new Error("exosurface.surfaces: the surface store is not running");
    return current;
  };
  host.serve(Store, (_params, self) => {
    const logs = self.document(Logs);
    const snapshots = self.document(Snapshots);
    const heads = self.table(Heads);
    const orders = self.table(Orders);
    const blocks = self.table(Blocks);
    const removed = self.table(Removed);
    const operations = self.table(Operations);
    const versions = versionsOf(self);
    const texts = self.table(StoredTexts);
    const earlier = self.table(Earlier);
    const rounds = self.table(Rounds);
    const callersRows = rowsOf(self);
    const suggested = self.writable<Readonly<Record<string, Static<typeof Suggested>[]>>>({});
    const suggest = (session: SessionId, now: readonly Suggestion[]) => {
      const { [session]: before, ...others } = suggested.value;
      if (now !== before && (before !== undefined || now.length > 0)) suggested.set(now.length === 0 ? others : { ...others, [session]: [...now] });
    };
    const standing = (session: SessionId): readonly Suggestion[] => suggested.value[session] ?? [];
    /** By surface. Which of them Exo was told is what `backAfter` says: each has the revision it lost in. In memory too, as after a restart nothing stands beside. */
    const overruled = new Map<SessionId, readonly Suggestion[]>();
    /** By surface, while operations are under way there: how many, and what was saved meanwhile, which one of an older revision may still come after. */
    const underWay = new Map<SessionId, { count: number; readonly saved: Outcome[] }>();

    /** Runs one step on its text's drafts. */
    const runIn =
      (tx: ServerTx) =>
      async ({ place, run }: TextStep): Promise<Ran> => {
        const name = nameOf(place);
        return runStep(run, await tx.draft(logs, name), await tx.draft(snapshots, name));
      };
    /** How the whole texts of `outcome` are written, as this transaction finds them. One never stored reads as empty. */
    const setsIn = async (tx: ServerTx, session: SessionId, outcome: Outcome): Promise<TextWrite[]> => {
      const sets: TextWrite[] = [];
      if (!outcome.ok) return sets;
      for (const { ref, slot, text } of outcome.save?.words ?? []) {
        const place = { session, ref, slot };
        if ((await tx.get(texts, place)) !== undefined) sets.push({ place, set: text });
        // An empty one that someone opened is stored by Pi Roam and has no row of ours yet: it cannot start again.
        else if (text !== "") sets.push((await tx.draft(logs, nameOf(place))).lineage === "" ? { place, start: text } : { place, set: text });
      }
      return sets;
    };
    const headIn = async (tx: ServerTx, session: SessionId) => {
      const row = await tx.get(heads, { session });
      return row === undefined ? undefined : parsed(row.body);
    };
    const surfaceIn = async (tx: ServerTx, session: SessionId): Promise<Surface> => {
      const order = await tx.get(orders, { session });
      const rows: unknown[] = [];
      for await (const row of tx.rows(blocks, query(Blocks).where((block) => eq(block.session, session)))) rows.push(parsed(row.body));
      return whole(readSurface({ head: await headIn(tx, session), order: order === undefined ? [] : parsed(order.body), blocks: rows })).surface;
    };
    const putBlock = (tx: ServerTx, session: SessionId, block: Block) => {
      const { ref, typed, other } = block;
      tx.put(blocks, { session, ref, typed, other, changed: Math.max(typed, other), body: JSON.stringify(block) });
    };
    /** Keeps the words a text now has, and those it had where they are to be kept: in the save of the step that wrote them, always. */
    const putWords = async (tx: ServerTx, { place, words }: TextWords, by: Pick<Rewording, "revision" | "typed">) => {
      const change = { ...by, time: Date.now() };
      const kept = earlierWords(await tx.get(texts, place), change);
      if (kept !== null) tx.put(earlier, { ...place, ...kept });
      tx.put(texts, { ...place, words, ...change });
    };
    /** The words of every text of the surface as this save finds them, those of a removed block too. `typed` gets those that were typed last, not set by an operation. */
    const savedWords = async (tx: ServerTx, session: SessionId, typed: (Rewording & Pick<TextPlace, "ref" | "slot"> & { readonly words: string })[] = []) => {
      const words = new Map<string, string>();
      for await (const row of tx.rows(texts, query(StoredTexts).where((text) => eq(text.session, session)))) {
        words.set(nameOf(row), row.words);
        if (row.typed) typed.push(row);
      }
      return wordsIn(session, (place) => words.get(nameOf(place)) ?? "");
    };
    const shownIn = async (tx: ServerTx, session: SessionId) => {
      const { revision, order, blocks: all } = await surfaceIn(tx, session);
      const typed: NonNullable<Parameters<typeof savedWords>[2]> = [];
      const words = await savedWords(tx, session, typed);
      const now = Date.now();
      const typing = typed.filter((row) => isMidTyping(row, now)).map((row): MidTyping => ({ ref: row.ref, slot: row.slot, sum: sumOf(row.words) }));
      const shown = (block: Block): Shown => ({ ...block, words: Object.fromEntries(block.slots.map((slot) => [slot, words(block.ref, slot)])) });
      return { revision, blocks: order.flatMap((ref) => all.get(ref) ?? []).map(shown), typing, ...lastTyped(typed, all, now) };
    };
    const lastTyped = (typed: readonly (Rewording & { readonly ref: string })[], all: Surface["blocks"], now: number): { readonly typed?: LastTyped } => {
      const last = typed.reduce<(typeof typed)[number] | undefined>((newest, row) => (newest !== undefined && newest.revision > row.revision ? newest : row), undefined);
      const block = last && all.get(last.ref);
      if (last === undefined || block === undefined) return {};
      // All since the newest change by someone else is by one, and that one's own; what came before those two nobody says.
      const before = block.changedBefore;
      const by = before === null || last.revision > before.at ? block.changedBy : last.revision === before.at ? before.by : undefined;
      return { typed: { ref: last.ref, ...(by?.kind === "person" && { by: by.name }), ago: now - last.time, isNow: isMidTyping(last, now) } };
    };
    const changesIn = async (tx: ServerTx, session: SessionId, since: number): Promise<Changed> => {
      const head = await headIn(tx, session);
      const order = whole(readHead(head)).ordered > since ? await tx.get(orders, { session }) : undefined;
      const rows: { blocks: unknown[]; removed: unknown[] } = { blocks: [], removed: [] };
      const words = new Map<string, string>();
      // By by_changed and by_revision.
      for await (const { body } of tx.rows(blocks, query(Blocks).where((block) => and(eq(block.session, session), gt(block.changed, since))))) {
        const { block } = whole(readBlock(parsed(body)));
        rows.blocks.push(block);
        for (const slot of block.slots) words.set(nameOf({ session, ref: block.ref, slot }), (await tx.get(texts, { session, ref: block.ref, slot }))?.words ?? "");
      }
      for await (const { body } of tx.rows(removed, query(Removed).where((row) => and(eq(row.session, session), gt(row.revision, since))))) rows.removed.push(parsed(body));
      return whole(changes({ head, order: order === undefined ? undefined : parsed(order.body), ...rows }, since, wordsIn(session, (place) => words.get(nameOf(place)) ?? "")));
    };
    /** Every operation after `revision`, up to `to`, the oldest first. By by_revision. */
    const operationsAfter = async (tx: ServerTx, session: SessionId, revision: number, to = Number.MAX_SAFE_INTEGER): Promise<OperationRow[]> => {
      const later: OperationRow[] = [];
      const since = query(Operations).where((row) => and(eq(row.session, session), gt(row.revision, revision), lte(row.revision, to)));
      for await (const row of tx.rows(operations, since)) later.push(parsed(row.body) as OperationRow);
      return later.sort((one, two) => one.revision - two.revision);
    };
    /** What is saved of one block's texts. */
    const textRows = async (tx: ServerTx, session: SessionId, ref: string): Promise<TextRows> => {
      const last = new Map<string, Rewording & { words: string }>();
      const before = new Map<string, EarlierWords[]>();
      for await (const text of tx.rows(texts, query(StoredTexts).where((text) => and(eq(text.session, session), eq(text.ref, ref))))) last.set(text.slot, text);
      for await (const kept of tx.rows(earlier, query(Earlier).where((kept) => and(eq(kept.session, session), eq(kept.ref, ref))).orderBy((kept) => kept.revision)))
        before.set(kept.slot, [...(before.get(kept.slot) ?? []), kept]);
      return (slot) => ({ last: last.get(slot), earlier: before.get(slot) ?? [] });
    };
    /** The newest act before revision `before` that `is` it. By by_revision. */
    const newestAct = async (tx: ServerTx, session: SessionId, before: number, is: (act: OperationRow) => boolean): Promise<OperationRow | undefined> => {
      for await (const { body } of tx.rows(operations, query(Operations).where((row) => and(eq(row.session, session), lt(row.revision, before))).orderBy((row) => row.revision, "desc"))) {
        const act = parsed(body) as OperationRow;
        if (is(act)) return act;
      }
      return undefined;
    };
    /** What of Exo's an act of a person's took back: the blocks, and what Exo had done it for, null when that is not one act. What Exo added is so only while its mark stands, as of its latest round: later it is a line like any other. */
    const exosIn = async (tx: ServerTx, session: SessionId, went: WentBack): Promise<{ readonly cause: OperationRow["cause"]; readonly refs: readonly string[] } | null> => {
      // A recorded version has the revision of the last change, and changed nothing itself.
      const changedAt = (revision: number) => newestAct(tx, session, revision + 1, ({ changed }) => changed.length > 0);
      const undone = went.act.undoes === null ? undefined : await changedAt(went.act.undoes);
      if (undone?.author.kind === "person") {
        // The undo of an undo does again what that had undone; the undo of anything else of a person's is no take back.
        const again = undone.undoes === null ? undefined : await changedAt(undone.undoes);
        const [same] = again === undefined ? [] : wentBack([again]);
        return same === undefined ? null : exosIn(tx, session, same);
      }
      const its: { readonly act: OperationRow; readonly refs: readonly string[] }[] = [];
      const add = (act: OperationRow | undefined, refs: readonly string[]) => { if (act?.author.kind === "exo") its.push({ act, refs }); };
      if (went.how === "undone") for (const over of went.over) add(await changedAt(over), went.refs);
      else if (went.how === "put back") add(await newestAct(tx, session, went.act.revision, ({ changed }) => changed.some(({ ref, place }) => ref === went.ref && place === "removed")), [went.ref]);
      else {
        const latest = await newestAct(tx, session, went.act.revision, ({ author, round }) => author.kind === "exo" && round !== null);
        for (const { ref, at } of went.added) {
          const act = await changedAt(at);
          if (act !== undefined && latest !== undefined && (act.round === latest.round || (act.cause !== null && act.cause === latest.cause))) add(act, [ref]);
        }
      }
      const [first] = its;
      if (first === undefined) return null;
      const { cause } = first.act;
      return { cause: its.every(({ act }) => act.cause === cause) ? cause : null, refs: [...new Set(its.flatMap(({ refs }) => refs))] };
    };
    const changedIn = async (tx: ServerTx, session: SessionId, asked: readonly Since[], backAfter?: number) => {
      const revision = headOf(await headIn(tx, session));
      const later = await operationsAfter(tx, session, Math.min(revision, ...asked.map(({ since }) => since), backAfter ?? revision));
      const stateSince = async ({ ref, since }: Since): Promise<ChangedState> => {
        const row = await tx.get(blocks, { session, ref });
        const block = row === undefined ? undefined : whole(readBlock(parsed(row.body))).block;
        return changedSince(ref, since, block, later.filter((act) => act.revision > since), await textRows(tx, session, ref));
      };
      const back: TakenBack[] = [];
      /** The revision each of those blocks was last taken back in: what was changed after it is a change of its own. */
      const left = new Map<string, number>();
      for (const one of backAfter === undefined ? [] : wentBack(later.filter((act) => act.revision > backAfter))) {
        const { author: by, revision: at, changed } = one.act;
        const its = by.kind === "person" ? await exosIn(tx, session, one) : null;
        if (its === null || by.kind !== "person") continue;
        // What Exo changed again since, it has read as it was left.
        const isExosAgain = (ref: string) => later.some((act) => act.author.kind === "exo" && act.revision > at && act.changed.some((it) => it.ref === ref));
        const states: ChangedState[] = [];
        for (const ref of its.refs) {
          if (isExosAgain(ref)) continue;
          const [made, after] = [await stateSince({ ref, since: at - 1 }), await stateSince({ ref, since: at })];
          left.set(ref, at);
          // As Exo had made it again: nothing is left of it to tell.
          if (!made.moved && isDeepStrictEqual(made.before, made.now)) continue;
          states.push({ ref, before: made.before, now: after.before, moved: changed.some((it) => it.ref === ref && it.place === "moved") });
        }
        back.push({ by, at, cause: its.cause, blocks: states });
      }
      const told: ChangedState[] = [];
      for (const { ref, since } of asked) told.push(await stateSince({ ref, since: Math.max(since, left.get(ref) ?? 0) }));
      const lost: NotTaken[] = [];
      for (const one of overruled.get(session) ?? []) {
        const row = backAfter === undefined || one.at <= backAfter || one.at > revision ? undefined : await tx.get(blocks, { session, ref: one.ref });
        if (row !== undefined) lost.push({ ...overruledIn(whole(readBlock(parsed(row.body))).block, one, standing(session)), words: (await tx.get(texts, { session, ref: one.ref, slot: "" }))?.words ?? "" });
      }
      return { revision, blocks: told, back, overruled: lost };
    };
    const sinceReadIn = async (tx: ServerTx, session: SessionId, since: number): Promise<SinceRead> => {
      const { revision, blocks: now } = await shownIn(tx, session);
      const later = await operationsAfter(tx, session, since);
      const refs = new Set([...now.filter(({ typed, other }) => Math.max(typed, other) > since), ...later.flatMap(({ changed }) => changed)].map(({ ref }) => ref));
      const blocks = new Map(now.map((block) => [block.ref, block]));
      const told: ChangedState[] = [];
      for (const ref of refs) told.push(changedSince(ref, since, blocks.get(ref), later, await textRows(tx, session, ref)));
      return { since, revision, blocks: now, later, changed: told };
    };
    const keyOf = (session: SessionId, author: Author, id: string) => ({ session, kind: author.kind, author: authorId(author), id });
    const operationIn = async (tx: ServerTx, session: SessionId, author: Author, id: string) => {
      const row = await tx.get(operations, keyOf(session, author, id));
      return row === undefined ? null : (parsed(row.body) as OperationRow);
    };
    const removedIn = async (tx: ServerTx, session: SessionId) => {
      const rows: RemovedRow[] = [];
      for await (const { body } of tx.rows(removed, query(Removed).where((row) => eq(row.session, session)))) rows.push(parsed(body) as RemovedRow);
      // Its operation has what went inside a block in reading order. One may have removed several.
      const acts = new Map<string, OperationRow>();
      for (const { ref, root, by, operation } of rows) {
        const key = `${by.kind} ${authorId(by)} ${operation}`;
        const act = root === ref || acts.has(key) ? null : await operationIn(tx, session, by, operation);
        if (act !== null) acts.set(key, act);
      }
      return { revision: headOf(await headIn(tx, session)), blocks: removedBlocks(rows, [...acts.values()]) };
    };
    /** The newest operations, the oldest of them first: as many as `on` asks for, by default back to where Exo's latest round began. By by_revision, a page at a time. */
    const actsBackTo = async (tx: ServerTx, session: SessionId, on = readsOn()): Promise<OperationRow[]> => {
      const acts: OperationRow[] = [];
      for await (const row of tx.rows(operations, query(Operations).where((one) => eq(one.session, session)).orderBy((one) => one.revision, "desc"))) {
        const act = parsed(row.body) as OperationRow;
        acts.push(act);
        if (!on(act)) break;
      }
      return acts.reverse();
    };
    const removedRow = async (tx: ServerTx, session: SessionId, ref: string) => {
      const row = await tx.get(removed, { session, ref });
      return row === undefined ? undefined : (parsed(row.body) as RemovedRow);
    };
    const doneIn = async (tx: ServerTx, session: SessionId, surface: Surface, latest: LatestRound) => {
      const gone = new Map<string, RemovedRow>();
      const rows = new Map<string, TextRows>();
      for (const ref of new Set(latest.acts.flatMap(({ round, cause, changed }) => (round !== null && latest.rounds.includes(round) && (latest.cause === undefined || cause === latest.cause) ? changed.map((one) => one.ref) : [])))) {
        rows.set(ref, await textRows(tx, session, ref));
        const row = await removedRow(tx, session, ref);
        if (row !== undefined) gone.set(ref, row);
      }
      const none: TextRows = () => ({ last: undefined, earlier: [] });
      return { rounds: latest.rounds, blocks: roundBlocks(surface, latest, (ref) => gone.get(ref), (ref) => rows.get(ref) ?? none) };
    };
    /** The comments among `made` that were for `act`, as they are told. */
    const commentsFor = async (tx: ServerTx, session: SessionId, made: Made, act: Pick<Changer, "cause" | "thread">): Promise<ToldComment[]> =>
      Promise.all(made.filter(({ cause }) => cause === act.cause).map(async ({ id, thread, block, text, answered }) => ({ id, text, answered, on: await standsAt(tx, session, block), own: thread === act.thread })));
    const madeIn = async (tx: ServerTx, session: SessionId): Promise<Made> => (await callersRows.threads?.madeIn(tx, session)) ?? [];
    /** What Exo did for each of `acts`, but for those of which nothing is left. Nothing was done for one before it was saved. */
    const answersIn = async (tx: ServerTx, session: SessionId, surface: Surface, acts: readonly Changer[], made: Made): Promise<Response[]> => {
      const told: Response[] = [];
      if (acts.length === 0) return told;
      const since = new Date(Math.min(...acts.map(({ savedAt }) => savedAt)) - LATE_MS).toISOString();
      const past = await actsBackTo(tx, session, ({ time }) => time >= since);
      for (const { ref, savedAt, ...act } of acts) {
        const its = latestRound(past, act.cause);
        const did = its === null ? { rounds: [], blocks: [] } : await doneIn(tx, session, surface, its);
        const comments = await commentsFor(tx, session, made, act);
        // An answer in the act's own thread says itself what Exo did.
        if (did.blocks.length === 0 && comments.every(({ own }) => own)) continue;
        const on = ref === null ? null : await standsAt(tx, session, ref);
        // A reply in a thread whose line was gone already names none.
        told.push({ ...act, on, gone: on === null && (ref !== null || act.kind === "comment"), at: savedAt, ...did, comments });
      }
      return told;
    };
    const roundIn = async (tx: ServerTx, session: SessionId) => {
      const surface = await surfaceIn(tx, session);
      const latest = latestRound(await actsBackTo(tx, session));
      if (latest === null) return { revision: surface.revision, rounds: [], blocks: [], comments: [] };
      const changed = causesIn(latest);
      const made = await madeIn(tx, session);
      const causes = new Set([...changed, ...made.flatMap(({ cause, round }) => (latest.rounds.includes(round) ? [cause] : []))]);
      const acts: Changer[] = [];
      const comments: ToldComment[] = [];
      for (const act of (await callersRows.dispatches?.changedFor(tx, session, causes, [...causes])) ?? []) {
        const its = await commentsFor(tx, session, made, act);
        // An answer alone in the act's own thread is no response.
        if (!changed.includes(act.cause) && its.every(({ own }) => own)) continue;
        acts.push(act);
        comments.push(...its);
      }
      return { revision: surface.revision, ...(await doneIn(tx, session, surface, latest)), comments, ...((changed.length > 1 || acts.length > 1) && { responses: await answersIn(tx, session, surface, acts, made) }) };
    };
    const responsesIn = async (tx: ServerTx, session: SessionId, ref: string) => {
      const surface = await surfaceIn(tx, session);
      const acts: Changer[] = [];
      const made = await madeIn(tx, session);
      for (const act of (await callersRows.dispatches?.changedFor(tx, session, new Set(made.map(({ cause }) => cause)))) ?? [])
        if (act.ref === ref || (act.ref !== null && (await standsAt(tx, session, act.ref)) === ref)) acts.push(act);
      return { revision: surface.revision, responses: await answersIn(tx, session, surface, acts, made) };
    };
    /** The operation an author means by `id`: their own, or for a person else Exo's, which works on a surface as one session. */
    const actIn = async (tx: ServerTx, session: SessionId, author: Author, id: string) => {
      const own = await operationIn(tx, session, author, id);
      if (own !== null || author.kind !== "person") return own;
      const byExo = query(Operations).where((row) => and(eq(row.session, session), eq(row.kind, "exo"), eq(row.id, id)));
      for await (const row of tx.rows(operations, byExo)) return parsed(row.body) as OperationRow;
      return null;
    };
    const putOperation = (tx: ServerTx, session: SessionId, row: OperationRow) => {
      tx.put(operations, { ...keyOf(session, row.author, row.id), revision: row.revision, body: JSON.stringify(row) });
    };
    /** The comments that go, or come back, with an undo: those it names, or those that the operation it undoes, or does again, took back. `revision`: the one before it. */
    const undoComments = async (tx: ServerTx, session: SessionId, { author, edits }: Operation, revision: number): Promise<void> => {
      const edit = edits.find((one) => one.do === "undo");
      const { threads } = callersRows;
      if (edit === undefined || threads === undefined) return;
      if ("rounds" in edit) {
        const went = edit.comments !== undefined && (await threads.takeBack(tx, session, { by: revision + 1, ids: edit.comments, cause: edit.cause }));
        if (!went && edit.refs.length === 0) throw new Answered({ ok: false, code: "changed", say: "Nothing was taken back: someone answered there, or it is taken back already.", revision });
        return;
      }
      let gone = false;
      let act = await actIn(tx, session, author, edit.operation);
      while (act?.undoes != null) {
        const { undoes } = act;
        gone = !gone;
        // A version recorded then has that revision too, and takes nothing back.
        act = (await operationsAfter(tx, session, undoes - 1)).find((one) => one.revision === undoes && one.seen < undoes) ?? null;
      }
      if (act?.undid !== undefined) await threads.putAgain(tx, session, act.revision, gone);
    };
    /** `cut` answers the words before and after the mark of a split; null when it has no place. */
    const rule = async (tx: ServerTx, session: SessionId, operation: Operation, words: Parameters<typeof apply>[3], cut: (split: Split) => Cut) => {
      const { edits } = operation;
      const gone = new Map<string, RemovedRow>();
      const look = async (ref: string) => {
        const row = await removedRow(tx, session, ref);
        if (row !== undefined) gone.set(ref, row);
      };
      for (const edit of edits) if (edit.do === "insert" || edit.do === "split" || edit.do === "bringBack") await look(edit.do === "split" ? edit.made : edit.block.ref);
      const before = await operationIn(tx, session, operation.author, operation.id);
      const [undo, putBack, split] = [edits.find((edit) => edit.do === "undo"), edits.find((edit) => edit.do === "putBack"), edits.find((edit) => edit.do === "split")];
      let act = undo === undefined || "rounds" in undo ? null : await actIn(tx, session, operation.author, undo.operation);
      if (putBack !== undefined) {
        await look(putBack.ref);
        const row = gone.get(putBack.ref);
        if (row !== undefined) act = await operationIn(tx, session, row.by, row.operation);
        // What went with it went in that act.
        for (const { ref, place } of act?.changed ?? []) if (place === "removed") await look(ref);
      }
      const values = edits.filter((edit) => edit.do === "value" || edit.do === "priority");
      const grouped = edits.flatMap((edit) => (edit.do === "bringBack" ? (gone.get(edit.block.ref) ?? []) : [])).filter(({ was }) => was.keep?.group !== undefined);
      const from = [...values.map(({ seen = operation.seen }) => Math.min(operation.seen, seen)), ...(await Promise.all(grouped.map(async ({ by, operation: id, revision }) => ((await operationIn(tx, session, by, id))?.revision ?? revision) - 1)))];
      const since = act?.revision ?? (from.length === 0 ? null : Math.min(...from));
      let later = since === null ? [] : await operationsAfter(tx, session, since);
      if (undo !== undefined && "rounds" in undo) {
        const acts = await actsBackTo(tx, session, readsOn(undo.rounds));
        const first = acts.findIndex(({ round }) => round !== null && undo.rounds.includes(round));
        later = first < 0 ? [] : acts.slice(first);
        // What Exo removed in them went as those rows say.
        for (const { changed } of later) for (const { ref, place } of changed) if (place === "removed") await look(ref);
      }
      const past = act !== null && undo !== undefined ? goneBefore(act) : null;
      if (act !== null && past !== null && act.changed.some(({ place, how }) => place === "made" && how !== null))
        for await (const { body } of tx.rows(operations, query(Operations).where((row) => and(eq(row.session, session), lt(row.revision, act.revision))).orderBy((row) => row.revision, "desc")))
          if (past.isLast(parsed(body) as OperationRow)) break;
      // Where the words of each joined line went, and on from there.
      for (const { changed } of past?.went.values() ?? []) if (changed.some(({ how }) => how === "joined"))
        for (const { ref } of changed) for (let at: string | undefined = ref; at !== undefined && !gone.has(at); at = gone.get(at)?.into) await look(at);
      return apply(await surfaceIn(tx, session), operation, { before, ...(past !== null && { went: past.went }), used: (ref) => gone.has(ref), removed: (ref) => gone.get(ref) ?? null, cut: split === undefined ? null : cut(split), act, later }, words);
    };

    /** Every operation row of this revision. By by_revision. */
    const operationsAt = async (tx: ServerTx, session: SessionId, revision: number): Promise<OperationRow[]> => {
      const at: OperationRow[] = [];
      for await (const { body } of tx.rows(operations, query(Operations).where((row) => and(eq(row.session, session), eq(row.revision, revision))))) at.push(parsed(body) as OperationRow);
      return at;
    };
    /** Records a finished change, once `mayRecord` lets what is new be. */
    const finishIn = async (tx: ServerTx, session: SessionId, done: Done & { readonly endsRound?: boolean }, words: Parameters<typeof finish>[3], mayRecord: () => Promise<void> | void) => {
      const now = await surfaceIn(tx, session);
      const before = await operationIn(tx, session, done.author, done.id);
      // A version is large, and the operation that recorded it names it.
      const at = await operationsAt(tx, session, now.revision);
      const finished = finish(now, { ...done, surface: session }, { before, at }, words);
      if (!finished.ok || finished.save === null) throw new Answered(finished);
      await mayRecord();
      const { operation, version } = finished.save;
      putOperation(tx, session, operation);
      if (version !== null) await versions.put(tx, session, version);
      return finished;
    };
    /** The version of the surface as `save` leaves it, `written` the words of the texts it writes. This transaction still reads what was there before. */
    const versionWith = async (tx: ServerTx, session: SessionId, { head: { revision }, order, blocks: changed, removed: gone, operation }: NonNullable<Extract<Outcome, { ok: true }>["save"]>, written: ReadonlyMap<string, string>) => {
      const before = await surfaceIn(tx, session);
      const words = await savedWords(tx, session);
      const left = new Map([...before.blocks, ...changed.map((block) => [block.ref, block] as const)]);
      for (const { ref } of gone) left.delete(ref);
      const { author, id, time } = operation;
      const finished = finish({ ...before, revision, order: order ?? before.order, blocks: left }, { id, author, time, surface: session }, { before: null, at: [] }, (ref, slot) => written.get(nameOf({ session, ref, slot })) ?? words(ref, slot));
      if (!finished.ok) throw new Answered(finished);
      return finished.save?.version ?? null;
    };
    /** What `rules` decides with no words in hand, and which it asks for. */
    const asking = async <T>(session: SessionId, rules: (words: (ref: string, slot: string) => string) => Promise<T>) => {
      const asks: TextPlace[] = [];
      const outcome = await rules((ref, slot) => {
        asks.push({ session, ref, slot });
        return "";
      });
      return { outcome, asks };
    };

    /** One save of someone who has the right to it when it begins and still has it when all of it is written. */
    const saving = <T>(may: () => Access, ctx: ServerCtx, save: (tx: ServerTx) => Promise<T>) =>
      self.tx(async (tx) => {
        const check = () => {
          if (!isYes(may())) throw new NoAccess("the caller may not do this here");
        };
        check();
        const saved = await save(tx);
        check();
        return saved;
      }, ctx);

    const standsAt = async (tx: ServerTx, session: SessionId, ref: string): Promise<string | null> => {
      const passed = new Set<string>();
      for (let at: string | null = ref; at !== null && !passed.has(at);) {
        if ((await tx.get(blocks, { session, ref: at })) !== undefined) return at;
        passed.add(at);
        const row: { readonly body: string } | undefined = await tx.get(removed, { session, ref: at });
        at = row === undefined ? null : intoOf(row.body);
      }
      return null;
    };
    const exoChanged = async (tx: ServerTx, session: SessionId, of: Parameters<SaveNow["exoChanged"]>[0]): ReturnType<SaveNow["exoChanged"]> => {
      const last = "round" in of ? await tx.get(rounds, { session, round: of.round })
        : (await tx.page(rounds, query(Rounds).where((row) => and(eq(row.session, session), lt(row.round, of.before))).orderBy((row) => row.round, "desc"), 1)).items[0];
      if (last === undefined) return undefined;
      // A version recorded then has that revision too, and changed nothing.
      const its = (await operationsAfter(tx, session, last.changed - 1, last.changed)).find(({ changed }) => changed.length > 0);
      return its && { round: last.round, refs: its.changed.map(({ ref }) => ref) };
    };
    const othersChanged = async (tx: ServerTx, session: SessionId, since: number): Promise<OthersChange[]> => {
      const all: OthersChange[] = [];
      const oldest = new Date(since - LATE_MS).toISOString();
      for (const { author, time, changed } of await actsBackTo(tx, session, ({ time }) => time >= oldest)) {
        const at = Date.parse(time);
        if (author.kind === "person" && at > since)
          for (const { ref, place, was } of changed) all.push({ ref, by: author.name, at, ...(was !== null && (place === "removed" || place === "moved") && { was: { parent: was.parent, before: was.before } }) });
      }
      // Typing is no operation. Whose it was stands on its block; words that Exo wrote over since are its own change.
      for await (const text of tx.rows(texts, query(StoredTexts).where((row) => eq(row.session, session)))) {
        const row = text.typed && text.time > since ? await tx.get(blocks, { session, ref: text.ref }) : undefined;
        if (row === undefined) continue;
        const { changedBy, changedBefore } = whole(readBlock(parsed(row.body))).block;
        const by = changedBy.kind === "person" ? changedBy : changedBefore?.by;
        if (by?.kind === "person") all.push({ ref: text.ref, by: by.name, at: text.time });
      }
      return all.sort((one, two) => one.at - two.at);
    };
    const seenIn = (tx: ServerTx, session: SessionId, words: SaveNow["words"]): SaveNow => ({
      surface: () => surfaceIn(tx, session), words, standsAt: (ref) => standsAt(tx, session, ref), exoChanged: (of) => exoChanged(tx, session, of), othersChanged: (since) => othersChanged(tx, session, since),
    });
    /** Runs `use` with what this save sees, and ends the save when a text it read was not in hand. */
    const seeing = async <T>(tx: ServerTx, session: SessionId, inHand: TextsInHand, use: (now: SaveNow) => Promise<T>): Promise<T> => {
      const read = wordsIn(session, (await inHand.read(runIn(tx))).words);
      const missed: StepMissed[] = [];
      const words = (ref: string, slot: string) => {
        try {
          return read(ref, slot);
        } catch (error) {
          if (error instanceof StepMissed) missed.push(error);
          throw error;
        }
      };
      const value = await use(seenIn(tx, session, words));
      // Also when `use` went on without the words.
      const [miss] = missed;
      if (miss !== undefined) throw miss;
      return value;
    };

    /** Throws unless `page` still has the surface. Asked for what is new alone: what was taken before is answered as it was. */
    const onOpenPage = async (tx: ServerTx, page: PageOf | null) => {
      if (page !== null && !(await stillOpen(tx, callersRows, page))) throw new Elsewhere();
    };

    current = {
      read: (session, ctx) => self.tx((tx) => surfaceIn(tx, session), ctx),
      shown: (session, ctx) => self.tx((tx) => shownIn(tx, session), ctx),
      sinceRead: (session, since, ctx) => self.tx((tx) => sinceReadIn(tx, session, since), ctx),
      changes: (session, since, ctx) => self.tx((tx) => changesIn(tx, session, since), ctx),
      changed: (session, asked, after, ctx) => self.tx((tx) => changedIn(tx, session, asked, after), ctx),
      removed: (session, ctx) => self.tx((tx) => removedIn(tx, session), ctx),
      round: (session, ctx) => self.tx((tx) => roundIn(tx, session), ctx),
      responses: (session, ref, ctx) => self.tx((tx) => responsesIn(tx, session, ref), ctx),
      revision: (session, ctx) => self.tx(async (tx) => headOf(await headIn(tx, session)), ctx),
      save: (session, may, inHand, write, ctx) =>
        saving(may, ctx, (tx) => seeing(tx, session, inHand, async (now) => write(tx, callersRows, now))),
      foresee: (session, operation, ctx) =>
        self.tx(async (tx) => {
          const { outcome, asks } = await asking(session, (words) => rule(tx, session, operation, words, () => ({ before: "", after: "" })));
          return { outcome, asks, sets: await setsIn(tx, session, outcome) };
        }, ctx),
      saveStep: ({ place, run }, typist, ctx) =>
        self.tx(async (tx) => {
          const { session, ref } = place;
          try {
            const head = whole(readHead(await headIn(tx, session)));
            const row = await tx.get(blocks, { session, ref });
            const block = row === undefined ? undefined : whole(readBlock(parsed(row.body))).block;
            const { result, isNew, wrote } = await runIn(tx)({ place, run });
            // Opening, leaving and folding change no words. They still start no text for a block that is not there.
            if (!wrote && !(isNew && block === undefined)) return result;
            if (block === undefined) throw refusedTyping("gone", `the block ${ref} is not on this surface`);
            if (typist?.author === undefined || !isYes(typist.mayWrite.value)) throw refusedTyping("mayNotWrite", "the caller may not write here");
            await onOpenPage(tx, typist.page);
            const outcome = typed(head, block, typist.author, place);
            if (!outcome.ok) throw refusedTyping(outcome.code === "denied" ? "mayNotWrite" : "gone", outcome.say);
            tx.put(heads, { session, body: JSON.stringify(outcome.head) });
            putBlock(tx, session, outcome.block);
            await putWords(tx, { place, words: wordsAfter(result) }, { revision: outcome.head.revision, typed: true });
            return result;
          } catch (error) {
            throw error instanceof Unreadable ? refusedTyping("unreadable", error.message) : error;
          }
        }, ctx),
      take: (session, operation, inHand, { sets, mayEdit, page, finishes = false, alongside }, ctx) =>
        saving(mayEdit, ctx, async (tx) => {
          const read = await inHand.read(runIn(tx));
          const words = wordsIn(session, read.words);
          const cut = ({ ref, at }: Split): Cut => {
            const text = words(ref, "");
            const place = at === null ? text.length : read.marked({ session, ref, slot: "" });
            return place === null ? null : { before: text.slice(0, place), after: text.slice(place) };
          };
          const outcome = await rule(tx, session, operation, words, cut);
          if (!outcome.ok || outcome.save === null) throw new Answered(outcome);
          await onOpenPage(tx, page);
          const ruled = await setsIn(tx, session, outcome);
          if (!isDeepStrictEqual(ruled, sets)) throw new StepMissed("the texts to set changed", { sets: ruled });
          const { save } = outcome;
          const written = await inHand.write(runIn(tx));
          const version = finishes ? await versionWith(tx, session, save, new Map(written.map(({ place, words }) => [nameOf(place), words]))) : null;
          for (const words of written) await putWords(tx, words, { revision: save.head.revision, typed: false });
          tx.put(heads, { session, body: JSON.stringify(save.head) });
          if (save.order !== null) tx.put(orders, { session, body: JSON.stringify(save.order) });
          for (const row of save.removed) {
            tx.delete(blocks, { session, ref: row.ref });
            tx.put(removed, { session, ref: row.ref, revision: row.revision, body: JSON.stringify(row) });
          }
          for (const ref of save.back) tx.delete(removed, { session, ref });
          for (const block of save.blocks) putBlock(tx, session, block);
          // As with a finish, the operation names its version: sent again, it makes no second one.
          putOperation(tx, session, { ...save.operation, version: version?.id ?? null });
          if (version !== null) await versions.put(tx, session, version);
          if (operation.round !== undefined) tx.put(rounds, { session, round: operation.round, changed: save.head.revision });
          await undoComments(tx, session, operation, save.head.revision - 1);
          await alongside?.(tx, callersRows, { version: version?.id ?? null, revision: outcome.revision });
          return outcome;
        }),
      ruling: async (session, work) => {
        const now = underWay.get(session) ?? { count: 0, saved: [] };
        underWay.set(session, now);
        now.count += 1;
        try {
          const outcome = await work();
          const later = now.saved.filter(({ revision }) => revision > outcome.revision);
          suggest(session, suggestionsAfter(standing(session), outcome, later));
          const left = overruledAfter(overruled.get(session) ?? [], outcome, later);
          if (left.length > 0) overruled.set(session, left);
          else overruled.delete(session);
          if (outcome.ok && outcome.save !== null) now.saved.push(outcome);
          return outcome;
        } finally {
          now.count -= 1;
          if (now.count === 0) underWay.delete(session);
        }
      },
      letGo: async (session, { ref, field, value }, { mayEdit, page }, ctx) => {
        await saving(mayEdit, ctx, (tx) => onOpenPage(tx, page));
        suggest(session, standing(session).filter((one) => one.ref !== ref || one.field !== field || !isDeepStrictEqual(one.value, value)));
      },
      finish: (session, done, { mayEdit, page, alongside }, ctx) =>
        saving(mayEdit, ctx, async (tx) => {
          const words = await savedWords(tx, session);
          const finished = await finishIn(tx, session, done, words, () => onOpenPage(tx, page));
          await alongside?.(tx, callersRows, { version: finished.version, revision: finished.revision }, seenIn(tx, session, words));
          return finished;
        }),
      changedNothing: (session, { id, author, time, revision }, { mayEdit, page }, ctx) =>
        saving(mayEdit, ctx, async (tx) => {
          if (headOf(await headIn(tx, session)) !== revision || (await operationIn(tx, session, author, id)) !== null) return false;
          await onOpenPage(tx, page);
          putOperation(tx, session, { author, id, time, seen: revision, revision, undoes: null, version: null, round: null, cause: null, changed: [] });
          return true;
        }),
      endRound: (session, { round, ...by }, mayEdit, ctx) =>
        saving(mayEdit, ctx, async (tx) => {
          const row = await tx.get(rounds, { session, round });
          if (row === undefined) return { ok: true, revision: headOf(await headIn(tx, session)), repeated: false, version: null, save: null };
          return finishIn(tx, session, { ...by, id: endOfRound(round, row.changed), endsRound: true }, await savedWords(tx, session), () => undefined);
        }),
      version: (session, id, ctx) =>
        self.tx(async (tx) => whole(await versions.read(tx, session, id)).version, ctx),
      versions: (session, asked, ctx) =>
        self.tx(async (tx) => {
          const listed = whole(await versions.list(tx, session, asked, (revision) => operationsAt(tx, session, revision)));
          const causes = new Set(listed.versions.flatMap((one) => ("unreadable" in one ? [] : (one.cause ?? []))));
          const acts = causes.size === 0 ? [] : ((await callersRows.dispatches?.changedFor(tx, session, causes, [...causes])) ?? []);
          return { ...listed, acts: new Map(acts.map((act) => [act.cause, act])) };
        }, ctx),
      steps: (session, ctx) => versions.steps(session, (use) => self.tx(use, ctx)),
      operationsIn: (session, after, to, ctx) => self.tx((tx) => operationsAfter(tx, session, after, to), ctx),
      gone: (session, ref, ctx) => self.tx(async (tx) => (await removedRow(tx, session, ref)) ?? null, ctx),
      operation: (session, author, id, ctx) => self.tx((tx) => operationIn(tx, session, author, id), ctx),
    };
    const forget = async (session: SessionId, ctx: ServerCtx) => {
      await self.tx(async (tx) => {
        for (const table of [texts, earlier, blocks, removed, operations, rounds]) tx.deleteWhere(table as typeof texts, (row) => eq(row.session, session));
        versions.forget(tx, session);
        tx.delete(orders, { session });
        tx.delete(heads, { session });
        await callersRows.forget(tx, session);
      }, ctx);
      suggest(session, []);
      overruled.delete(session);
      // By what is stored: a text that was only opened has no row in `texts`. After the blocks, without which none starts
      // (`saveStep`). Cut off in between, Pi Roam runs this again.
      const names = new Set<string>();
      for (const documents of [logs, snapshots]) for await (const name of documents.keys(ctx)) if (isTextOf(session, name)) names.add(name);
      await self.tx(async (tx) => {
        for (const name of names) {
          await tx.retire(logs, name);
          await tx.retire(snapshots, name);
        }
      }, ctx);
      return null;
    };
    return {
      ...liveOf(callersRows),
      logs,
      suggested: self.derive([suggested], ([now]) => now),
      forget: ({ session }, ctx) => forget(session, ctx),
      heads: self.queries(
        heads,
        { map: ({ body }) => ({ body }), reads: ["body"] },
        { of: ({ session }: { session: SessionId }) => query(Heads).where((row) => eq(row.session, session)) },
      ),
      newest: self.queries(
        blocks,
        { map: ({ ref, typed, other }) => ({ ref, typed, other }), reads: ["ref", "typed", "other"] },
        // By by_changed.
        { of: ({ session }: { session: SessionId }) => query(Blocks).where((row) => eq(row.session, session)).orderBy((row) => row.changed, "desc") },
      ),
      gone: self.queries(
        removed,
        { map: ({ ref, body }) => ({ ref, into: intoOf(body) }), reads: ["ref", "body"] },
        { of: ({ session }: { session: SessionId }) => query(Removed).where((row) => eq(row.session, session)) },
      ),
    };
  });
  return {
    logOf: (self, name) => self.get(Store, {}).logs.at(name),
    shown: async (...args) => running().shown(...args),
    sinceRead: async (...args) => running().sinceRead(...args),
    changes: async (...args) => running().changes(...args),
    changed: async (...args) => running().changed(...args),
    removed: async (...args) => running().removed(...args),
    round: async (...args) => running().round(...args),
    responses: async (...args) => running().responses(...args),
    read: async (...args) => running().read(...args),
    revision: async (...args) => running().revision(...args),
    save: async (...args) => running().save(...args),
    foresee: async (...args) => running().foresee(...args),
    saveStep: async (...args) => running().saveStep(...args),
    take: async (...args) => running().take(...args),
    ruling: async (...args) => running().ruling(...args),
    letGo: async (...args) => running().letGo(...args),
    finish: async (...args) => running().finish(...args),
    changedNothing: async (...args) => running().changedNothing(...args),
    endRound: async (...args) => running().endRound(...args),
    version: async (...args) => running().version(...args),
    versions: async (...args) => running().versions(...args),
    steps: async (...args) => running().steps(...args),
    operationsIn: async (...args) => running().operationsIn(...args),
    gone: async (...args) => running().gone(...args),
    operation: async (...args) => running().operation(...args),
  };
}
