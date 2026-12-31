// Which archived sessions Pi Roam lets one person restore, live, place by place. It is Pi Roam's own answer to that very
// person, and both of its halves: Restore takes Move on the place a session comes back to, and what may be restored there is
// what their own archive list of that place shows. No answer is told as "silent", never as a yes or a no.
import { ArchivedList, type Context, type EpochMs, isChordError, type PersonId, type SessionId, sessionOf, sleep, until, type Watchable, withCancel, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { callerKey, Gives, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { ServerCtx } from "../../server-host.ts";

/** What the person may restore into one place: each session by the stamp of its archive. */
type Answer = ReadonlyMap<SessionId, EpochMs> | "silent";
/** By place; one that is not there has not been answered yet. */
export type Answers = ReadonlyMap<WorkspaceId, Answer>;

const NOTHING: Answer = new Map();
/** How long an answer may take before the person is told that there is none; it is waited for all the same. */
const SILENT_MS = 2_000;
/** How soon a place is asked again after an error: twice as long each time, up to `LONGEST_MS`. */
const AGAIN_MS = 500;
const LONGEST_MS = 60_000;

interface Asking {
  readonly host: Pick<ServerRuntime["host"], "root">;
  readonly person: PersonId;
}

/** Queries of deletions, read here for their places alone. */
type Deletions = readonly Watchable<{ readonly rows: readonly { readonly place: WorkspaceId }[] }>[];

/** Follows the places of `deletions` for the person until `ctx` ends, and tells `publish` all answers at each change; resolves once each place that was there at first has one. */
export async function followRestorable(asking: Asking, deletions: Deletions, ctx: Context, publish: (answers: Answers) => void): Promise<void> {
  const answers = new Map<WorkspaceId, Answer>();
  const ends = new Map<WorkspaceId, () => void>();
  const follow = (): readonly Promise<void>[] => {
    const now = [...new Set(deletions.flatMap(({ value }) => value.rows.map(({ place }) => place)))];
    for (const [place, end] of ends)
      if (!now.includes(place)) {
        end();
        ends.delete(place);
        answers.delete(place);
      }
    return now.filter((place) => !ends.has(place)).map((place) => {
      const { context, cancel } = withCancel(ctx);
      const first = Promise.withResolvers<undefined>();
      ends.set(place, () => { cancel(); first.resolve(undefined); });
      const tell = (answer: Answer) => {
        if (context.abortSignal?.aborted === true) return;
        answers.set(place, answer);
        publish(new Map(answers));
        first.resolve(undefined);
      };
      // It ends with its context alone.
      followPlace(asking, place, context, tell).catch(() => { first.resolve(undefined); });
      return first.promise;
    });
  };
  const watches = await Promise.all(deletions.map((some) => some.watch(ctx)));
  const first = follow();
  for (const watch of watches) watch.start(() => { void follow(); return Promise.resolve(); });
  await Promise.all(first);
}

async function followPlace({ host, person }: Asking, place: WorkspaceId, ctx: Context, tell: (answer: Answer) => void): Promise<never> {
  const principal = { kind: "person", person, name: "" } as const;
  for (let wait = AGAIN_MS; ; wait = Math.min(2 * wait, LONGEST_MS)) {
    const { context, cancel } = withCancel(ctx);
    const slow = setTimeout(() => { tell("silent"); }, SILENT_MS);
    const told = (answer: Answer) => {
      clearTimeout(slow);
      wait = AGAIN_MS;
      tell(answer);
    };
    try {
      await host.root(async (asServer) => {
        // Asked for as the server, it is told at every change, also of a person who has nothing there yet.
        const { answers } = await asServer.get(Gives, { workspace: place, callerKey: callerKey(principal) });
        const mayMove = (given: typeof answers.value) => given[place]?.ticks.includes("move") === true;
        for (;;) {
          if (!mayMove(answers.value)) told(NOTHING);
          await until(answers, mayMove, asServer);
          const having = withCancel(context);
          try {
            await Promise.race([
              host.root((theirs) => followArchive(place, theirs, (answer) => { if (mayMove(answers.value)) told(answer); }), having.context, { principal }),
              until(answers, (given) => !mayMove(given), asServer),
            ]);
          } finally {
            having.cancel();
          }
        }
      }, context);
    } catch (error) {
      ctx.abortSignal?.throwIfAborted();
      tell(isChordError(error, "forbidden") ? NOTHING : "silent");
    } finally {
      clearTimeout(slow);
      cancel();
    }
    await sleep(wait, ctx);
  }
}

/** Tells the whole archive list of `place` as the person of `ctx` has it, at each change. */
async function followArchive(place: WorkspaceId, ctx: ServerCtx, tell: (answer: Answer) => void): Promise<never> {
  const held = await ctx.get(ArchivedList, { workspace: place, screen: "exosurface-in-trash" });
  const list = await held.list.watch(ctx);
  const look = async ({ rows, moreAfter }: typeof list.value) => {
    // The rest comes as a change.
    if (moreAfter) await held.more(ctx);
    else tell(new Map(rows.map(({ workspace, archivedAt }) => [sessionOf(workspace), archivedAt])));
  };
  await look(list.value);
  const { promise: failed, reject } = Promise.withResolvers<never>();
  list.start(async (call) => { if (call.kind === "value") await look(call.value).catch(reject); });
  return Promise.race([failed, list.closed.then(() => { throw new Error("Pi Roam's archive list ended"); })]);
}
