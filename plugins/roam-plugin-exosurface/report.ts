// What becomes of each act on a surface, served live to whoever may read it (editor/exo-on-surface.ts has the form and its rules).
// It is made of saved rows alone, so it is the same after a reload or a restart. Whether Exo works in a turn that no act began, and
// which helpers it has, is in the rows that Pi Roam keeps of the session's agent: read here, as the server, so that a page gets no
// more of them than stands in the report: no failure's own words, no folder, no name that is no plain words.
import { allow, awaitWithContext, bool, deny, epochNow, idOf, NO_TIME, SessionId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, type ConversationInfo } from "@earendil-works/pi-roam/v1/sessions";
import { letIn } from "./access.ts";
import { type Ended, Helpers, type Report, SurfaceReport } from "./contract.ts";
import type { ExoPlace } from "./exo-cursor.ts";
import { type Failed, isFailed, isGivenUp, type Reported } from "./dispatch.ts";
import { mayShow } from "./plain-words.ts";
import { surfacesPlugin } from "./plugin.ts";
import { endingAfter, type ServerCtx, type ServerHost } from "./server-host.ts";
import { StoreObject } from "./surface-store.ts";

/** What a person reads of an act that failed: that Exo did not get to it, why, and what they can do. */
export const SAYS: Readonly<Record<Failed, string>> = {
  noAccess: "Exo did not get this: you no longer have the right to change this surface. Ask someone who manages it for that right, then try again.",
  notStarted: "Exo did not get this: Pi Roam did not take it. Try again.",
  broke: "Exo stopped before it finished. What it already changed is still here. Try again.",
  undelivered: "Exo answered, but its answer is not on the surface.",
};

/** The same of a helper of Exo's, by Pi Roam's code for how it broke. What came with that code is never shown: it may hold anything. */
const HELPER_SAYS: Readonly<Record<string, string>> = {
  model_error: "Its model did not work.",
  no_model: "It had no model to work with.",
  overflow: "It had more to read than its model can take.",
  restart_limit: "Pi Roam stopped too often while it worked.",
};
const HELPER_BROKE = "It stopped before it finished.";

const at = (time: number): string => new Date(time).toISOString();

function stateOf({ begun, end }: Reported): Report["causes"][number]["state"] {
  if (end === undefined) return begun ? "taken" : "saved";
  if (!isFailed(end)) return end;
  return { failed: end === "noAccess" ? "notStarted" : end, say: SAYS[end] };
}

const isTaken = ({ begun, end }: Reported): boolean => begun && end === undefined;

/** The report from the listed acts and the words that are not on the surface. */
function reportOf(acts: readonly Reported[], left: readonly Ended[], paused: boolean, place: ExoPlace | undefined, own: AtWork): Report {
  const texts = new Map(left.flatMap(({ causes, text }) => causes.map((cause) => [cause, text] as const)));
  return {
    working: own.works || acts.some(isTaken),
    paused,
    ...(own.helpers.length > 0 && { helpers: [...own.helpers] }),
    at: place === undefined ? null : { ref: place.ref, doing: place.doing, since: at(place.at) },
    causes: acts.map((act) => {
      const { cause, kind, person, name, ref, thread, savedAt, endedAt } = act;
      return {
        cause, kind, author: { kind: "person", person, name }, ref, saved: at(savedAt), state: stateOf(act),
        ...(thread !== undefined && { thread }), ...(endedAt !== undefined && { ended: at(endedAt) }),
      };
    }),
    undelivered: acts.flatMap(({ cause, end }) => {
      const text = end === "undelivered" ? texts.get(cause) : undefined;
      return text === undefined ? [] : [{ cause, text }];
    }),
  };
}

/** More acts than a surface has open or failed at once. */
const MANY = 1_000;

/** What Exo is at beside the acts. */
interface AtWork {
  /** It works in a turn that no act is taken in, or is about to: a helper has ended, and its report begins one. */
  readonly works: boolean;
  /** Those at work and those that failed beside them, as Pi Roam has them: the newest first. */
  readonly helpers: Helpers;
}
/** One for all who have the report of a surface open. */
const ExoAtWork = surfacesPlugin.local("exo-at-work", { version: 1, params: { session: SessionId }, members: { works: bool(), helpers: Helpers } });

/** So long the server may take to hear that an act of a turn began, or that its turn is over: until then the turn is that act's. A time, since Pi Roam's rows do not say which acts are in a turn. */
const HEARS_MS = 1_000;
/** The longest that a helper's report is waited for. The sign is Exo's conversation, which moves on with it; the time is for a helper that reports to nobody, as one that a person wrote to in its chat. */
const REPORTS_MS = 30_000;
/** So long the session may be without a worker, as while that starts anew, before what it last said counts for nothing, and how often that is looked at. A time, since Pi Roam does not say whether a worker that is gone comes back. */
const [GONE_MS, LOOKS_MS] = [10_000, 2_000];
/** Helpers that are sent together begin within so long of one another. Only for a report opened while they work: from then on it is seen who works beside whom. */
const TOGETHER_MS = 10_000;

/** A hyphen or an underscore in a helper's name joins plain words, as in "check-prices-2"; then it is read as those words. */
function nameShown(name: string): string | null {
  const plain = /^\p{L}+(?:[-_ ](?:\p{L}+|\d{1,3}))*$/u.test(name) ? name.replaceAll(/[-_]/g, " ") : name;
  return mayShow(plain) ? plain : null;
}

const isAtWork = ({ run, lastActivityAt }: ConversationInfo): boolean => run.kind === "busy" || (run.kind === "idle" && lastActivityAt === NO_TIME); // The second: it starts.

/** Tells `publish` what Exo is at, at every change, until `ctx` ends. */
async function followAgent(session: SessionId, ctx: ServerCtx, isUp: () => Promise<boolean>, acts: { value: () => readonly Reported[]; onChange: (wake: () => void) => void }, publish: (now: AtWork) => void): Promise<never> {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
  const thing = row && idOf(AgentKind, row);
  if (thing === undefined) throw new Error("exosurface: the session has no agent");
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
  let changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); return Promise.resolve(); };
  const [main, conversations, subagents] = [await agent.main.watch(ctx), await agent.conversations.watch(ctx), await agent.subagents.watch(ctx)];
  main.start(wake);
  conversations.start(wake);
  subagents.start(wake);
  acts.onChange(() => { void wake(); });
  let before: ReadonlySet<string> | undefined;
  /** Those that had failed before the helpers now at work, or the ones they joined, began. */
  let old: ReadonlySet<string> = new Set();
  /** The report of a helper that Exo waits for: when it ended, and how far Exo's conversation was then. */
  let due: { readonly at: number; readonly from: number } | undefined;
  let upAt: number = epochNow();
  for (;;) {
    changed = Promise.withResolvers();
    const now = epochNow();
    const own = conversations.value.rows.find(({ conversation }) => conversation === main.value), run = own?.run;
    const helpers = subagents.value.rows;
    const atWork = new Set<string>(helpers.filter(isAtWork).map(({ conversation }) => conversation));
    const failed = helpers.filter((one) => one.run.kind === "failed");
    if (before === undefined) {
      const began = Math.min(now, ...helpers.flatMap(({ run: its }) => (its.kind === "busy" && its.work !== undefined ? [its.work.startedAt] : [])));
      old = new Set(failed.filter(({ lastActivityAt }) => lastActivityAt < began - TOGETHER_MS).map(({ conversation }) => conversation));
    } else if (before.size === 0 && atWork.size > 0) old = new Set(failed.map(({ conversation }) => conversation));
    // One of before that is sent on works beside the others again.
    else old = new Set([...old].filter((one) => !atWork.has(one)));
    const isBusy = run?.kind === "busy", from = own?.lastActivityAt ?? 0;
    const begins = isBusy ? beginsAt(run.work?.startedAt ?? 0, acts.value()) : Infinity;
    // To a turn that goes on already a report is no new one.
    if (!isBusy && [...before ?? []].some((one) => !atWork.has(one))) due = { at: now, from };
    // It is here once its turn shows, or was over before that was seen.
    else if (due !== undefined && (isBusy ? now >= begins || acts.value().some(isTaken) : from > due.from)) due = undefined;
    before = atWork;
    if ((!isBusy && atWork.size === 0 && due === undefined) || (await isUp())) upAt = now;
    const isGone = now - upAt > GONE_MS;
    const waitsUntil = due === undefined ? 0 : due.at + REPORTS_MS;
    publish({
      works: !isGone && (now >= begins || now < waitsUntil),
      helpers: helpers.flatMap((one) => {
        const name = nameShown(one.name);
        if (one.run.kind === "failed") return old.has(one.conversation) ? [] : [{ name, failed: HELPER_SAYS[one.run.reason] ?? HELPER_BROKE }];
        return !isGone && atWork.has(one.conversation) ? [{ name }] : [];
      }),
    });
    const next = [begins, waitsUntil, isBusy || atWork.size > 0 || due !== undefined ? now + LOOKS_MS : Infinity].filter((time) => time > now && time < Infinity);
    const timer = next.length > 0 ? setTimeout(() => { void wake(); }, Math.min(...next) - now) : undefined;
    try {
      await awaitWithContext(changed.promise, ctx);
    } finally {
      clearTimeout(timer);
    }
  }
}
/** From when on a turn that began at `startedAt` counts as one without an act; Infinity: while an act is taken in it. */
function beginsAt(startedAt: number, acts: readonly Reported[]): number {
  if (acts.some(isTaken)) return Infinity;
  const mayBeItsOwn = acts.some(({ end, savedAt }) => end === undefined && savedAt <= startedAt);
  const lastEnd = Math.max(0, ...acts.map(({ endedAt = 0 }) => endedAt));
  return Math.max(mayBeItsOwn ? startedAt + HEARS_MS : 0, lastEnd >= startedAt ? lastEnd + HEARS_MS : 0);
}

function serveAtWork(host: ServerHost): void {
  host.serve(ExoAtWork, ({ session }, self) => {
    const runtime = self.registry(ServerRuntime);
    const listed = self.liveQuery(self.get(StoreObject, {}).acts.listed, { session }, { first: MANY });
    const now = self.writable<AtWork>({ works: false, helpers: [] });
    let wake: () => void = () => undefined;
    self.on(listed, () => { wake(); });
    const isUp = async (ctx: ServerCtx) => (await runtime.value.runner(ctx))?.state()[session]?.status === "running";
    self.onLive((ctx) => endingAfter(ctx, (own) => runtime.value.host.root((server) => followAgent(session, server, () => isUp(server),
      { value: () => listed.value.rows.filter((act) => !isGivenUp(act)), onChange: (tell) => { wake = tell; } },
      (next) => { if (JSON.stringify(next) !== JSON.stringify(now.value)) now.set(next); }), own)));
    return { works: self.derive([now], ([{ works }]) => works), helpers: self.derive([now], ([{ helpers }]) => [...helpers]) };
  });
}

export function serveReport(host: ServerHost): void {
  serveAtWork(host);
  host.serve(
    SurfaceReport,
    ({ session }, _caller, _admitted, self) => {
      const { acts, exoCursors, pauses, undelivered } = self.get(StoreObject, {});
      const listed = self.liveQuery(acts.listed, { session }, { first: MANY });
      const left = self.liveQuery(undelivered.ofSession, { session }, { first: MANY });
      const paused = self.liveQuery(pauses.of, { session }, { first: 1 });
      const place = self.liveQuery(exoCursors.of, { session }, { first: 1 });
      const own = self.get(ExoAtWork, { session });
      return { exo: self.derive([listed, left, paused, place, own.works, own.helpers], ([{ rows }, words, pause, cursor, works, helpers]) =>
        reportOf(rows.filter((act) => !isGivenUp(act)), words.rows, pause.rows[0]?.paused === true, cursor.rows[0], { works, helpers })) };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}
