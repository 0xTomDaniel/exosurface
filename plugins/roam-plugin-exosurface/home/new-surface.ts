// New surface: a session made in the person's own place, once for each press.
//
// Pi Roam lets no plugin choose a session's id, so a making is saved in steps, and one that stopped goes on from them:
// 1. the act is saved, with an id minted then: Pi Roam mints a session's the same way, so what the act makes is newer;
// 2. the session is made, as the person: Pi Roam decides whether they may;
// 3. its id is saved with the act;
// 4. the act is marked opened, once a window of theirs shows the session.
// Stopped between 2 and 3: it is the first session in the place newer than the act's mark that still has the name it was
// made with. A person's makings run one after another, so it is no other act's.
// A session deleted for good ends its act: the act stays, without the session's id, and makes no other. Deleted between 2
// and 3 it leaves nothing to know it by, and the act makes one again.
import { forbidden, type PersonId, type SessionId, sessionOf, uuidv7, withTicks, Workspace, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ServerCtx } from "../server-host.ts";
import { assertOpens } from "../surfaces.ts";
import { messages } from "./messages.ts";
import { canRead, openHome, sessionsIn } from "./open-home.ts";
import { type ActRow, PlaceStore } from "./store.ts";

/** The name every new surface has until it gets its own. */
export const SURFACE_NAME = "New surface";

/** One press of New surface. */
export interface Press {
  readonly person: PersonId;
  /** Its id: pressed again under the same one, it gives the same session. */
  readonly act: string;
  /** The model for when the session defaults name none; null leaves it to them. */
  readonly model: ModelChoice | null;
}

/** Runs `work` as the person, with what Pi Roam lets them do. */
export type AsPerson = <T>(work: (ctx: ServerCtx) => Promise<T>) => Promise<T>;

/** The session of `press`, or of the person's act before it that no window has shown yet; undefined when its session was deleted. `ctx` is the server's. */
export async function makeSurface({ person, act: id, model }: Press, asPerson: AsPerson, ctx: ServerCtx): Promise<SessionId | undefined> {
  // First: while Pi Roam refuses the surfaces' store, a session made could not be opened, and would stay behind.
  await assertOpens(ctx);
  const store = await ctx.get(PlaceStore, {});
  const last = await settleAct(person, ctx);
  if (last?.act === id && last.session === undefined) return undefined;
  const going = last !== undefined && (last.act === id || !last.opened) ? last.session : undefined;
  if (going !== undefined && (await asPerson((own) => canRead(going, own)))) return going;

  await openHome(person, ctx);
  const place = await placeOf(person, ctx);
  if (place === undefined) throw new Error("exosurface: this person has no place");
  const act = { person, act: id, after: uuidv7(), opened: false };
  await store.saveAct(act, ctx);
  let session: SessionId;
  try {
    session = await asPerson((own) => makeAsPerson(place, model, own));
  } catch (error) {
    // Refused, or made all the same and only the answer lost.
    const made = (await settleAct(person, ctx))?.session;
    if (made === undefined) throw error;
    return made;
  }
  await store.saveAct({ ...act, session }, ctx);
  if (await forgotten(session, ctx)) return undefined;
  return session;
}

/** The person's last act once what it made is known: with its session; without one when that was deleted; none, forgotten, when it stopped before making one. */
export async function settleAct(person: PersonId, ctx: ServerCtx): Promise<ActRow | undefined> {
  const store = await ctx.get(PlaceStore, {});
  const [act] = (await store.acts.ofPerson.page({ person }, 1, ctx)).items;
  if (act === undefined || (act.session === undefined && act.opened)) return act;
  if (act.session !== undefined) return (await forgotten(act.session, ctx)) ? over(act) : act;
  const place = await placeOf(person, ctx);
  const made = place === undefined ? undefined : (await sessionsIn(place, ctx)).find(({ workspace, name }) => workspace > act.after && name === SURFACE_NAME);
  if (made === undefined) {
    await store.forgetAct({ person }, ctx);
    return undefined;
  }
  const settled = { ...act, session: sessionOf(made.workspace) };
  await store.saveAct(settled, ctx);
  return (await forgotten(settled.session, ctx)) ? over(act) : settled;
}

const over = ({ person, act, after }: ActRow): ActRow => ({ person, act, after, opened: true });

/**
 * Whether `session` was deleted for good; its act is then over. Asked after each save that names one: Pi Roam clears up after a
 * deletion once, so a save that comes later would bring the id back.
 */
async function forgotten(session: SessionId, ctx: ServerCtx): Promise<boolean> {
  const found = await (await ctx.get(Things, {})).archivedOf({ workspaces: [session] }, ctx);
  if (found.length > 0) return false;
  await (await ctx.get(PlaceStore, {})).forget({ session }, ctx);
  return true;
}

async function placeOf(person: PersonId, ctx: ServerCtx): Promise<WorkspaceId | undefined> {
  return (await (await ctx.get(PlaceStore, {})).places.ofPerson.page({ person }, 1, ctx)).items[0]?.place;
}

async function makeAsPerson(place: WorkspaceId, model: ModelChoice | null, own: ServerCtx): Promise<SessionId> {
  const held = await own.get(Workspace, { workspace: place });
  try {
    const maker = withTicks(held, "make");
    // Pi Roam gives no making here to someone who may not, and no words for it.
    if (maker === undefined) throw forbidden("exosurface: the person may not make sessions in their place", { message: messages.message("mayNotMake") });
    // Opens with Exo as its place does, whatever view the session defaults name.
    const input = { opensWith: null, ...(model === null ? {} : { model }) };
    return sessionOf((await maker.makeWorkspace({ kind: SessionWorkspace.name, name: SURFACE_NAME, input }, own)).workspace);
  } finally {
    held.release();
  }
}
