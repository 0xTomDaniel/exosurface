// The sidebar's list on the server: the surfaces a person made, and those shared with them or with a group they are in.
//
// Being able to open a surface is not enough: an owner of the Pi can open everybody's. What counts is a role set on the
// surface itself, for the person or a group of theirs; whoever makes a surface has one. This hides, it locks nothing: who
// may open what is Pi Roam's to say. Everything is asked as the person, so nothing they may not see gets here.
import { awaitWithContext, isChordError, NO_THING, type PartyKey, partyKey, Person, type PersonId, PI_WORKSPACE, type Reference, RolePlaces, type SessionId, sessionOf, ShareList, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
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
}

/**
 * Tells `publish` the surfaces to list for `person`, latest activity first, at every change until `ctx`, theirs, ends.
 * A change is one in what they can open, in its names, its activity or whether Exo works there, or in their groups. A
 * share that changes nothing of that, one given to or taken from an owner of the Pi, shows at the next change. `placed` resolves once their place is made.
 */
export async function followListed(person: PersonId, placed: () => Promise<unknown>, ctx: ServerCtx, publish: (listed: readonly Listed[]) => void): Promise<never> {
  let changed = Promise.withResolvers<undefined>();
  const wake = () => {
    changed.resolve(undefined);
    return Promise.resolve();
  };
  const store = await ctx.get(PlaceStore, {});
  const groups = await (await ctx.get(Person, { person })).groups.watch(ctx);
  const reach = await reachOf(placed, ctx);
  const sessions = await reach.list.watch(ctx);
  const access = await reach.state.watch(ctx);
  groups.start(wake);
  sessions.start(wake);
  access.start(wake);

  const places = new Map<WorkspaceId, boolean>();
  for (;;) {
    changed = Promise.withResolvers();
    // Pi Roam refuses the whole list to someone whose last role went, and leaves its last rows standing.
    const rows = reach.state.value.kind === "live" ? sessions.value.rows : [];
    const mine = new Set([partyKey({ kind: "person", person }), ...groups.value.rows.map(({ group }) => partyKey({ kind: "group", group }))]);
    const surfaces = await surfacesAmong(rows, places, store, ctx);
    const shared = await Promise.all(surfaces.map(async ({ session }) => (await partiesOn(session, ctx)).some((party) => mine.has(party))));
    publish(surfaces.filter((_surface, index) => shared[index]));
    await awaitWithContext(changed.promise, ctx);
  }
}

/** The sessions the person of `ctx` can open. Refused while they have no role anywhere, as a newcomer until their place is made. */
async function reachOf(placed: () => Promise<unknown>, ctx: ServerCtx): Promise<Reference<typeof RolePlaces>> {
  // `touchedAt` is the time of the newest input or final answer: opening or renaming a session does not move it.
  const ask = () => ctx.get(RolePlaces, { under: PI_WORKSPACE, kind: SessionWorkspace.name, containers: false, makes: "", activity: true });
  try {
    return await ask();
  } catch (error) {
    if (!isChordError(error, "forbidden")) throw error;
    await placed();
    return ask();
  }
}

type Reached = Reference<typeof RolePlaces>["list"]["value"]["rows"][number];

/** The surfaces among `rows`, sessions directly inside a person's place, latest activity first; `places` remembers which are places. */
async function surfacesAmong(rows: readonly Reached[], places: Map<WorkspaceId, boolean>, store: Reference<typeof PlaceStore>, ctx: ServerCtx): Promise<Listed[]> {
  const found: (Listed & { readonly touchedAt: number })[] = [];
  for (const { workspace, name, path, activity } of rows) {
    const place = path.at(-2)?.workspace;
    if (place === undefined || activity === undefined) continue;
    // A place is recorded before it is made, so the answer holds for good.
    if (!places.has(place)) places.set(place, (await store.places.at.page({ place }, 1, ctx)).items.length > 0);
    if (places.get(place) === true) found.push({ session: sessionOf(workspace), name, place, working: activity.attention === "working", touchedAt: activity.touchedAt });
  }
  return found
    .sort((a, b) => b.touchedAt - a.touchedAt || (a.session < b.session ? 1 : -1))
    .map(({ session, name, place, working }) => ({ session, name, place, working }));
}

/** Who has a role set on `session` itself, now; nobody when the person of `ctx` lost it meanwhile. */
async function partiesOn(session: SessionId, ctx: ServerCtx): Promise<readonly PartyKey[]> {
  try {
    const held = await ctx.get(ShareList, { workspace: session, thing: NO_THING });
    try {
      // The list is sent only while it is followed.
      const { rows } = await until(held.list, () => true, ctx);
      return rows.filter(({ rowHere }) => rowHere).map((row) => row.partyKey);
    } finally {
      held.release();
    }
  } catch (error) {
    if (isChordError(error, "forbidden")) return [];
    throw error;
  }
}
