// A person's act on its way to Exo. The row is saved in the transaction that keeps the act, before the session
// is asked for a turn, so what was asked and by whom never depends on the turn's outcome. This file alone makes the row,
// in the store that keeps the surface, and passes it on: a session's rows go to Pi Roam one after the other, in the order they
// were kept, each once Pi Roam has accepted the one before.
import {
  and,
  arr,
  BACKGROUND_CONTEXT,
  bool,
  type Context,
  type Ctx,
  EpochMs,
  epochNow,
  eq,
  evolveTable,
  forbidden,
  int,
  invalid,
  isChordError,
  type JobDefinition,
  type JobHandle,
  type JobImplementation,
  json,
  nullable,
  obj,
  oneOf,
  opt,
  PersonId,
  queries,
  query,
  reportError,
  SessionId,
  sleep,
  type Static,
  type StoreSelf,
  str,
  type Tx,
  until,
  uuidv7,
  withCancel,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { mayLive } from "./access.ts";
import { changedIn, withData } from "./act-data.ts";
import { type ActData, ActEntry, ExoConversation, type OpenAct, type Over, Repeated } from "./contract.ts";
import type { CauseId, CauseState } from "./editor/exo-on-surface.ts";
import { firstWords, isSaid } from "./naming/first-words.ts";
import { surfacesPlugin } from "./plugin.ts";
import type { ServerHost } from "./server-host.ts";
import { Ready } from "./sign-in/ready.ts";

const members = {
  session: SessionId,
  /** The person's act, the same when it is delivered again; Pi Roam takes one input per session and cause. */
  cause: str<CauseId>(),
  kind: str<CauseState["kind"]>(),
  /** The work this act started: what Exo changes for it can name it. */
  operation: str(),
  person: PersonId,
  /** The person's name as signed in at the act. */
  name: str(),
  /** The block it is about, for a press the button; null: the whole surface. */
  ref: nullable(str()),
  /** The comment thread the act belongs to; none for a press. */
  thread: opt(str()),
  /** What Exo reads. */
  text: str(),
  savedAt: EpochMs,
  /** Its place among the session's acts, from 1. */
  place: int(),
  /** Until Pi Roam accepted it or it was dropped. */
  waiting: bool(),
  /** When Pi Roam accepted the input for the session, not when Exo began on it; none while that is not known. */
  acceptedAt: opt(EpochMs),
  /** Why it starts no turn, ever: the person may no longer act on the session, or Pi Roam refuses the input for good. */
  dropped: opt(str<"noAccess" | "notStarted">()),
};

/**
 * How an act ended. `done`: Exo changed the surface for it, with or without a reply; `answered`: it replied in a thread or began a comment, and no more; `undelivered`: its words are not on the surface (turns.ts);
 * `noAccess` and `notStarted`: it was dropped, as `dropped` says.
 */
export type End = "done" | "answered" | "nothingToAdd" | "stopped" | Failed;
export type Failed = "broke" | "undelivered" | "noAccess" | "notStarted";
/** What became of the act, for the live report. */
const became = {
  /** Exo began the turn that answers it. */
  begun: bool(),
  /** Exo changed the surface and named this act for it: the one Exo said, else its turn's only open one (acts.ts). */
  changed: bool(),
  endedAt: opt(EpochMs),
  end: opt(str<End>()),
  /** The report has it: open, failed and not cleared, or the newest that ended in its place. */
  listed: bool(),
};
/** An act as the report reads it. */
const Reported = obj({
  cause: members.cause, kind: members.kind, person: members.person, name: members.name, ref: members.ref, thread: members.thread,
  savedAt: members.savedAt, begun: became.begun, endedAt: became.endedAt, end: became.end,
});
export type Reported = Static<typeof Reported>;
/** What the plugin's other objects read live: the acts the report has, in the order they were kept. */
export const ACTS = { acts: queries(Reported, { listed: obj({ session: SessionId }) }) };

/** The person's bare words, of a request or a comment. */
const said = opt(str());
/** The blocks a request is about, when the person selected them. */
const about = opt(arr(str()));

export const Dispatch = obj({
  ...members, ...became, said, about,
  /** The failed acts this one asks again, the oldest first. */
  repeats: opt(arr(Repeated)),
});
export type Dispatch = Static<typeof Dispatch>;

export const DispatchesV1 = surfacesPlugin.table("dispatches", {
  version: 1,
  columns: { ...members, ref: json(members.ref, { version: 1 }) }, // A plain column holds no null.
  key: ["session", "cause"],
  indexes: { by_place: ["session", "place"], by_waiting: ["session", "waiting", "place"] },
});
/** An act kept before this version is in the report from its next step on. */
export const DispatchesV2 = evolveTable(DispatchesV1, (table) =>
  table
    .add("begun", bool({ default: false }))
    .add("changed", bool({ default: false }))
    .add("endedAt", became.endedAt)
    .add("end", became.end)
    .add("listed", bool({ default: false }))
    .index("by_listed", ["session", "listed", "place", "cause"]));
export const DispatchesV3 = evolveTable(DispatchesV2, (table) => table.add("said", said));
const DispatchesV4 = evolveTable(DispatchesV3, (table) => table.add("repeats", opt(json(arr(Repeated), { version: 1 }))));
/** One row per act of a session. */
const Dispatches = evolveTable(DispatchesV4, (table) => table.add("about", opt(json(arr(str()), { version: 1 }))));

const FAILED: ReadonlySet<End> = new Set<Failed>(["broke", "undelivered", "noAccess", "notStarted"]);
export const isFailed = (end: End | undefined): end is Failed => end !== undefined && FAILED.has(end);
/** A failure a later act clears; words that are not on the surface stay until they are. */
const isCleared = ({ end }: Dispatch): boolean => isFailed(end) && end !== "undelivered";
/**
 * A look of before a Pause that was not called back yet as Exo was resumed: it is over, and Pi Roam may still have it. It stays among
 * the listed until the session's worker says what became of it, and nobody is told of it.
 */
export const isGivenUp = ({ kind, begun, end }: Pick<Dispatch, "kind" | "begun" | "end">): boolean => kind === "edit" && !begun && end === "stopped";
/** Whether an act is over for Exo: it ended, and was not only given up. Exo may be at one that was, its begin not told yet: it goes on to its end. */
const isOver = (act: Pick<Dispatch, "kind" | "begun" | "end" | "endedAt">): boolean => act.endedAt !== undefined && !isGivenUp(act);
/** Where the newest ended act takes the place of the one before: a person's in a thread, or the surface outside all threads. */
const placeOf = ({ thread, person }: Dispatch): string => (thread === undefined ? "" : JSON.stringify([thread, person]));

/** One run per session with waiting rows. It is kept with them, so it goes on after a stop with nobody there. */
const Sending = surfacesPlugin.job("sending", {
  version: 1,
  args: obj({ session: SessionId }),
  result: obj({}),
  persist: { resume: "rerun" },
});

/** One run per session while Exo works on its acts (`watch`), after a stop of the server too. `looked`: when it last asked. */
const Watching = surfacesPlugin.job("watching", {
  version: 1,
  args: obj({ session: SessionId }),
  result: obj({ looked: EpochMs }),
  persist: { resume: "rerun" },
});

/** Whether a person may act on a session now; `no model`: Exo cannot ask one there before somebody does something for it (sign-in/). */
const Right = surfacesPlugin.local("right", {
  version: 1,
  params: { session: SessionId, person: PersonId },
  members: { given: oneOf("yes", "no", "no answer", "no model") },
});

/** What the rows' way to Pi Roam needs of the server facet, once, beside the store that keeps them. */
export function serveDispatch(host: ServerHost): void {
  host.serve(Right, ({ session, person }, self) => ({
    // Who it is, is the id alone. A yes comes only once Exo has a model to ask there: until then the act waits.
    given: self.derive([mayLive(self, session, { kind: "person", person, name: "" }, "edit"), self.get(Ready, { session }).is], ([given, ready]) => (given !== "yes" || ready === "yes" ? given : ready === "waits" ? "no model" : "no answer")),
  }));
}

/** The line a request was written as, from what goes with its words (acts.ts); null for any other act. */
const lineIn = (data: string): string | null => {
  const [, line] = /^\n<surface-line>(.*?)<\/surface-line>/s.exec(data) ?? [];
  return line === undefined ? null : (JSON.parse(line) as { readonly ref: string }).ref;
};
/** An act Exo changed the surface for: whose it was, and the line and thread it was about. */
export type Changer = Pick<Dispatch, "cause" | "kind" | "name" | "ref" | "thread" | "savedAt">;
/** What the rows of Exo's words outside the surface (turns.ts) need of an act. */
export interface KeptAct {
  readonly act: OpenAct;
  readonly changed: boolean;
}
type Act = Pick<Dispatch, "session" | "cause" | "kind" | "person" | "name">;
/** `again`: the words `text` begins with, when the person asks once more what they asked before. */
export type Asked = Pick<Dispatch, "ref" | "thread" | "text" | "said" | "about"> & { readonly again?: string };
/** A failed act as one that asks its words again repeats it. Data holds no "<" (`withData`), so no value in it looks like a tag. */
const repeated = ({ cause, text }: Dispatch, words: string): Repeated =>
  ({ cause, changes: /\n<surface-changes>.*?<\/surface-changes>/s.exec(text.slice(words.length))?.[0] ?? "" });

/** What a run gets of its call: all it uses. */
type RunCtx = Context & Pick<Ctx, "get">;
/** The store's `self`, written out for `job` as server-host.ts says why. */
type RowStore = Pick<StoreSelf, "table" | "queries" | "tx" | "registry"> & {
  job<A, R, S>(
    definition: JobDefinition<A, R, S>,
    implementation: Pick<JobImplementation<A, R, S>, "finish"> & { readonly run: (args: A, ctx: RunCtx) => Promise<R> },
  ): JobHandle<A, R, S>;
};

/** Whether something of Exo's on the session is still to be stopped before anything new begins there, as the server has it saved. */
type StopIsDue = (session: SessionId, ctx: RunCtx) => Promise<boolean>;

/** Whether Exo is paused on the session's surface, in that very save (pause.ts). */
type IsPaused = (tx: Tx, session: SessionId) => Promise<boolean>;

/** The rows, for the store that keeps the surface: it keeps an act in its own transaction, and that sends it. `stopIsDue`: none is, where nobody says. */
export function dispatchesOf(self: RowStore, isPaused: IsPaused, stopIsDue: StopIsDue = () => Promise.resolve(false)) {
  const rows = self.table(Dispatches);
  const runtime = self.registry(ServerRuntime);
  const firstWaiting = async (tx: Tx, session: SessionId): Promise<Dispatch | undefined> => {
    const waiting = query(Dispatches).where((row) => and(eq(row.session, session), eq(row.waiting, true)));
    return (await tx.page(rows, waiting.orderBy((row) => row.place, "asc"), 1)).items[0];
  };
  /** The acts the report has, as saved before this transaction, in the order they were kept. */
  const listed = async (tx: Tx, session: SessionId): Promise<Dispatch[]> => {
    const all: Dispatch[] = [];
    const inReport = query(Dispatches).where((row) => and(eq(row.session, session), eq(row.listed, true)));
    for await (const row of tx.rows(rows, inReport.orderBy((row) => row.place, "asc"))) all.push(row);
    return all;
  };
  const unlist = (tx: Tx, { session, cause }: Dispatch) => { tx.update(rows, { session, cause }, { listed: false }); };
  const openOf = async (tx: Tx, session: SessionId, causes: readonly CauseId[]): Promise<Dispatch[]> =>
    (await Promise.all(causes.map((cause) => tx.get(rows, { session, cause })))).flatMap((row) => (row && !isOver(row) ? [row] : []));
  /** Ends these acts at one moment; the ones that ended in their place before leave the report. */
  const end = async (tx: Tx, session: SessionId, acts: readonly Dispatch[], howOf: (act: Dispatch) => End): Promise<void> => {
    const endedAt = epochNow();
    const places = new Set(acts.map(placeOf));
    for (const row of await listed(tx, session)) if (isOver(row) && !isFailed(row.end) && places.has(placeOf(row))) unlist(tx, row);
    for (const act of acts) tx.update(rows, { session, cause: act.cause }, { end: howOf(act), endedAt, listed: true });
  };
  /** The accepted acts that have no end yet, in the order Exo gets them. */
  const accepted = async (tx: Tx, session: SessionId): Promise<Dispatch[]> =>
    (await listed(tx, session)).filter(({ acceptedAt, endedAt }) => acceptedAt !== undefined && endedAt === undefined);
  /** The looks that Exo has not begun, as far as it is told: paused, it is not to begin them. */
  const looksNotBegun = async (tx: Tx, session: SessionId): Promise<Dispatch[]> =>
    (await listed(tx, session)).filter(({ kind, begun, endedAt }) => kind === "edit" && !begun && endedAt === undefined);
  /** The looks to be called back, also those a Resume gave up. */
  const looksToCallBack = async (tx: Tx, session: SessionId): Promise<Dispatch[]> =>
    [...((await isPaused(tx, session)) ? await looksNotBegun(tx, session) : []), ...(await listed(tx, session)).filter(isGivenUp)];
  /** As looks end that were taken back before Exo began them: as if they were never made. */
  const gone = { end: "stopped", acceptedAt: undefined, listed: false } as const;
  /** Until when what was kept for a session waited for a model; for ever: it still does. */
  const noModelUntil = new Map<SessionId, EpochMs>();
  const STILL = Infinity as EpochMs;
  /** The act of each session that waits for a model, and what wakes its run: that may be days, so nothing looks at its row by the clock meanwhile. */
  const resting = new Map<SessionId, { readonly cause: CauseId; readonly over: Promise<undefined>; readonly wake: () => void }>();
  const restOver = (session: SessionId): void => {
    resting.get(session)?.wake();
    resting.delete(session);
  };
  const waitOver = (session: SessionId): void => {
    if (noModelUntil.get(session) === STILL) noModelUntil.set(session, epochNow());
    restOver(session);
  };
  /** Takes an act from those to be passed on, as `how` says. The one place, but for `sending`'s own end of it: whoever rests over it looks again. */
  const callOff = (tx: Tx, session: SessionId, cause: CauseId, how: Partial<Pick<Dispatch, "end" | "endedAt" | "listed">> & { readonly acceptedAt?: EpochMs | undefined } = {}): void => {
    tx.update(rows, { session, cause }, { ...how, waiting: false });
    if (resting.get(session)?.cause === cause) restOver(session);
  };
  /** Takes back the looks that wait for a model, but the newest `left`: nobody asked for them, and Exo looks at the surface as it is then. Pi Roam never had them, so no worker is asked. */
  const fewerLooks = async (tx: Tx, session: SessionId, left: 0 | 1): Promise<void> => {
    const waiting = query(Dispatches).where((row) => and(eq(row.session, session), eq(row.waiting, true)));
    const looks: CauseId[] = [];
    for await (const { kind, begun, cause } of tx.rows(rows, waiting.orderBy((row) => row.place, "desc"))) if (kind === "edit" && !begun) looks.push(cause);
    for (const cause of looks.slice(left)) callOff(tx, session, cause, { ...gone, endedAt: epochNow() });
  };
  /** The sessions with a look that is just being handed to Pi Roam: until it is known what became of that, it cannot be called back. */
  const handing = new Set<SessionId>();
  /** Hands the look `row` over by `start`, unless Exo was paused before: then it is false, and the look stays to be called back. */
  const handOver = async ({ session, cause }: Dispatch, start: () => Promise<void>, ctx: Context): Promise<boolean> => {
    try {
      const mayGo = await self.tx(async (tx) => {
        const now = await tx.get(rows, { session, cause });
        const may = now?.waiting === true && (now.begun || !(await isPaused(tx, session)));
        if (may) handing.add(session);
        return may;
      }, ctx);
      if (mayGo) await start();
      return mayGo;
    } finally {
      handing.delete(session);
    }
  };
  const watching = self.job(Watching, {
    run: ({ session }, ctx) => watch(runtime.value, session, {
      first: () => self.tx(async (tx) => (await accepted(tx, session))[0]?.cause, ctx),
      broke: () => self.tx(async (tx) => {
        const open = await accepted(tx, session);
        const begun = open.filter((act) => act.begun);
        // A worker that died before it told what it began was at the first.
        const failed = begun.length > 0 ? begun : open.slice(0, 1);
        await end(tx, session, failed, () => "broke");
        return failed.map(({ cause }) => cause);
      }, ctx),
      next: () => self.tx(async (tx) => (await accepted(tx, session)).find(({ begun }) => !begun)?.cause, ctx),
      letGo: () => self.tx(async (tx) => { await end(tx, session, await accepted(tx, session), () => "broke"); }, ctx),
      isToCallBack: () => self.tx(async (tx) => (await looksToCallBack(tx, session)).length > 0, ctx),
    }, ctx),
    // An act accepted after the run's last look joined this run, and has no end yet.
    finish: async (ended, tx) => {
      if (ended.kind !== "done") return;
      const { args, result } = ended;
      const isLater = ({ acceptedAt }: Dispatch) => acceptedAt !== undefined && acceptedAt >= result.looked;
      if ((await accepted(tx, args.session)).some(isLater)) tx.start(watching, args, { key: args.session });
    },
  });
  /** Exo began the turn that answers these acts. Again, it changes nothing. Gives the block the first new one with one is about. */
  const began = async (tx: Tx, session: SessionId, causes: readonly CauseId[]): Promise<string | undefined> => {
    const acts = await openOf(tx, session, causes);
    const before = await listed(tx, session);
    // Exo looks at the whole surface again: whoever's changes it did not get to before are in this look.
    const look = Math.max(0, ...acts.filter(({ kind }) => kind === "edit").map(({ place }) => place));
    for (const row of before) if (isCleared(row) && row.kind === "edit" && row.place < look) unlist(tx, row);
    for (const { cause } of acts) tx.update(rows, { session, cause }, { begun: true, listed: true, end: undefined, endedAt: undefined });
    if (acts.some(isGivenUp)) tx.start(watching, { session }, { key: session });
    return acts.find(({ begun, ref }) => !begun && ref !== null)?.ref ?? undefined;
  };
  /** Whether the last turn before `row` broke: when its worker died at every start, Pi Roam takes that turn up again with the next input. */
  const isBehindBroken = async (tx: Tx, { session, place }: Dispatch): Promise<boolean> => {
    const before = query(Dispatches).where((row) => eq(row.session, session)).orderBy((row) => row.place, "desc");
    for await (const row of tx.rows(rows, before))
      if (row.place < place && row.acceptedAt !== undefined && !isGivenUp(row) && (row.begun || row.endedAt !== undefined)) return row.end === "broke";
    return false;
  };
  /** The acts told as failed that Pi Roam still has waiting, as far as the rows tell: it has no way to take them out, and gives them to Exo in one turn with `row`. */
  const overBefore = async (tx: Tx, { session, place }: Dispatch): Promise<CauseId[]> => {
    const over: CauseId[] = [];
    const before = query(Dispatches).where((row) => eq(row.session, session)).orderBy((row) => row.place, "desc");
    for await (const row of tx.rows(rows, before)) {
      if (row.place >= place || row.acceptedAt === undefined || isGivenUp(row)) continue;
      if (row.begun || (row.end !== undefined && row.end !== "broke")) break; // Exo had this one, and so each before it.
      if (row.end !== undefined) over.unshift(row.cause);
    }
    return over;
  };
  /** What a person first said to Exo there and Pi Roam took: of `row`, or of one before it that had no name made. */
  const firstSaid = async (tx: Tx, { session, cause }: Dispatch): Promise<string | undefined> => {
    const all = query(Dispatches).where((row) => eq(row.session, session)).orderBy((row) => row.place, "asc");
    for await (const row of tx.rows(rows, all)) if (isSaid(row) && (row.acceptedAt !== undefined || row.cause === cause)) return row.said;
    return undefined;
  };
  /** The sessions with an act on its way to Pi Roam just now. */
  const underWay = new Set<SessionId>();
  /** Whether `stopAll` or a Resume called it back. Its end does not tell: a turn can be over before it is saved that Pi Roam took its act. */
  const isCalledBack = (tx: Tx, { session, cause }: Dispatch) => tx.get(rows, { session, cause }).then((row) => row?.waiting === false);
  /** The same for one on its way: a look that was given up as it was handed over is `landing`, and may still get there. */
  const calledBack = async (tx: Tx, { session, cause }: Dispatch): Promise<CalledBack> => {
    const row = await tx.get(rows, { session, cause });
    return row?.waiting !== false ? "no" : isGivenUp(row) && handing.has(session) ? "landing" : "yes";
  };
  const sending = self.job(Sending, {
    run: async ({ session }, ctx) => {
      for (;;) {
        const row = await self.tx((tx) => firstWaiting(tx, session), ctx);
        if (!row) return {};
        const waitsForModel = async (waits: boolean) => {
          if (!waits) {
            waitOver(session);
            return;
          }
          const { promise: over, resolve } = Promise.withResolvers<undefined>();
          noModelUntil.set(session, STILL);
          resting.set(session, { cause: row.cause, over, wake: () => { resolve(undefined); } });
          await self.tx((tx) => fewerLooks(tx, session, 1), ctx);
        };
        const before = () => self.tx(async (tx) => {
          const [isBehind, over] = [await isBehindBroken(tx, row), await overBefore(tx, row)];
          return { isBehind, asked: over.length === 0 ? row : { ...row, text: withData(row.text, "surface-over", { acts: over, say: OVER }) } };
        }, ctx);
        const areOver = async (causes: readonly CauseId[]) => (await self.tx((tx) => openOf(tx, session, causes), ctx)).length === 0;
        underWay.add(session);
        const passed = await unlessDying(runtime.value, session, (own, wakes) => passOn(runtime.value, row, before, areOver, stopIsDue, (start) => handOver(row, start, own), waitsForModel, wakes, own), () => self.tx((tx) => calledBack(tx, row), ctx), () => resting.get(session)?.over, ctx)
          // However its wait ended: what comes next may have a model.
          .finally(() => { underWay.delete(session); waitOver(session); });
        if (passed === "called back") continue;
        // A name is one more paid request: none for what waited for a model, or each surface would bring one at the same moment. The next words have it named, by the first ones.
        if (passed.dropped === undefined && row.savedAt > (noModelUntil.get(session) ?? 0)) await firstWords(row, () => self.tx((tx) => firstSaid(tx, row), ctx), ctx);
        await self.tx(async (tx) => {
          if (await isCalledBack(tx, row)) return;
          tx.update(rows, { session, cause: row.cause }, { waiting: false, ...passed });
          const { dropped } = passed;
          if (dropped !== undefined) await end(tx, session, [row], () => dropped);
          else tx.start(watching, { session }, { key: session });
        }, ctx);
      }
    },
    // A row kept after the run's last look joined this run, so it is looked for once more here.
    finish: async ({ args }, tx) => {
      if (await firstWaiting(tx, args.session)) tx.start(sending, args, { key: args.session });
    },
  });
  /** The act's row, when it was kept before. Another person's act under the same cause is refused. */
  const kept = async (tx: Tx, { session, cause, person }: Pick<Act, "session" | "cause" | "person">): Promise<Dispatch | undefined> => {
    const known = await tx.get(rows, { session, cause });
    if (known && known.person !== person) throw forbidden("exosurface: this act is another person's");
    return known;
  };
  return {
    kept,
    /** An act as Exo is told it, for a cause that was kept, and whether Exo `changed` the surface for it. */
    actOf: async (tx: Tx, session: SessionId, cause: CauseId): Promise<KeptAct | undefined> => {
      const row = await tx.get(rows, { session, cause });
      return row && { act: { kind: row.kind, ref: row.ref, ...(row.thread !== undefined && { thread: row.thread }) }, changed: row.changed };
    },
    /** The blocks an act asks about by itself, without what goes with it; none for the whole surface. */
    askedOf: async (tx: Tx, session: SessionId, cause: CauseId): Promise<readonly string[]> => {
      const row = await tx.get(rows, { session, cause });
      return row?.about ?? (row === undefined || row.ref === null ? [] : [row.ref]);
    },
    /** The blocks these acts are about, those the person selected and those they say were changed or taken back too; none for the whole surface. */
    blocksOf: async (tx: Tx, session: SessionId, causes: readonly CauseId[]): Promise<readonly string[]> => {
      const acts = await Promise.all(causes.map((cause) => tx.get(rows, { session, cause })));
      return [...new Set(acts.flatMap((row) => (row === undefined ? [] : [...(row.ref === null ? [] : [row.ref]), ...(row.about ?? []), ...changedIn(row.text)])))];
    },
    /** The acts Exo changed the surface for, or that `commented` names, the oldest first: of `causes`, else every one of the session. */
    changedFor: async (tx: Tx, session: SessionId, commented: ReadonlySet<string>, causes?: readonly CauseId[]): Promise<Changer[]> => {
      const acts: Dispatch[] = [];
      if (causes !== undefined) for (const cause of new Set(causes)) acts.push(...[await tx.get(rows, { session, cause })].filter((row) => row !== undefined));
      else for await (const row of tx.rows(rows, query(Dispatches).where((row) => eq(row.session, session)))) acts.push(row);
      return acts.filter(({ changed, cause }) => changed || commented.has(cause)).sort((one, two) => one.place - two.place)
        .map(({ cause, kind, name, ref, thread, savedAt, text, said = "" }) => ({ cause, kind, name, ref: ref ?? lineIn(text.slice(said.length)), savedAt, ...(thread !== undefined && { thread }) }));
    },
    /**
     * Keeps the act's row, once. `ask` reads the surface in the same transaction and says what Exo is asked; an
     * act already kept answers its row and `ask` is not called. Another person's act under the same cause is refused.
     * Kept is sent: the row goes to Pi Roam once the transaction stands. One act a transaction.
     */
    keep: async (tx: Tx, { session, cause, kind, person, name }: Act, ask: () => Promise<Asked>): Promise<Dispatch> => {
      const known = await kept(tx, { session, cause, person });
      if (known) return known;
      const acts = query(Dispatches).where((row) => eq(row.session, session)).orderBy((row) => row.place, "desc");
      const place = ((await tx.page(rows, acts, 1)).items[0]?.place ?? 0) + 1;
      const { again, ...asked } = await ask();
      const before = (await listed(tx, session)).filter((last) => last.kind !== "edit" && last.person === person && last.thread === asked.thread && (last.thread !== undefined || last.ref === asked.ref));
      const failed = again === undefined ? [] : before.filter(({ end, text }) => isFailed(end) && text.startsWith(`${again}\n<`));
      const repeats = failed.flatMap((last) => [...(last.repeats ?? []), repeated(last, again ?? "")]);
      const row: Dispatch = {
        session, cause, kind, operation: uuidv7(), person, name, ...asked, ...(repeats.length > 0 && { repeats }), savedAt: epochNow(), place, waiting: true,
        begun: false, changed: false, listed: true,
      };
      // Trying again is a new act: it clears what failed of the same person's, in the same thread, whose line may be another by now, or on the same block outside all threads.
      for (const last of before) if (isCleared(last)) unlist(tx, last);
      if (kind === "edit" && noModelUntil.get(session) === STILL) await fewerLooks(tx, session, 0);
      tx.put(rows, row);
      tx.start(sending, { session }, { key: session });
      return row;
    },
    began,
    /** Has Exo go on with what it was at when nobody watched its session, as after it was archived and taken back. */
    goOn: async (tx: Tx, session: SessionId): Promise<void> => {
      if ((await accepted(tx, session)).length > 0) tx.start(watching, { session }, { key: session });
    },
    /**
     * Ends every act of the session that has no end yet as one that broke, those that wait to be passed on too: they start
     * nothing any more, and the person can ask again. One on its way to Pi Roam is called back, which is waited for.
     */
    stopAll: async (session: SessionId, ctx: Context): Promise<void> => {
      await self.tx(async (tx) => {
        const open = (await listed(tx, session)).filter((act) => !isOver(act));
        // Also one whose turn is over already and that is still on its way: it would be waited for below.
        const waiting = query(Dispatches).where((row) => and(eq(row.session, session), eq(row.waiting, true)));
        const back: CauseId[] = [];
        for await (const { cause } of tx.rows(rows, waiting)) back.push(cause);
        if (open.length > 0) await end(tx, session, open, () => "broke");
        for (const cause of back) callOff(tx, session, cause);
      }, ctx);
      while (underWay.has(session)) await sleep(SETTLES, ctx);
    },
    looksNotBegun,
    /** Those to be called back, on the session's worker (looks-back.ts); null while one is on its way there. */
    toCallBack: async (tx: Tx, session: SessionId): Promise<CauseId[] | null> => {
      const looks = await looksToCallBack(tx, session);
      return looks.length > 0 && handing.has(session) ? null : looks.map(({ cause }) => cause);
    },
    /** Exo is resumed: those it has not begun are over, and no look that is kept from now on is taken for one of them. */
    giveUp: async (tx: Tx, session: SessionId): Promise<void> => {
      const endedAt = epochNow();
      // Whether Pi Roam has one that waits is not known here, so it counts as accepted until the worker says.
      for (const { cause, acceptedAt = endedAt } of await looksNotBegun(tx, session)) callOff(tx, session, cause, { end: "stopped", endedAt, acceptedAt });
    },
    /** What became of looks that were to be called back. Those that are `back` leave the report, as if never made. Gives what `began` does. */
    looksFound: async (tx: Tx, session: SessionId, { back, begun, over }: Readonly<Record<"back" | "begun" | "over", readonly CauseId[]>>): Promise<string | undefined> => {
      const looks = await looksToCallBack(tx, session);
      const of = (causes: readonly CauseId[]) => looks.filter(({ cause }) => causes.includes(cause));
      for (const { cause, endedAt = epochNow() } of [...of(back), ...of(over).filter(isGivenUp)]) callOff(tx, session, cause, { ...gone, endedAt });
      // How the turn of one that is not given up ended is told as ever.
      return began(tx, session, [...of(begun), ...of(over).filter((look) => !isGivenUp(look))].map(({ cause }) => cause));
    },
    /** Has the worker call back what is to be, and waits `LONGEST_ASKED` for it at most. Should the worker die over it, its next start does it first. */
    callBack: async (session: SessionId, ctx: Context): Promise<void> => {
      await Promise.race([callBack(runtime.value, session, BACKGROUND_CONTEXT).catch(() => undefined), sleep(LONGEST_ASKED, ctx)]);
    },
    /** Those of a turn's acts that are not over, in the order Exo got them. */
    openOf,
    /** Refuses what Exo does for an act that is over, in the save that would keep it: a turn whose worker died at every start may be taken up again after its act was told as failed and tried again. */
    stillOn: async (tx: Tx, session: SessionId, cause: CauseId): Promise<void> => {
      const row = await tx.get(rows, { session, cause });
      if (row && isOver(row)) throw invalid("args", "Nothing was changed: this turn is over. End it now, without any words.");
    },
    /** Exo changed the surface for this act, in the transaction that keeps the change. */
    drew: (tx: Tx, session: SessionId, cause: CauseId): void => {
      tx.update(rows, { session, cause }, { changed: true });
    },
    /** The turn that answers these acts is over; `answerTo` says what each was left with (turns.ts). An act that ended before stays as it ended. */
    over: async (tx: Tx, session: SessionId, { causes, how }: Pick<Over, "causes" | "how">, answerTo: (act: Dispatch) => Promise<"reply" | "words" | undefined>): Promise<void> => {
      const acts = await openOf(tx, session, causes);
      if (acts.length === 0) return;
      // Pi Roam runs the acts in their order, and the ends of turns that answered are told in it: an accepted act before this one is over, whatever was heard of it.
      const first = how === "ended" ? Math.min(...acts.map(({ place }) => place)) : 0;
      const left = (await listed(tx, session)).filter(({ waiting, endedAt, cause, place }) => !waiting && endedAt === undefined && place < first && !causes.includes(cause));
      if (left.length > 0) await end(tx, session, left, () => "broke");
      // Beside an act that was over, a turn that changed nothing may have been refused its changes: the person hears so and can try again.
      const isRefused = acts.length < causes.length && !acts.some(({ changed }) => changed);
      const restOf = ({ changed }: Dispatch): End => (how !== "ended" ? how : changed ? "done" : isRefused ? "broke" : "nothingToAdd");
      const ends = new Map<CauseId, End>();
      for (const act of acts) {
        const answer = await answerTo(act);
        ends.set(act.cause, answer === "words" ? "undelivered" : answer === "reply" && !(act.changed && how === "ended") ? "answered" : restOf(act));
      }
      // Exo was at this one, though its begin was never told.
      for (const { cause } of acts.filter(isGivenUp)) tx.update(rows, { session, cause }, { begun: true });
      await end(tx, session, acts, (act) => ends.get(act.cause) ?? restOf(act));
    },
    live: {
      acts: self.queries(
        rows,
        {
          map: ({ cause, kind, person, name, ref, thread, savedAt, begun, endedAt, end }): Reported => ({
            cause, kind, person, name, ref, savedAt, begun,
            ...(thread !== undefined && { thread }), ...(endedAt !== undefined && { endedAt }), ...(end !== undefined && { end }),
          }),
          reads: ["cause", "kind", "person", "name", "ref", "thread", "savedAt", "begun", "endedAt", "end"],
        },
        {
          listed: ({ session }: { session: SessionId }) =>
            query(Dispatches).where((row) => and(eq(row.session, session), eq(row.listed, true))).orderBy((row) => row.place, "asc"),
        },
      ),
    },
    /** Deletes every row of a session that is removed for good. Again, or with nothing there, it changes nothing. */
    forget: (tx: Tx, session: SessionId): void => {
      tx.deleteWhere(rows, (row) => eq(row.session, session));
    },
  };
}

/** A press the surface took: its line as the person's words, and as data the button and only the values it offers. */
interface Pressed {
  readonly text: string;
  readonly button: string;
  readonly label: string;
  readonly action: string;
  readonly values: Readonly<Record<string, unknown>>;
}
/** What Exo reads of a press: the person's words for it, then the button, its action and the values it offers as data. */
export const pressText = ({ text, button, label, action, values }: Pressed): string =>
  withData(text, "surface-press", { button, label, action, values });

interface PickedOption {
  readonly option: string;
  readonly label: string;
  readonly sends: unknown;
}
/** What Exo reads of a pick: the choice and what is picked in it now, and before, by their words; then the same as data, with the refs. */
export const pickText = (pick: { readonly choice: string; readonly label: string; readonly picked: readonly PickedOption[]; readonly before: readonly PickedOption[] }): string => {
  const said = (options: readonly PickedOption[]) => options.map(({ label }) => label).join(", ");
  return withData(`▸ ${pick.label}: ${said(pick.picked) || "(empty)"}${pick.before.length > 0 ? ` · before: ${said(pick.before)}` : ""}`, "surface-pick", pick);
};

const LONGEST_WAIT = 60_000;
/** Refusals of the input itself: asked again, Pi Roam says the same. */
const FOR_GOOD: ReadonlySet<string> = new Set(["invalid", "forbidden", "too_large"]);
/** How often an input may break the session's own code before the acts behind it go on without it. */
const BREAKS = 5;

/** Has Pi Roam accept the row, however often a reply is lost or the session cannot be reached, or says why it never will. `before`: whether it is behind a turn that broke, and the row with the acts that are over told in it. `handOver`: hands a look over, unless Exo is paused. `waitsForModel`: told when it begins to wait for one, and when that is over. */
async function passOn(
  runtime: Pick<ServerRuntime, "host">,
  row: Dispatch,
  before: () => Promise<{ readonly isBehind: boolean; readonly asked: Dispatch }>,
  areOver: (causes: readonly CauseId[]) => Promise<boolean>,
  stopIsDue: StopIsDue,
  handOver: (start: () => Promise<void>) => Promise<boolean>,
  waitsForModel: (waits: boolean) => Promise<void>,
  wakes: () => void,
  ctx: Context,
): Promise<Pick<Dispatch, "acceptedAt" | "dropped"> | "called back"> {
  let breaks = 0;
  const standsAt = () => runtime.host.root(async (root) => standingOf(row.session, await thingsIn(root), root), ctx);
  for (let wait = 1_000; ; wait = Math.min(wait * 2, LONGEST_WAIT)) {
    try {
      // While Pi Roam does not say, the act waits: only a real no drops it.
      const given = await runtime.host.root(async (root) => {
        const right = await root.get(Right, { session: row.session, person: row.person });
        const first = await until(right.given, (access) => access !== "no answer", root);
        if (first !== "no model") return first;
        try {
          await waitsForModel(true);
          return await until(right.given, (access) => access === "yes" || access === "no", root);
        } finally {
          // Given up by `unlessDying`, it is the next act's wait by now.
          if (ctx.abortSignal?.aborted !== true) await waitsForModel(false);
        }
      }, ctx);
      // Nobody may on a surface that is in Trash or archived: that is no right the person lost. One that Pi Roam does not know is no such.
      if (given === "no") return { dropped: (await standsAt())?.archived === true ? "notStarted" : "noAccess" };
      wakes(); // Not before: nobody without the right starts a worker.
      if (!(await stopped(runtime, row.session, stopIsDue, ctx))) {
        reportError("exosurface: an act starts no turn", "what Exo was at before the surface was deleted is not known to be stopped", ctx);
        return { dropped: "notStarted" };
      }
      const { isBehind, asked } = await before(); // Not sooner: the turn before it may break while it waits for a model.
      if (isBehind) await stopLeft(runtime, row.session, areOver, ctx);
      // Wakes the session's worker as the stop does, so it stays behind `wakes`, which counts its deaths.
      // A look has it up first, with nothing to take out: handed to a worker that is starting, it could not be called back for seconds.
      if (row.repeats !== undefined || row.kind === "edit") await takeBack(runtime, row.session, { cause: row.cause, acts: [...(row.repeats ?? [])] }, ctx);
      if (row.kind !== "edit") await start(runtime, asked, ctx);
      else if (!(await handOver(() => start(runtime, asked, ctx)))) {
        await callBack(runtime, row.session, ctx);
        return "called back";
      }
      return { acceptedAt: epochNow() };
    } catch (error) {
      if (ctx.abortSignal?.aborted) throw error; // The server stops, and the run goes on when it is back; or `unlessDying` gave up.
      if (isChordError(error) ? FOR_GOOD.has(error.code) : ++breaks === BREAKS) {
        // Deleted or archived while the act was on its way, Pi Roam takes nothing more there: no fault of anyone's.
        if (!(await standsAt().then(isAway, () => false))) reportError("exosurface: an act starts no turn", error, ctx);
        return { dropped: "notStarted" };
      }
    }
    await sleep(wait, ctx);
  }
}

/** Where the session stands; undefined: Pi Roam knows none such, as once it is deleted. */
async function standingOf(session: SessionId, things: Pick<Awaited<ReturnType<typeof thingsIn>>, "archivedOf">, root: Root): Promise<{ readonly archived: boolean } | undefined> {
  return (await things.archivedOf({ workspaces: [session] }, root))[0];
}
/** Whether the session is archived or deleted. */
const isAway = (place: { readonly archived: boolean } | undefined): boolean => place === undefined || place.archived;
type Root = Parameters<Parameters<ServerRuntime["host"]["root"]>[0]>[0];
const thingsIn = (root: Root) => root.get(Things, {});

/**
 * Waits until nothing of before a Delete can go on, so that what is sent next is no part of what is stopped; false when that is
 * not known after `LONGEST_HELD`, for whatever reason. The server's own rows say it, and no worker is asked while they have
 * nothing: one may be of an older build, or never get ready. With something there the worker is asked, which has it do so.
 */
async function stopped({ host }: Pick<ServerRuntime, "host">, session: SessionId, stopIsDue: StopIsDue, ctx: Context): Promise<boolean> {
  const { context, cancel } = withCancel(ctx);
  try {
    return await host.root(async (root) => {
      const mayBeDue = () => stopIsDue(session, root).catch(() => true);
      const done = async () => {
        let asked: Promise<void> | undefined;
        const over = () => { asked = undefined; };
        while (await mayBeDue()) {
          asked ??= root.get(ExoConversation, { session }).then((exo) => exo.free({}, root)).then(over, over);
          await sleep(LOOK_EVERY, root);
        }
        return true;
      };
      return Promise.race([done(), sleep(LONGEST_HELD, root).then(() => false)]);
    }, context);
  } finally {
    cancel();
  }
}

/** Takes the words this act asks again out of Exo's conversation, before they come with it. Again, it changes nothing. */
async function takeBack({ host }: Pick<ServerRuntime, "host">, session: SessionId, again: { cause: CauseId; acts: Repeated[] }, context: Context): Promise<void> {
  await host.root(async (root) => { await (await root.get(ExoConversation, { session })).askedAgain(again, root); }, context);
}

/** Has the session's worker call back the looks that are to be (looks-back.ts). */
async function callBack({ host }: Pick<ServerRuntime, "host">, session: SessionId, context: Context): Promise<void> {
  await host.root(async (root) => { await (await root.get(ExoConversation, { session })).looksBack({}, root); }, context);
}

/** What Exo is told of the acts in its turn that were told as failed before it got them. */
const OVER = "These acts are over: the person was told that they failed. Do nothing for them, even where they stand in this turn. Answer only the others.";

/** Asks the session for the act's one turn, as the person who made it; a finished change is no message of theirs, so the plugin sends it. Asked again with the same row, it starts no other. */
async function start(
  { host }: Pick<ServerRuntime, "host">,
  { session, cause, kind, person, name, ref, thread, about, text: words }: Dispatch,
  context: Context,
): Promise<void> {
  // `act` is what a change of Exo's names it by. A press's words name its button already, and a finished change's its blocks.
  const text = withData(words, "surface-act", kind === "press" || kind === "edit" ? { act: cause, kind } : { act: cause, kind, ref, thread, about });
  await host.root(async (root) => {
    const control = await root.get(SessionControl, { session });
    const entry = { kind: ActEntry.kind, data: { cause } satisfies Static<typeof ActData> };
    const author = kind === "edit" ? ({ kind: "plugin", plugin: surfacesPlugin.name, name: "Exosurface" } as const) : ({ kind: "person", person, name } as const);
    await control.send({ text, author, entry, requestId: cause, whenBusy: "steer" }, root);
  }, context);
}

/**
 * Stops the turn a dead worker left, before Pi Roam goes on with it: one that answers only acts told as over. Asked anew at
 * each try, since another may be under way by then: this act's own, or one that a person started, which may hold such acts too.
 */
async function stopLeft({ host }: Pick<ServerRuntime, "host">, session: SessionId, areOver: (causes: readonly CauseId[]) => Promise<boolean>, ctx: Context): Promise<void> {
  await host.root(async (root) => {
    const control = await root.get(SessionControl, { session });
    const { causes } = await (await root.get(ExoConversation, { session })).underWay({}, root);
    if (causes.length > 0 && (await areOver(causes))) await control.stop({}, root);
  }, ctx);
}

/** How often one turn's worker is started again. The last start stops the turn. */
const STARTS = 3;
/** How often the deaths counted so far are looked at. It decides how soon they tell, not how many are seen (`deathsOf`). */
const LOOK_EVERY = 250;
const ASK_EVERY = 1_000;
const SETTLES = 20;
/** How long a held worker may be gone in one go before the session is let go: Pi Roam lets one that died often rest up to 10 min, and never starts one again whose start threw. */
const LONGEST_GONE = 90_000;
/** How long an act waits for what is of before a Delete to be stopped. */
const LONGEST_HELD = 90_000;
/** How long Pause and Resume wait for the looks of before to be called back. */
const LONGEST_ASKED = 1_000;

/**
 * Counts the deaths of the session's worker until `ctx` ends, by a hold: Pi Roam starts a held worker again, and each death
 * fails the hold, however short the life was. One that is dead as the count begins counts as one. A hold fails too when the
 * worker is stopped until someone asks for it again, so the runner says whether it died; and it fails anew, with no start in
 * between, when another hold is taken on a dead worker. `isGone`: none lived for `LONGEST_GONE`, whatever the reason.
 */
function deathsOf({ host, runner }: Pick<ServerRuntime, "host" | "runner">, session: SessionId, ctx: Context): { count: () => number; isGone: () => boolean } {
  ctx.abortSignal?.throwIfAborted();
  let deaths = 0;
  let wasFailed = false;
  let goneSince: number | undefined;
  const held = host.hold(SessionControl, { session }, ctx);
  ctx.abortSignal?.addEventListener("abort", () => { held.release(); }, { once: true }); // Nothing else ends a hold.
  /** The hold may fail just before the runner sees the worker's end, which it then tells for 1 s at least. */
  const isDead = async () => {
    for (let left = 50; left > 0; left -= 1) {
      if ((await runner(ctx))?.state()[session]?.status === "failed") return true;
      await sleep(10, ctx);
    }
    return false;
  };
  const count = async ({ kind }: typeof held.state.value) => {
    const isNew = kind === "failed" && !wasFailed;
    wasFailed = kind === "failed";
    if (wasFailed) goneSince ??= performance.now();
    else if (kind === "live") goneSince = undefined;
    if (isNew && (await isDead().catch(() => false))) deaths += 1;
  };
  void (async () => {
    const states = await held.state.watch(ctx);
    await count(states.value);
    states.start(async (call) => { if (call.kind === "value") await count(call.value); });
  })().catch(() => undefined); // Only when `ctx` ended.
  return { count: () => deaths, isGone: () => goneSince !== undefined && performance.now() - goneSince > LONGEST_GONE };
}

/** Whether an act on its way was called back: `landing` is one that may still get to Pi Roam, which is waited for. */
type CalledBack = "no" | "landing" | "yes";

/** Passes an act on, until it is `calledBack`, and gives up at the fourth death of the session's worker since it `wakes` it, or once that is gone for too long, as in one turn that is let go: held, it would be started again for ever. `rests`: until when the act only waits for a person, and nothing looks by the clock. */
async function unlessDying(
  runtime: Pick<ServerRuntime, "host" | "runner">,
  session: SessionId,
  pass: (ctx: Context, wakes: () => void) => ReturnType<typeof passOn>,
  calledBack: () => Promise<CalledBack>,
  rests: () => Promise<undefined> | undefined,
  ctx: Context,
): Promise<Awaited<ReturnType<typeof passOn>> | "called back"> {
  const { context, cancel } = withCancel(ctx);
  let deaths: ReturnType<typeof deathsOf> | undefined;
  const dying = async (): ReturnType<typeof unlessDying> => {
    let known = 0;
    while (!deaths?.isGone() && (deaths?.count() ?? 0) <= STARTS) {
      await sleep(LOOK_EVERY, context);
      const rest = rests(); // Before the look: what calls it back after that ends the rest.
      const isBack = await calledBack();
      if (isBack === "no") known = deaths?.count() ?? 0;
      // The worker it was sent to is dead: that one has it or never will, and no other is to get it.
      else if (isBack === "yes" || (deaths?.count() ?? 0) > known) return "called back";
      await rest;
      context.abortSignal?.throwIfAborted();
    }
    return { dropped: "notStarted" };
  };
  try {
    return await Promise.race([pass(context, () => { deaths ??= deathsOf(runtime, session, context); }), dying()]);
  } finally {
    cancel();
  }
}

/** What `watch` needs of the rows. */
interface Acts {
  /** The first accepted act without an end: one of the turn under way, another once that turn ended. */
  first(): Promise<CauseId | undefined>;
  /** The acts of the turn under way failed: gives them. */
  broke(): Promise<CauseId[]>;
  /** The first accepted act that Exo has not begun. */
  next(): Promise<CauseId | undefined>;
  /** Every accepted act without an end failed: nothing goes on with them. */
  letGo(): Promise<void>;
  /** Whether a look is to be called back. */
  isToCallBack(): Promise<boolean>;
}

/**
 * Holds the session's worker until Exo has nothing under way. Pi Roam starts a held worker again when it dies, and the turn
 * goes on; one that nobody holds stays dead, its turn "working" for good. A worker that dies at every start is not tried for
 * ever: its turn's acts are told as failed, the last start stops that turn, one without any act too, and no other, and Exo goes on with the acts behind it, or is at one sent since. When that
 * start dies too, or no worker lived for too long (`LONGEST_GONE`), the session is let go: the acts behind are told as failed as well, though Pi Roam still has them. An act
 * kept after that tells Exo that they are over, and stops the turn first unless someone's own words are in it (`stopLeft`). One that
 * was on its way already may do neither: it waits behind the old turn if that is taken up again, and only a change that names
 * an act that is over is refused (`stillOn`), not one Exo makes for it under another act's name.
 * A session that is archived or deleted is let go at once: taken back, its turn goes on once a page opens the surface (`goOn`).
 * A call that waits for a person's yes counts as work, so its worker stays up. The count begins anew with each turn, and after
 * a stop of the server. Each death counts, however soon after the start (`deathsOf`). One that dies before Pi Roam accepted
 * the act is not counted here but by `unlessDying`.
 */
function watch(runtime: Pick<ServerRuntime, "host" | "runner">, session: SessionId, acts: Acts, ctx: Context): Promise<{ looked: EpochMs }> {
  return runtime.host.root(async (root) => {
    const began = epochNow();
    const things = await thingsIn(root);
    const hold = () => root.get(SessionControl, { session });
    let control: Awaited<ReturnType<typeof hold>> | undefined;
    const talk = () => root.get(ExoConversation, { session });
    let conversation: Awaited<ReturnType<typeof talk>> | undefined;
    let died = 0;
    let diedAt: CauseId | undefined;
    let failed: readonly CauseId[] = [];
    let atRest: EpochMs | undefined;
    let wentOn: CauseId | undefined;
    /** Has Exo go on with the acts it has not begun, once for each that is first; answers whether it is at something then. */
    const goOn = async (): Promise<boolean> => {
      const next = await acts.next();
      if (next === undefined || next === wentOn) return false; // Asked twice for one, Pi Roam starts nothing.
      conversation ??= await talk();
      const { did } = await conversation.goOn({ next }, root);
      if (did === "asked") wentOn = next;
      return did !== "nothing";
    };
    const ask = async () => {
      const looked = epochNow();
      if (await acts.isToCallBack()) await callBack(runtime, session, root);
      control ??= await hold();
      if (died === STARTS) {
        // That turn alone: an act that came since may have stopped it by itself (`stopLeft`) and be in its own by now.
        conversation ??= await talk();
        await conversation.endTurnOf({ causes: [...failed] }, root);
        if ((await goOn()) || (await acts.first()) !== undefined) {
          died = 0;
          return;
        }
      } else if ((await control.answer({}, root)).state !== "idle") {
        await sleep(ASK_EVERY, root);
        return;
      } else if ((await acts.first()) !== undefined) {
        // An end still to come, or one nobody heard: the turn broke as the server closed, or its worker died with it untold.
        conversation ??= await talk();
        const told = await conversation.tellBroken({}, root).catch((error: unknown) => {
          if (!isChordError(error) || !FOR_GOOD.has(error.code)) throw error;
          reportError("exosurface: the end of a turn was not told", error, root);
          return { kept: true, broke: false };
        });
        // A turn that a person stopped keeps what waits behind it until somebody asks for more.
        if (!told.kept || (told.broke && (await goOn()))) {
          await sleep(ASK_EVERY, root);
          return;
        }
      }
      atRest = looked;
    };
    let asking = false;
    let deaths: ReturnType<typeof deathsOf> | undefined;
    let counted = 0;
    for (;;) {
      const isDead = (await runtime.runner(root))?.state()[session]?.status === "failed";
      for (const all = deaths?.count() ?? 0; counted < all; counted += 1) {
        const act = died < STARTS ? await acts.first() : diedAt; // From the last start on, its acts have their end.
        const count = act === diedAt ? died + 1 : 1;
        if (count === STARTS) failed = [...failed, ...(await acts.broke())]; // Before `died` says so: `ask` may be under way.
        died = count;
        diedAt = act;
      }
      if (atRest !== undefined) return { looked: atRest };
      if (died > STARTS || deaths?.isGone()) {
        await acts.letGo();
        return { looked: began }; // So an act that was accepted by then but not yet saved as accepted is watched anew.
      }
      // Pi Roam refuses a held session that is archived and starts its worker anew each time; to a deleted one it answers nothing.
      if (isAway(await standingOf(session, things, root))) return { looked: epochNow() };
      deaths ??= deathsOf(runtime, session, root);
      if (!isDead && !asking) {
        asking = true;
        // A question waits for a worker that lives, over any that die meanwhile, so the looks go on beside it.
        void ask().catch(() => undefined).finally(() => { asking = false; }); // Refused: it is asked again.
      }
      await sleep(LOOK_EVERY, root);
    }
  }, ctx);
}
