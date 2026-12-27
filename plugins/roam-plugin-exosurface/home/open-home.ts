// Opening a person's Home: found by its saved id, never by a name, and made once.
//
// Each step is saved before the next, so an open that stopped anywhere goes on where it stopped:
// 1. the place's id is saved, before the commit that makes the place (`placeHooks`);
// 2. the place is made;
// 3. Home is made inside it;
// 4. Home's id is saved;
// 5. Home is kept from being deleted: its number is saved, then its thing is made (`stays/`).
// Stopped before 2: the saved id names nothing, and a new place takes its row. Between 3 and 4: Home is the place's
// first session. After 4: the server's next start keeps it.
import { isChordError, type PersonId, type Reference, type SessionId, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things, type WorkspaceHooks } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerCtx } from "../server-host.ts";
import { ExoApp, Place } from "./contract.ts";
import { keepHome } from "./stays/keep.ts";
import { type PlaceRow, PlaceStore } from "./store.ts";

type PlaceHooks = WorkspaceHooks<Record<string, never>>;

/** As other Roam apps show the place. */
const PLACE_NAME = "Exo";
const HOME_NAME = "Home";

/** A place saves its id before its commit, is private to its person, and opens with Exo. */
export const placeHooks: PlaceHooks = {
  making: async ({ workspace, by }, ctx) => {
    if (by.kind !== "person") throw new Error("exosurface: a place is made for a person");
    await (await ctx.get(PlaceStore, {})).save({ person: by.person, place: workspace, made: false }, ctx);
    return { private: true, opensWith: { kind: "app", app: ExoApp } };
  },
};

/** Home's session for `person`, made if they have none; undefined when their saved place is gone. `ctx` is the server's. */
export async function openHome(person: PersonId, ctx: ServerCtx): Promise<SessionId | undefined> {
  const store = await ctx.get(PlaceStore, {});
  const things = await ctx.get(Things, {});
  const saved = await placeOf(person, store, ctx);
  if (saved?.home !== undefined) return saved.home;
  const by = { kind: "person", person } as const;

  let place = saved?.place;
  if (place === undefined || !(await isLive(place, things, ctx))) {
    if (saved?.made === true) return undefined;
    ({ workspace: place } = await makeWorkspace(things, Place, { workspace: await things.pi({}, ctx), name: PLACE_NAME, input: {}, by }, ctx));
  }
  const placed = await store.save({ person, place, made: true }, ctx);
  if (placed.home !== undefined) return placed.home;
  ({ place } = placed);

  const begun = await firstSession(place, ctx);
  const home = begun ?? sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: place, name: HOME_NAME, input: {}, by }, ctx)).workspace);
  const { home: recorded = home } = await store.save({ person, place, made: true, home }, ctx);
  await keepHome(person, recorded, ctx);
  return recorded;
}

/** Whether the caller of `ctx` can read `session` now: not removed, archived or closed to them. */
export async function canRead(session: SessionId, ctx: ServerCtx): Promise<boolean> {
  try {
    (await ctx.get(Workspace, { workspace: session })).release();
    return true;
  } catch (error) {
    if (isChordError(error, "forbidden")) return false;
    throw error;
  }
}

async function placeOf(person: PersonId, store: Reference<typeof PlaceStore>, ctx: ServerCtx): Promise<PlaceRow | undefined> {
  return (await store.places.ofPerson.page({ person }, 1, ctx)).items[0];
}

/** Whether `place` exists and isn't archived: one whose make never committed is no place. */
async function isLive(place: WorkspaceId, things: Reference<typeof Things>, ctx: ServerCtx): Promise<boolean> {
  return (await things.archivedOf({ workspaces: [place] }, ctx)).some((found) => !found.archived);
}

async function firstSession(place: WorkspaceId, ctx: ServerCtx): Promise<SessionId | undefined> {
  const [first] = await sessionsIn(place, ctx);
  return first === undefined ? undefined : sessionOf(first.workspace);
}

/** The sessions in `place`, the first made first: ids are minted in time order. */
export async function sessionsIn(place: WorkspaceId, ctx: ServerCtx): Promise<{ readonly workspace: WorkspaceId; readonly name: string }[]> {
  const held = await ctx.get(Workspace, { workspace: place });
  try {
    const { rows } = await until(held.children, () => true, ctx);
    return rows.filter(({ kind }) => kind === SessionWorkspace.name).sort((a, b) => (a.workspace < b.workspace ? -1 : 1));
  } finally {
    held.release();
  }
}
