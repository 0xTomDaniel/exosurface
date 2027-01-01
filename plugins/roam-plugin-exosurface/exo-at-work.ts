// What Exo is at beside the acts: whether it works in a turn that no act began, and which helpers it has. It is in the rows that Pi
// Roam keeps of the session's agent: read here, as the server, for report.ts, so that a page gets no more of them than `AtWork` has: no
// failure's own words, no folder, no name that is no plain words. `followAgent` looks at every change; each rule it goes by is a
// function of its own above it.
import { awaitWithContext, epochNow, idOf, NO_TIME, type SessionId, ThingsList, until } from "@earendil-works/pi-roam/v1";
import { AgentKind, type ConversationInfo } from "@earendil-works/pi-roam/v1/sessions";
import type { Helpers } from "./contract.ts";
import type { Reported } from "./dispatch.ts";
import { mayShow } from "./plain-words.ts";
import type { ServerCtx } from "./server-host.ts";

export interface AtWork {
  /** It works in a turn that no act is taken in, or is about to: a helper has ended, and its report begins one. */
  readonly works: boolean;
  /** Those at work and those that failed beside them, as Pi Roam has them: the newest first. */
  readonly helpers: Helpers;
}

/** So long the server may take to hear that an act of a turn began, or that its turn is over: until then the turn is that act's. A time, since Pi Roam's rows do not say which acts are in a turn. */
const HEARS_MS = 1_000;
/** The longest that a helper's report is waited for. The sign is Exo's conversation, which moves on with it; the time is for a helper that reports to nobody, as one that a person wrote to in its chat. */
const REPORTS_MS = 30_000;
/** So long the session may be without a worker, as while that starts anew, before what it last said counts for nothing, and how often that is looked at. A time, since Pi Roam does not say whether a worker that is gone comes back. */
const [GONE_MS, LOOKS_MS] = [10_000, 2_000];
/** Helpers that are sent together begin within so long of one another. Only for a report opened while they work: from then on it is seen who works beside whom. */
const TOGETHER_MS = 10_000;

/** What a person reads of a helper that failed, by Pi Roam's code for how it broke. What came with that code is never shown: it may hold anything. */
const HELPER_SAYS: Readonly<Record<string, string>> = {
  model_error: "Its model did not work.",
  no_model: "It had no model to work with.",
  overflow: "It had more to read than its model can take.",
  restart_limit: "Pi Roam stopped too often while it worked.",
};
const HELPER_BROKE = "It stopped before it finished.";

/** Helpers by their conversations. */
type Those = ReadonlySet<string>;
const NONE: Those = new Set();
const those = (helpers: readonly ConversationInfo[]): Those => new Set(helpers.map(({ conversation }) => conversation));

export const isTaken = ({ begun, end }: Reported): boolean => begun && end === undefined;
const isAtWork = ({ run, lastActivityAt }: ConversationInfo): boolean => run.kind === "busy" || (run.kind === "idle" && lastActivityAt === NO_TIME); // The second: it starts.
const hasFailed = ({ run }: ConversationInfo): boolean => run.kind === "failed";

/** From when on a turn that began at `startedAt` counts as one without an act; Infinity: while an act is taken in it. */
function beginsAt(startedAt: number, acts: readonly Reported[]): number {
  if (acts.some(isTaken)) return Infinity;
  const mayBeItsOwn = acts.some(({ end, savedAt }) => end === undefined && savedAt <= startedAt);
  const lastEnd = Math.max(0, ...acts.map(({ endedAt = 0 }) => endedAt));
  return Math.max(mayBeItsOwn ? startedAt + HEARS_MS : 0, lastEnd >= startedAt ? lastEnd + HEARS_MS : 0);
}

/** Who failed before those now at work, or the ones they joined, began, when the report opens: by Pi Roam's times. */
function oldAtFirst(helpers: readonly ConversationInfo[], now: number): Those {
  const began = Math.min(now, ...helpers.flatMap(({ run }) => (run.kind === "busy" && run.work !== undefined ? [run.work.startedAt] : [])));
  return those(helpers.filter((one) => hasFailed(one) && one.lastActivityAt < began - TOGETHER_MS));
}
/** The same from then on, by what was seen: `before` were at work at the last look. */
function oldFrom(old: Those, before: Those, atWork: Those, helpers: readonly ConversationInfo[]): Those {
  const isNewRound = before.size === 0 && atWork.size > 0;
  // One of before that is sent on works beside the others again.
  return isNewRound ? those(helpers.filter(hasFailed)) : new Set([...old].filter((one) => !atWork.has(one)));
}

/** A helper's report that Exo has yet to get: when the helper ended, and how far Exo's conversation was then. */
interface Due { readonly at: number; readonly from: number }
/** Whether `due` is here: its turn shows, or was over before that was seen. */
const hasCome = (due: Due, turn: { readonly isOn: boolean; readonly shows: boolean }, movedOnAt: number): boolean => (turn.isOn ? turn.shows : movedOnAt > due.from);

/** A hyphen or an underscore in a helper's name joins plain words, as in "check-prices-2"; then it is read as those words. */
function nameShown(name: string): string | null {
  const plain = /^\p{L}+(?:[-_ ](?:\p{L}+|\d{1,3}))*$/u.test(name) ? name.replaceAll(/[-_]/g, " ") : name;
  return mayShow(plain) ? plain : null;
}
/** What a page gets of them. */
const shownOf = (helpers: readonly (ConversationInfo & { readonly name: string })[], atWork: Those, old: Those): Helpers =>
  helpers.flatMap(({ conversation, name, run }) => {
    if (run.kind === "failed") return old.has(conversation) ? [] : [{ name: nameShown(name), failed: HELPER_SAYS[run.reason] ?? HELPER_BROKE }];
    return atWork.has(conversation) ? [{ name: nameShown(name) }] : [];
  });

/** The rows of the session's agent, as they are now. */
async function rowsOf(session: SessionId, ctx: ServerCtx, wake: () => void) {
  const { list } = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
  const [row] = (await until(list, ({ rows }) => rows.length > 0, ctx)).rows;
  const thing = row && idOf(AgentKind, row);
  if (thing === undefined) throw new Error("exosurface: the session has no agent");
  const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
  const [main, conversations, subagents] = [await agent.main.watch(ctx), await agent.conversations.watch(ctx), await agent.subagents.watch(ctx)];
  for (const one of [main, conversations, subagents]) one.start(() => { wake(); return Promise.resolve(); });
  return { exo: () => conversations.value.rows.find(({ conversation }) => conversation === main.value), helpers: () => subagents.value.rows };
}

/** Whether Exo's last turn on the surface failed, as Pi Roam's rows here have it: its worker is not asked. */
export const lastTurnFailed = async (session: SessionId, ctx: ServerCtx): Promise<boolean> => (await rowsOf(session, ctx, () => undefined)).exo()?.run.kind === "failed";

/** Tells `publish` what Exo is at, at every change, until `ctx` ends. `isUp`: whether the session has a worker. */
export async function followAgent(session: SessionId, ctx: ServerCtx, isUp: () => Promise<boolean>, acts: { value: () => readonly Reported[]; onChange: (wake: () => void) => void }, publish: (now: AtWork) => void): Promise<never> {
  let changed = Promise.withResolvers<undefined>();
  const wake = () => { changed.resolve(undefined); };
  const rows = await rowsOf(session, ctx, wake);
  acts.onChange(wake);
  let before: Those | undefined;
  let old = NONE;
  let due: Due | undefined;
  let upAt: number = epochNow();
  for (;;) {
    changed = Promise.withResolvers();
    const now = epochNow();
    const [exo, helpers] = [rows.exo(), rows.helpers()];
    const isBusy = exo?.run.kind === "busy", movedOnAt = exo?.lastActivityAt ?? 0;
    const begins = exo?.run.kind === "busy" ? beginsAt(exo.run.work?.startedAt ?? 0, acts.value()) : Infinity;
    const atWork = those(helpers.filter(isAtWork));
    old = before === undefined ? oldAtFirst(helpers, now) : oldFrom(old, before, atWork, helpers);

    const hasEnded = [...before ?? []].some((one) => !atWork.has(one));
    before = atWork;
    // To a turn that goes on already a report is no new one.
    if (hasEnded && !isBusy) due = { at: now, from: movedOnAt };
    // Waited for in vain it is let go too: one that comes later still shows, as the turn it begins.
    else if (due !== undefined && (now >= due.at + REPORTS_MS || hasCome(due, { isOn: isBusy, shows: now >= begins || acts.value().some(isTaken) }, movedOnAt))) due = undefined;
    const waitsUntil = due === undefined ? 0 : due.at + REPORTS_MS;

    const isAtRest = !isBusy && atWork.size === 0 && due === undefined;
    if (isAtRest || (await isUp())) upAt = now;
    const isGone = now - upAt > GONE_MS;
    publish({ works: !isGone && (now >= begins || now < waitsUntil), helpers: shownOf(helpers, isGone ? NONE : atWork, old) });

    // Looked at again at the next change, or when one of the times above is over.
    const next = Math.min(...[begins, waitsUntil, isAtRest ? Infinity : now + LOOKS_MS].filter((time) => time > now));
    const timer = next < Infinity ? setTimeout(wake, next - now) : undefined;
    try {
      await awaitWithContext(changed.promise, ctx);
    } finally {
      clearTimeout(timer);
    }
  }
}
