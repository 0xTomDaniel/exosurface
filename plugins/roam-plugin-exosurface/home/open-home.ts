// Opening a person's Home: found by its saved id, never by a name, and made once.
//
// Each step is saved before the next, so an open that stopped anywhere goes on where it stopped:
// 1. the place's id is saved, before the commit that makes the place (`placeHooks`);
// 2. the place is made;
// 3. Home is made inside it;
// 4. Home's id is saved.
// Stopped before 2: the saved id names nothing, and a new place takes its row. Between 3 and 4: Home is the place's
// first session.
import { isChordError, type PersonId, type Reference, type SessionId, sessionOf, until, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things, type WorkspaceHooks } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ExoApp, Place } from "./contract.ts";
import { type PlaceRow, PlaceStore } from "./store.ts";

type PlaceHooks = WorkspaceHooks<Record<string, never>>;

/** Pi Roam's own server context, taken from a hook it calls: `Ctx<PiRoamPrincipal>` fails with `exactOptionalPropertyTypes`. */
type ServerCtx = Parameters<NonNullable<PlaceHooks["making"]>>[1];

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
  await store.save({ person, place, made: true }, ctx);

  const begun = await firstSession(place, ctx);
  const home = begun ?? sessionOf((await makeWorkspace(things, SessionWorkspace, { workspace: place, name: HOME_NAME, input: {}, by }, ctx)).workspace);
  await store.save({ person, place, made: true, home }, ctx);
  return home;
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

/** The session first made in `place`: ids are minted in time order. */
async function firstSession(place: WorkspaceId, ctx: ServerCtx): Promise<SessionId | undefined> {
  const held = await ctx.get(Workspace, { workspace: place });
  try {
    const { rows } = await until(held.children, () => true, ctx);
    const [first] = rows.filter(({ kind }) => kind === SessionWorkspace.name).map(({ workspace }) => workspace).sort();
    return first === undefined ? undefined : sessionOf(first);
  } finally {
    held.release();
  }
}
