// The sidebar's list on the server: the surfaces a person made, and those shared with them or with a group they are in.
//
// Being able to open a surface is not enough: an owner of the Pi can open everybody's. What counts is a role set on the
// surface itself, for the person or a group of theirs; whoever makes a surface has one. This hides, it locks nothing: who
// may open what is Pi Roam's to say. Everything is asked as the person, so nothing they may not see gets here.
import { awaitWithContext, isChordError, NO_THING, type PartyKey, partyKey, Person, type PersonId, PI_WORKSPACE, type Reference, RolePlaces, type SessionId, sessionOf, ShareList, until, withTicks, Workspace, type WorkspaceId, type Writable } from "@earendil-works/pi-roam/v1";
import { RolePersons } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerCtx } from "../server-host.ts";
import { PlaceStore } from "./store.ts";

/** A surface to list. */
export interface Listed {
  readonly session: SessionId;
  readonly name: string;
  readonly place: WorkspaceId;
  /** Exo is working there now, as Pi Roam's live status of the session says. */
  readonly working: boolean;
  /** Pi Roam gives the person Move on its place, so they may delete it. */
  readonly mayDelete: boolean;
}

/** Runs one reading as the person whose list it is; what it took hold of is let go when it ends. */
export type ReadAsPerson = <T>(read: (ctx: ServerCtx) => Promise<T>) => Promise<T>;

/**
 * Tells `publish` the surfaces to list for `person`, latest activity first, at every change until `ctx`, theirs, ends.
 * A change is one in what they can open, in its names, its activity or whether Exo works there, or in their groups. Who
 * has a role on a surface is read when it is new, when its own row changed but for whether Exo works there, and for all of
 * them when `refreshes` goes up: a share that changes no row, one given to or taken from an owner of the Pi, shows then.
 */
export async function followListed(person: PersonId, refreshes: Writable<number>, asPerson: ReadAsPerson, ctx: ServerCtx, publish: (listed: readonly Listed[]) => void): Promise<never> {
  let changed = Promise.withResolvers<undefined>();
  const wake = () => {
    changed.resolve(undefined);
    return Promise.resolve();
  };
  const store = await ctx.get(PlaceStore, {});
  const groups = await (await ctx.get(Person, { person })).groups.watch(ctx);
  groups.start(wake);
  (await refreshes.watch(ctx)).start(wake);

  let reach = await reachOf(ctx);
  if (reach === undefined) {
    // Refused: they have no role anywhere, as a newcomer until their place is made. This tells when somebody gets one.
    const standing = await ctx.get(RolePersons, { workspace: PI_WORKSPACE });
    (await standing.persons.watch(ctx)).start(wake);
    while (reach === undefined) {
      changed = Promise.withResolvers();
      reach = await reachOf(ctx);
      if (reach === undefined) {
        publish([]);
        await awaitWithContext(changed.promise, ctx);
      }
    }
    standing.release();
  }
  const sessions = await reach.list.watch(ctx);
  sessions.start(wake);
  (await reach.state.watch(ctx)).start(wake);

  const places = new Map<WorkspaceId, boolean>();
  let known: ReadonlyMap<SessionId, Known> = new Map();
  let refreshed = refreshes.value;
  for (;;) {
    changed = Promise.withResolvers();
    if (refreshes.value !== refreshed) known = new Map();
    refreshed = refreshes.value;
    // Pi Roam refuses the whole list to someone whose last role went, and leaves its last rows standing.
    const rows = reach.state.value.kind === "live" ? sessions.value.rows : [];
    const surfaces = await surfacesAmong(rows, places, store, ctx);
    known = await sharesOn(surfaces, known, asPerson);
    const mine = new Set([partyKey({ kind: "person", person }), ...groups.value.rows.map(({ group }) => partyKey({ kind: "group", group }))]);
    const listed = surfaces.filter(({ session }) => known.get(session)?.parties.some((party) => mine.has(party)) === true);
    const open = await placesToDeleteIn(new Set(listed.map(({ place }) => place)), asPerson);
    publish(listed.map((surface) => ({ ...surface, mayDelete: open.has(surface.place) })));
    await awaitWithContext(changed.promise, ctx);
  }
}

/** The sessions the person of `ctx` can open; undefined while Pi Roam refuses them the list. */
function reachOf(ctx: ServerCtx): Promise<Reference<typeof RolePlaces> | undefined> {
  // `touchedAt` is the time of the newest input or final answer: opening or renaming a session does not move it.
  return unlessRefused(ctx.get(RolePlaces, { under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true }));
}

type Reached = Reference<typeof RolePlaces>["list"]["value"]["rows"][number];

/** A surface, and its row as Pi Roam gave it, to tell when it changed; without whether Exo works there, which moves no role. */
interface Surface extends Omit<Listed, "mayDelete"> {
  readonly row: string;
}

/** Who had a role set on a surface itself when its row was `row`. */
interface Known {
  readonly row: string;
  readonly parties: readonly PartyKey[];
}

/** The surfaces among `rows`, sessions directly inside a person's place, latest activity first; `places` remembers which are places. */
async function surfacesAmong(rows: readonly Reached[], places: Map<WorkspaceId, boolean>, store: Reference<typeof PlaceStore>, ctx: ServerCtx): Promise<Surface[]> {
  const found: (Surface & { readonly touchedAt: number })[] = [];
  for (const row of rows) {
    const { workspace, name, path, activity } = row;
    const place = path.at(-2)?.workspace;
    if (place === undefined || activity === undefined) continue;
    // A place is recorded before it is made, so the answer holds for good.
    if (!places.has(place)) places.set(place, (await store.places.at.page({ place }, 1, ctx)).items.length > 0);
    if (places.get(place) !== true) continue;
    const { attention, ...lasting } = activity;
    found.push({ session: sessionOf(workspace), name, place, working: attention === "working", row: JSON.stringify({ ...row, activity: lasting }), touchedAt: activity.touchedAt });
  }
  return found.sort((a, b) => b.touchedAt - a.touchedAt || (a.session < b.session ? 1 : -1));
}

/** Who has a role on each of `surfaces`: as `known` while its row stands, else read now. One that is refused is left out. */
async function sharesOn(surfaces: readonly Surface[], known: ReadonlyMap<SessionId, Known>, asPerson: ReadAsPerson): Promise<ReadonlyMap<SessionId, Known>> {
  const now = new Map<SessionId, Known>();
  const unread: Surface[] = [];
  for (const surface of surfaces) {
    const last = known.get(surface.session);
    if (last?.row === surface.row) now.set(surface.session, last);
    else unread.push(surface);
  }
  if (unread.length === 0) return now;
  await asPerson((ctx) =>
    Promise.all(
      unread.map(async ({ session, row }) => {
        const share = await unlessRefused(ctx.get(ShareList, { workspace: session, thing: NO_THING }));
        // The list is sent only while it is followed.
        const list = share && (await unlessRefused(until(share.list, () => true, ctx)));
        if (list !== undefined) now.set(session, { row, parties: list.rows.filter(({ rowHere }) => rowHere).map((party) => party.partyKey) });
      }),
    ),
  );
  return now;
}

/** Those of `places` where Pi Roam gives the person Move. */
async function placesToDeleteIn(places: ReadonlySet<WorkspaceId>, asPerson: ReadAsPerson): Promise<ReadonlySet<WorkspaceId>> {
  const open = new Set<WorkspaceId>();
  await asPerson((ctx) =>
    Promise.all(
      [...places].map(async (workspace) => {
        const held = await unlessRefused(ctx.get(Workspace, { workspace }));
        if (held !== undefined && withTicks(held, "move") !== undefined) open.add(workspace);
      }),
    ),
  );
  return open;
}

/** What `asked` gives; undefined when Pi Roam refuses it to the person. */
async function unlessRefused<T>(asked: Promise<T>): Promise<T | undefined> {
  try {
    return await asked;
  } catch (error) {
    if (isChordError(error, "forbidden")) return undefined;
    throw error;
  }
}
