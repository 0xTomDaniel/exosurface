// Makes a surface of each BB surface as a person does: New surface, its name, then its pages as sections, in one operation of the
// surface's own document. A page is known by the refs of its blocks, those removed since too, so a second run finds it and leaves it alone.
// It does not say that a change is finished: that would start Exo on every page.
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as context, NAME_MAX, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { EarlierChat } from "../earlier-chat/contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { SurfaceName } from "../naming/contract.ts";
import { markOf, type Note, torn, type Translated, translated } from "./blocks.ts";
import type { BbPage, BbSurface, TornPage } from "./copy.ts";
import { type Compared, compared, type Saved } from "./count.ts";

/** A person's connection to Pi Roam. */
export type Connection = Awaited<ReturnType<TestServer["client"]>>;
/** What came of one page. `cause`: why it is only a heading and a line on its surface. */
export type PageOutcome = { readonly from: string; readonly name: string } & (
  | { readonly came: true; readonly parts: number; readonly notes: readonly Note[]; readonly deepest: number; readonly count: Compared }
  | { readonly came: false; readonly cause: string }
);
/** `besides`: another surface has the place for this chat too, as a person wrote on it before its pages came, so it is theirs. */
export type Outcome = { readonly from: string; readonly name: string } & (
  | { readonly kind: "made"; readonly session: SessionId; readonly besides: boolean; readonly pages: readonly PageOutcome[] }
  /**
   * `placed`: the first of its transcript is the place for BB's chat. `pages`: those that were missing and came now. `taken`: the
   * numbers of those that came once and of which nothing stands there any more.
   */
  | { readonly kind: "here already"; readonly session: SessionId; readonly besides: boolean; readonly placed: boolean; readonly pages: readonly PageOutcome[]; readonly taken: readonly number[] }
  /** Only read, and counted as it would come. */
  | { readonly kind: "counted"; readonly pages: readonly PageOutcome[] }
  | { readonly kind: "failed"; readonly why: string }
);
/** A page on its way: its blocks, and why they are only a heading and a line. */
interface Coming { readonly page: BbPage | TornPage; readonly blocks: Translated; readonly cause?: string }
/** The refs of a surface's blocks, and of those that someone removed. */
interface Refs { readonly now: readonly string[]; readonly gone: readonly string[] }

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

function coming(page: BbPage | TornPage): Coming {
  if ("why" in page) return { page, blocks: torn(page), cause: page.why };
  try {
    return { page, blocks: translated(page) };
  } catch (error) {
    return { page, blocks: torn(page), cause: said(error) };
  }
}

/**
 * Each surface in steps, and one that stopped goes on from them, in the next run too: made; the place for BB's chat, while nothing
 * is said there yet; its name; its pages; opened, which ends its making. One that has its place and no page is known by the place.
 * One that has some of its pages gets the missing ones, whoever has opened it since; all else on it stays as it is.
 */
export async function importSurfaces(roam: Connection, surfaces: readonly BbSurface[]): Promise<Outcome[]> {
  const mine = await homeOf(roam);
  try {
    const here = await refsOnSurfaces(roam);
    const begun = new Map<string, SessionId>();
    const theirs = new Set<string>();
    for (const [session, { now, gone }] of here) {
      const refs = [...now, ...gone];
      if (surfaces.some(({ pages }) => pages.some((page) => isOn(page, refs)))) continue;
      const { thread } = await chatOn(roam, session, (chat) => chat.look({}, context));
      if (thread !== null && refs.length > 0) theirs.add(thread);
      else if (thread !== null) begun.set(thread, session);
    }
    const outcomes: Outcome[] = [];
    for (const { from, name, pages } of surfaces) {
      try {
        const [there, { now, gone } = { now: [], gone: [] }] = [...here].find(([, all]) => pages.some((page) => isOn(page, [...all.now, ...all.gone]))) ?? [];
        const missing = pages.filter((page) => !isOn(page, [...now, ...gone]));
        const session = there ?? begun.get(from) ?? (await newSurface(roam, mine, from, here));
        const { came, saved } = missing.length === 0 ? { came: [], saved: [] } : await filled(roam, session, there === undefined ? name : null, missing.map(coming));
        // Also where nothing was missing: a run that stopped right after the blocks were saved left the making open, and the next New
        // surface would be this one.
        await mine.opened({ session }, context);
        // The document does nothing twice: what it took once and has no block of was taken away, by an undo or a joined line, which its
        // list of removed blocks leaves out.
        const refs = saved.map(({ ref }) => ref);
        const outcome = came.filter(({ page }) => isOn(page, refs)).map((one) => outcomeOf(one, saved));
        if (there === undefined) outcomes.push({ kind: "made", from, name, session, besides: theirs.has(from), pages: outcome });
        else {
          const { thread } = await chatOn(roam, there, (chat) => chat.look({}, context));
          const isTaken = (page: BbPage | TornPage) => !isOn(page, [...now, ...refs]);
          outcomes.push({ kind: "here already", from, name, session, besides: theirs.has(from), placed: thread === from, pages: outcome, taken: pages.flatMap((page, at) => (isTaken(page) ? [at + 1] : [])) });
        }
      } catch (error) {
        outcomes.push({ kind: "failed", from, name, why: said(error) });
      }
    }
    return outcomes;
  } finally {
    mine.release();
  }
}

/** What came of a page, by the blocks the document has now. */
function outcomeOf({ page, blocks: { mark, parts, notes, deepest, stands }, cause }: Coming, saved: readonly Saved[]): PageOutcome {
  const own = { from: page.from, name: page.name };
  if ("why" in page || cause !== undefined) return { ...own, came: false, cause: cause ?? "" };
  return { ...own, came: true, parts, notes, deepest, count: compared(page, saved.filter(({ ref }) => ref.startsWith(mark)), stands) };
}

/** What would come of each surface: its blocks as they would be sent, counted against its pages. It needs no Pi Roam. */
export const counted = (surfaces: readonly BbSurface[]): Outcome[] => surfaces.map(({ from, name, pages }) => ({ kind: "counted", from, name, pages: pages.map((page) => {
  const one = coming(page);
  return outcomeOf(one, one.blocks.inserts.map(({ block: { ref, type, value }, words, parent }) => ({ ref, parent, type, value: { ...value }, words })));
}) }));

const isOn = (page: BbPage | TornPage, refs: readonly string[]) => refs.some((ref) => ref.startsWith(markOf(page.from)));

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
async function newSurface(roam: Connection, mine: Awaited<ReturnType<typeof homeOf>>, thread: string, here: ReadonlyMap<SessionId, Refs>): Promise<SessionId> {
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

/** The refs of every block on the person's surfaces, and of those removed from them. */
async function refsOnSurfaces(roam: Connection): Promise<Map<SessionId, Refs>> {
  const list = await roam.get(MySurfaces, {}, context);
  try {
    const surfaces = (await until(list.surfaces, (known) => known !== null, context)) ?? [];
    const refs = new Map<SessionId, Refs>();
    for (const { session } of surfaces) {
      const document = await roam.get(SurfaceDocument, { session }, context);
      try {
        const [now, gone] = [await document.read(context), await document.removed(context)];
        // Unread, it may hold a page already: going on could make that page twice.
        if (!now.ok || !gone.ok) throw new Error(`the surface ${session} cannot be read`);
        refs.set(session, { now: now.blocks.map(({ ref }) => ref), gone: gone.blocks.flatMap(({ ref, held }) => [ref, ...held.map((one) => one.ref)]) });
      } finally {
        document.release();
      }
    }
    return refs;
  } finally {
    list.release();
  }
}

const documentOf = (roam: Connection, session: SessionId) => roam.get(SurfaceDocument, { session }, context);

/** Names the surface, unless `name` is null, and puts these pages after what stands there, in one operation; what came, and what the document has then. */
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
    if (name !== null) {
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
