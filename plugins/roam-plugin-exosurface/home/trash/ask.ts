// What Pi Roam says of a surface in Trash, asked anew each time. No answer is never read as "no".
//
// The number of a deletion is Pi Roam's own archive stamp, `archivedAt`: no two archives have the same. Pi Roam tells it to
// people and agents alone, so it is read as the person who deleted, with nobody signed in; once Pi Roam refuses them (they lost
// their role, or are gone from the Pi), and only then, as the Pi's owner.
import { ArchivedList, type ArchivedRow, type Context, type EpochMs, isChordError, type PersonId, type SessionId, sleep, type Static, ThingPlace, until, withCancel, withTicks, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ServerRuntime, thingIdFor, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerCtx } from "../../server-host.ts";
import { HomeKeeperKind, HOMES_KEPT } from "../stays/contract.ts";
import { keyOf } from "../stays/keep.ts";
import { PlaceStore } from "../store.ts";

/** The longest Pi Roam is waited for at one step. */
const ANSWER_MS = 30_000;

export type Row = Static<typeof ArchivedRow>;
/** Runs `work` as the server, or as `person` with what Pi Roam lets them do; what it took hold of is let go at its end. An error once Pi Roam was silent for `ANSWER_MS`. */
export type Root = <T>(work: (ctx: ServerCtx) => Promise<T>, ctx: Context, person?: PersonId) => Promise<T>;

export const rootOf = (host: () => Pick<ServerRuntime["host"], "root">): Root => async (work, ctx, person) => {
  const { context, cancel } = withCancel(ctx);
  const silent = Promise.withResolvers<never>();
  const timer = setTimeout(() => { silent.reject(new Error("Pi Roam does not answer")); }, ANSWER_MS);
  try {
    return await Promise.race([host().root(work, context, person === undefined ? {} : { principal: { kind: "person", person, name: "" } }), silent.promise]);
  } finally {
    clearTimeout(timer);
    cancel();
  }
};

/** The archived `session` as the archive list of `below` shows it to the caller of `ctx`; undefined when it is not on it. */
export async function archivedRow(session: SessionId, below: WorkspaceId, ctx: ServerCtx): Promise<Row | undefined> {
  const held = await ctx.get(ArchivedList, { workspace: below, screen: "exosurface-trash" });
  try {
    for (let known = 0; ; ) {
      const { rows, moreAfter } = await until(held.list, (list) => list.rows.length > known || !list.moreAfter, ctx);
      const found = rows.find(({ workspace }) => workspace === session);
      if (found !== undefined || !moreAfter) return found;
      known = rows.length;
      await held.more(ctx);
    }
  } finally {
    held.release();
  }
}

/** A surface that `person` began to delete at `began`, when it was in `place`. */
interface Asked {
  readonly session: SessionId;
  readonly person: PersonId;
  readonly place: WorkspaceId;
  readonly began: EpochMs;
  readonly wasArchived: boolean;
}

export type Standing = "gone" | "live" | Row;

/** How often, and how far apart, a list that lags behind the archive is read. */
const READS = 20;
const READ_MS = 100;

/** How `session`, deleted by `person` in `place`, stands now: deleted for good, live, or archived, as its row says. An error: nobody can tell. */
export async function standing({ session, person, place, began, wasArchived }: Asked, root: Root, ctx: ServerCtx): Promise<Standing> {
  const things = await ctx.get(Things, {});
  const read = (who: PersonId) => root((theirs) => archivedRow(session, place, theirs), ctx, who);
  for (let left = READS; ; left--) {
    const [found] = await things.archivedOf({ workspaces: [session] }, ctx);
    if (found === undefined) return "gone";
    if (!found.archived) return "live";
    const row = await read(person).catch(async (error: unknown) => {
      if (!isChordError(error, "forbidden")) throw error;
      return read(await things.owner({}, ctx));
    });
    // Pi Roam tells a list that is open already of an archive just after it.
    if (row !== undefined && (wasArchived || row.archivedAt >= began)) return row;
    if (left === 1) throw new Error("Pi Roam says it is archived and does not list it");
    await sleep(READ_MS, ctx);
  }
}

/** Whether Pi Roam lets `person` restore `session`, which is archived in `place`: it gives them Move there, and their own archive list has it. An error: no answer. */
export const mayRestore = ({ session, place }: Pick<Asked, "session" | "place">, person: PersonId, root: Root, ctx: Context): Promise<boolean> =>
  root(async (theirs) => {
    const above = await unlessRefused(theirs.get(Workspace, { workspace: place }));
    if (above === undefined || withTicks(above, "move") === undefined) return false;
    for (let left = READS; ; left--) {
      if ((await archivedRow(session, place, theirs)) !== undefined) return true;
      if (left === 1) return false;
      await sleep(READ_MS, theirs);
    }
  }, ctx, person);

/** What `asked` gives; undefined when Pi Roam refuses it. */
export async function unlessRefused<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked;
  } catch (error) {
    if (isChordError(error, "forbidden")) return undefined;
    throw error;
  }
}

/** An error unless what is archived is a session: nothing else is a surface. */
export function assertSession({ kind }: Row): void {
  if (kind !== SessionWorkspace.name) throw new Error("it is no session");
}

/**
 * An error unless it is certain that `session`, which is archived, is no Home, holds none, and that nothing that keeps a Home
 * lives in it or below. Pi Roam tells nobody what lives in an archived workspace. So each keeper is asked where it lives: one
 * that lives somewhere live is not in here, as an archive takes everything below it; one that is there and has no place Pi Roam
 * would tell lies in something archived, maybe this.
 */
export async function assertNoHome(session: SessionId, ctx: ServerCtx): Promise<void> {
  const { places } = await ctx.get(PlaceStore, {});
  if ((await places.withHome.page({ home: session }, 1, ctx)).items.length > 0) throw new Error("it is a Home");
  if ((await places.at.page({ place: session }, 1, ctx)).items.length > 0) throw new Error("it is a place with a Home");
  const things = await ctx.get(Things, {});
  const pi = await things.pi({}, ctx);
  for (let number = 1; number <= HOMES_KEPT; number++) {
    const thing = thingIdFor(pi, HomeKeeperKind, keyOf(number));
    if ((await things.nameOf({ thing }, ctx)) === null) continue;
    try {
      const at = await ctx.get(ThingPlace, { thing });
      const lives = at.state.value.kind === "live" && at.workspace.value !== "";
      at.release();
      if (lives) continue;
    } catch (error) {
      if (!isChordError(error, "forbidden")) throw error;
    }
    if ((await things.nameOf({ thing }, ctx)) !== null) throw new Error("a Home lies archived, maybe in it");
  }
}
