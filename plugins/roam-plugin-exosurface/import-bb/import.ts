// Makes a surface of each BB surface as a person does: New surface, its name, then its pages as sections, in one operation of the
// surface's own document. A page is known by the refs of its blocks, those removed since too, so a second run finds it and leaves it alone.
// It does not say that a change is finished: that would start Exo on every page.
import { randomUUID } from "node:crypto";
import { ArchivedPlace, BACKGROUND_CONTEXT as context, isChordError, Me, NAME_MAX, PI_WORKSPACE, type SessionId, until, Workspace } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces, Place } from "../home/contract.ts";
import { SURFACE_NAME } from "../home/new-surface.ts";
import { SurfaceName } from "../naming/contract.ts";
import { markOf, type Note, STAND_IN, torn, type Translated, translated } from "./blocks.ts";
import { type BbPage, type BbSurface, HOME, type TornPage } from "./copy.ts";
import { type Compared, compared, type Saved } from "./count.ts";

/** A person's connection to Pi Roam. */
export type Connection = Awaited<ReturnType<TestServer["client"]>>;
/** What came of one page. `at`: which of its surface's pages it is, from 1. `cause`: why it is only a heading and a line on its surface. */
export type PageOutcome = { readonly at: number; readonly from: string; readonly name: string } & (
  | { readonly came: true; readonly parts: number; readonly notes: readonly Note[]; readonly deepest: number; readonly count: Compared }
  | { readonly came: false; readonly cause: string }
);
/**
 * `into`: a surface made now, one that was here, or the person's Home. `placed`: its transcript has the place for BB's chat. `pages`: those
 * that came now. `taken`: the pages that came once and of which nothing stands there any more; `standIns`: those of which only the
 * line stands that says they could not be read. Both by their numbers.
 */
export type Outcome = { readonly from: string; readonly name: string } & (
  | { readonly kind: "there"; readonly into: "new" | "here" | "Home"; readonly session: SessionId; readonly placed: boolean; readonly pages: readonly PageOutcome[]; readonly taken: readonly number[]; readonly standIns: readonly number[] }
  | { readonly kind: "failed"; readonly why: string }
  /** It came once, and a person archived its surface in Pi Roam since. */
  | { readonly kind: "archived" }
  /** Only read, and counted as it would come. */
  | { readonly kind: "counted"; readonly pages: readonly PageOutcome[] }
);
/** A page on its way: its blocks, and why they are only a heading and a line. */
interface Coming { readonly page: BbPage | TornPage; readonly blocks: Translated; readonly cause?: string }
/** The blocks of a surface, and the refs of those that someone removed. */
interface Standing { readonly now: readonly Saved[]; readonly gone: readonly string[] }

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

function coming(page: BbPage | TornPage): Coming {
  if ("why" in page) return { page, blocks: torn(page), cause: page.why };
  try {
    return { page, blocks: translated(page) };
  } catch (error) {
    return { page, blocks: torn(page), cause: said(error) };
  }
}

/** Whose Home BB's Home goes into, and how many other people have a place of Exo's in this Pi, as far as this person sees. */
export async function whoseHome(roam: Connection): Promise<{ readonly name: string; readonly others: number }> {
  const mine = await homeOf(roam);
  const me = await roam.get(Me, {}, context);
  const pi = await roam.get(Workspace, { workspace: PI_WORKSPACE }, context);
  try {
    // A Home that was never opened has no place yet; a place not known yet would count among the others.
    await mine.open({}, context);
    const own = await until(mine.place, (place) => place !== null, context);
    const { rows } = await until(pi.children, () => true, context);
    const caller = await until(me.me, () => true, context);
    return { name: caller.kind === "person" ? caller.name : "", others: rows.filter(({ kind, workspace }) => kind === Place.name && workspace !== own).length };
  } finally {
    pi.release();
    me.release();
    mine.release();
  }
}

/**
 * BB's Home goes into the person's own, each other surface into one of its own, in steps, and one that stopped goes on from them, in the
 * next run too: made; the place for BB's chat, while nothing is said there yet; its name; its pages; opened, which ends its making.
 * A surface is known by the marks of its pages, else by its place, whatever stands on it. Pages that are missing come after what stands
 * there, whoever has opened it since; all else on it stays as it is. `before`: the session each thread had, by origins.json: one that is
 * archived now, which nobody can read, is known by that alone, and left archived.
 */
export async function importSurfaces(roam: Connection, surfaces: readonly BbSurface[], before: ReadonlyMap<string, SessionId> = new Map()): Promise<Outcome[]> {
  const mine = await homeOf(roam);
  try {
    const here = await standingOn(roam, (await sessionsOf(roam)).keys());
    const placed = new Map<string, SessionId>();
    for (const [session, { now, gone }] of here) {
      const refs = [...now.map(({ ref }) => ref), ...gone];
      if (surfaces.some(({ pages }) => pages.some((page) => isOn(page, refs)))) continue;
      // Refused on one of somebody else's where this person may only read: no import of theirs made it.
      const chat = await unlessRefused(chatOn(roam, session, (one) => one.look({}, context)));
      if (chat !== undefined && chat.thread !== null) placed.set(chat.thread, session);
    }
    const outcomes: Outcome[] = [];
    for (const { from, name, pages } of surfaces) {
      try {
        const marked = [...here].find(([, { now, gone }]) => pages.some((page) => isOn(page, [...now.map(({ ref }) => ref), ...gone])))?.[0];
        const known = from === HOME ? await homeSession(mine) : marked ?? placed.get(from);
        const was = before.get(from);
        if (known === undefined && was !== undefined && (await isArchived(roam, was))) {
          outcomes.push({ kind: "archived", from, name });
          continue;
        }
        const session = known ?? (await newSurface(roam, mine, from, here));
        const { now, gone } = (from === HOME ? (await standingOn(roam, [session])) : here).get(session) ?? { now: [], gone: [] };
        const missing = pages.filter((page) => !isOn(page, [...now.map(({ ref }) => ref), ...gone]));
        // In Home the pages come all the same where somebody talked already; elsewhere the place made the surface ours.
        const { thread } = await chatOn(roam, session, (chat) => (from === HOME ? chat.place({ thread: from }, context) : chat.look({}, context)));
        const { came, saved } = missing.length === 0 ? { came: [], saved: now } : await filled(roam, session, from === HOME ? null : name, missing.map(coming));
        // Also where nothing was missing: a run that stopped right after the blocks were saved left the making open, and the next New
        // surface would be this one.
        await mine.opened({ session }, context);
        // The document does nothing twice: what it took once and has no block of was taken away, by an undo or a joined line too, which
        // its list of removed blocks leaves out.
        const refs = saved.map(({ ref }) => ref);
        const numbers = (which: (page: BbPage | TornPage) => boolean) => pages.flatMap((page, at) => (which(page) ? [at + 1] : []));
        outcomes.push({
          kind: "there", into: from === HOME ? "Home" : known === undefined ? "new" : "here", from, name, session, placed: thread === from,
          pages: came.filter(({ page }) => isOn(page, refs)).map((one) => outcomeOf(one, pages.indexOf(one.page) + 1, saved)),
          taken: numbers((page) => !isOn(page, refs)), standIns: numbers((page) => isStandIn(page, saved)),
        });
      } catch (error) {
        outcomes.push({ kind: "failed", from, name, why: said(error) });
      }
    }
    return outcomes;
  } finally {
    mine.release();
  }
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

/** Whether `session` is archived in Pi Roam, where this person could restore it: Pi Roam refuses the question for any other. */
async function isArchived(roam: Connection, session: SessionId): Promise<boolean> {
  const place = await unlessRefused(roam.get(ArchivedPlace, { workspace: session }, context));
  place?.release();
  return place !== undefined;
}

/** The person's Home, made by the plugin's own way if they have none. */
async function homeSession(mine: Awaited<ReturnType<typeof homeOf>>): Promise<SessionId> {
  const opened = await mine.open({}, context);
  if (opened.kind !== "open") throw new Error("the person's Home cannot be opened");
  return opened.session;
}

/** What came of a page, by the blocks the document has now. */
function outcomeOf({ page, blocks: { mark, parts, notes, deepest, stands }, cause }: Coming, at: number, saved: readonly Saved[]): PageOutcome {
  const own = { at, from: page.from, name: page.name };
  if ("why" in page || cause !== undefined) return { ...own, came: false, cause: cause ?? "" };
  return { ...own, came: true, parts, notes, deepest, count: compared(page, saved.filter(({ ref }) => ref.startsWith(mark)), stands) };
}

/** What would come of each surface: its blocks as they would be sent, counted against its pages. It needs no Pi Roam. */
export const counted = (surfaces: readonly BbSurface[]): Outcome[] => surfaces.map(({ from, name, pages }) => ({ kind: "counted", from, name, pages: pages.map((page, at) => {
  const one = coming(page);
  return outcomeOf(one, at + 1, one.blocks.inserts.map(({ block: { ref, type, value }, words, parent }) => ({ ref, parent, type, value: { ...value }, words })));
}) }));

const isOn = (page: BbPage | TornPage, refs: readonly string[]) => refs.some((ref) => ref.startsWith(markOf(page.from)));
const isStandIn = (page: BbPage | TornPage, blocks: readonly Saved[]) => blocks.some(({ ref, words }) => ref === `${markOf(page.from)}1` && words[""]?.includes(STAND_IN) === true);

async function chatOn<T>(roam: Connection, session: SessionId, ask: (chat: Awaited<ReturnType<typeof chatOf>>) => Promise<T>): Promise<T> {
  const chat = await chatOf(roam, session);
  try {
    return await ask(chat);
  } finally {
    chat.release();
  }
}
const chatOf = (roam: Connection, session: SessionId) => roam.get(EarlierChat, { session }, context);

/** A new surface that has the place for the chat of BB's `thread`. */
async function newSurface(roam: Connection, mine: Awaited<ReturnType<typeof homeOf>>, thread: string, here: ReadonlyMap<SessionId, Standing>): Promise<SessionId> {
  for (let tries = 0; tries < 2; tries += 1) {
    const { session } = await mine.newSurface({ act: randomUUID(), model: null }, context);
    if (session === null) break;
    const { now, gone } = here.get(session) ?? { now: [], gone: [] };
    const isUsed = now.length + gone.length > 0;
    if (!isUsed && (await chatOn(roam, session, (chat) => chat.place({ thread }, context))).thread === thread) return session;
    // The one made before this, by the person or for a surface that failed: Pi Roam gives it until it was opened.
    await mine.opened({ session }, context);
  }
  throw new Error("Pi Roam made no surface on which nothing is said yet, so it has no place for BB's chat");
}
const homeOf = (roam: Connection) => roam.get(MyHome, {}, context);

/** The person's surfaces and their names, without their Home. */
async function sessionsOf(roam: Connection): Promise<ReadonlyMap<SessionId, string>> {
  const list = await roam.get(MySurfaces, {}, context);
  try {
    return new Map(((await until(list.surfaces, (known) => known !== null, context)) ?? []).map(({ session, name }) => [session, name]));
  } finally {
    list.release();
  }
}

/** What stands on each of these surfaces, and the refs of what was removed from them. */
async function standingOn(roam: Connection, sessions: Iterable<SessionId>): Promise<Map<SessionId, Standing>> {
  const all = new Map<SessionId, Standing>();
  for (const session of sessions) {
    const document = await documentOf(roam, session);
    try {
      const [now, gone] = [await document.read(context), await document.removed(context)];
      // Unread, it may hold a page already: going on could make that page twice.
      if (!now.ok || !gone.ok) throw new Error(`the surface ${session} cannot be read`);
      all.set(session, { now: now.blocks, gone: gone.blocks.flatMap(({ ref, held }) => [ref, ...held.map((one) => one.ref)]) });
    } finally {
      document.release();
    }
  }
  return all;
}

const documentOf = (roam: Connection, session: SessionId) => roam.get(SurfaceDocument, { session }, context);

/** Names the surface, unless `name` is null or someone named it since it was made, and puts these pages after what stands there, in one operation; what came, and what the document has then. */
async function filled(roam: Connection, session: SessionId, name: string | null, pages: readonly Coming[]) {
  const page = randomUUID();
  const place = await roam.get(SurfacePlace, { session, browser: "bb-import", page }, context);
  const document = await documentOf(roam, session);
  const title = await roam.get(SurfaceName, { session }, context);
  const read = async () => {
    const now = await document.read(context);
    if (!now.ok) throw new Error(now.reason);
    return now;
  };
  /** Why the document refused these blocks; undefined once it has them. */
  const put = async (id: string, blocks: readonly Translated[]) => {
    const { revision: seen } = await read();
    const answer = await document.operate({ id, seen, page, edits: blocks.flatMap(({ inserts }) => inserts) }, context);
    return answer.ok ? undefined : answer.say;
  };
  try {
    await until(place.open, (open) => open !== null, context);
    // The list follows what was made, so a surface made just now may not be in it yet: then nobody has named it.
    if (name !== null && ((await sessionsOf(roam)).get(session) ?? SURFACE_NAME) === SURFACE_NAME) {
      const named = await title.rename({ name: name.slice(0, NAME_MAX) }, context);
      if (!named.ok) throw new Error(`the surface cannot be named: ${named.why}`);
    }
    const came: Coming[] = [...pages];
    if (await put(`${markOf(pages.map(({ page: { from } }) => from).join("\n"))}import`, pages.map(({ blocks }) => blocks)) !== undefined) {
      // The document took none of it. Page by page, so that the one it refuses does not keep the others away.
      for (const [at, one] of pages.entries()) {
        const refused = await put(`${one.blocks.mark}alone`, [one.blocks]);
        if (refused === undefined) continue;
        // It takes a ref once for ever: this page came before.
        if (refused.startsWith(`The ref ${one.blocks.mark}0 was used already`)) continue;
        const instead: Coming = { page: one.page, blocks: torn(one.page), cause: refused };
        const again = await put(`${one.blocks.mark}torn`, [instead.blocks]);
        if (again !== undefined) throw new Error(again);
        came[at] = instead;
      }
    }
    return { came, saved: (await read()).blocks };
  } finally {
    title.release();
    document.release();
    place.release();
  }
}
