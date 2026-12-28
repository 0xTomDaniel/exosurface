// Makes a surface of each BB surface as a person does: New surface, its name, then its pages as sections, in one operation of the
// surface's own document. A surface is known by the refs of its blocks, those removed since too, so a second run finds it and leaves it alone.
// It does not say that a change is finished: that would start Exo on every page.
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as context, NAME_MAX, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { SurfaceName } from "../naming/contract.ts";
import { markOf, type Note, torn, type Translated, translated } from "./blocks.ts";
import type { BbPage, BbSurface, TornPage } from "./copy.ts";
import { type Compared, compared, type Saved } from "./count.ts";

/** A person's connection to Pi Roam. */
export type Connection = Awaited<ReturnType<TestServer["client"]>>;
/** What came of one page. `cause`: why it is only a heading and a line on its surface. */
export type PageOutcome = { readonly from: string; readonly name: string } & (
  | { readonly came: true; readonly parts: number; readonly notes: readonly Note[]; readonly deepest: number; readonly count: Compared; readonly blocks: readonly Saved[] }
  | { readonly came: false; readonly cause: string }
);
export type Outcome = { readonly from: string; readonly name: string } & (
  | { readonly kind: "made"; readonly session: SessionId; readonly pages: readonly PageOutcome[] }
  | { readonly kind: "here already"; readonly session: SessionId }
  | { readonly kind: "failed"; readonly why: string }
);
/** A page on its way: its blocks, and why they are only a heading and a line. */
interface Coming { readonly page: BbPage | TornPage; readonly blocks: Translated; readonly cause?: string }

const said = (error: unknown) => (error instanceof Error ? error.message : String(error));

function coming(page: BbPage | TornPage): Coming {
  if ("why" in page) return { page, blocks: torn(page), cause: page.why };
  try {
    return { page, blocks: translated(page) };
  } catch (error) {
    return { page, blocks: torn(page), cause: said(error) };
  }
}

export async function importSurfaces(roam: Connection, surfaces: readonly BbSurface[]): Promise<Outcome[]> {
  const mine = await roam.get(MyHome, {}, context);
  try {
    const here = await refsOnSurfaces(roam);
    const outcomes: Outcome[] = [];
    for (const { from, name, pages } of surfaces) {
      try {
        const marks = pages.map((page) => markOf(page.from));
        const there = [...here].find(([, refs]) => refs.some((ref) => marks.some((mark) => ref.startsWith(mark))))?.[0];
        if (there !== undefined) {
          // A run that stopped right after the blocks were saved left the making open: the next New surface would be this one.
          await mine.opened({ session: there }, context);
          outcomes.push({ kind: "here already", from, name, session: there });
          continue;
        }
        const { session } = await mine.newSurface({ act: randomUUID(), model: null }, context);
        if (session === null) throw new Error("Pi Roam made no surface");
        const { came, saved } = await filled(roam, session, name, pages.map(coming));
        await mine.opened({ session }, context);
        outcomes.push({ kind: "made", from, name, session, pages: came.map(({ page, blocks: { mark, parts, notes, deepest }, cause }) => {
          const own = { from: page.from, name: page.name };
          if ("why" in page || cause !== undefined) return { ...own, came: false, cause: cause ?? "" };
          const blocks = saved.filter(({ ref }) => ref.startsWith(mark));
          return { ...own, came: true, parts, notes, deepest, count: compared(page, blocks), blocks };
        }) });
      } catch (error) {
        outcomes.push({ kind: "failed", from, name, why: said(error) });
      }
    }
    return outcomes;
  } finally {
    mine.release();
  }
}

/** The refs of every block on the person's surfaces, and of those removed from them. */
async function refsOnSurfaces(roam: Connection): Promise<Map<SessionId, readonly string[]>> {
  const list = await roam.get(MySurfaces, {}, context);
  try {
    const surfaces = (await until(list.surfaces, (known) => known !== null, context)) ?? [];
    const refs = new Map<SessionId, readonly string[]>();
    for (const { session } of surfaces) {
      const document = await roam.get(SurfaceDocument, { session }, context);
      try {
        const [now, gone] = [await document.read(context), await document.removed(context)];
        // Unread, it may hold a page already: going on could make that page twice.
        if (!now.ok || !gone.ok) throw new Error(`the surface ${session} cannot be read`);
        refs.set(session, [...now.blocks.map(({ ref }) => ref), ...gone.blocks.flatMap(({ ref, held }) => [ref, ...held.map((one) => one.ref)])]);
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

/** Names the new surface and puts the pages on it, in one operation; what came, and what the document has then. */
async function filled(roam: Connection, session: SessionId, name: string, pages: readonly Coming[]) {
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
    if ((await read()).blocks.length > 0) throw new Error(`the new surface ${session} is not empty`);
    const named = await title.rename({ name: name.slice(0, NAME_MAX) }, context);
    if (!named.ok) throw new Error(`the surface cannot be named: ${named.why}`);
    const came: Coming[] = [...pages];
    if (await put(`${pages[0]?.blocks.mark ?? ""}import`, pages.map(({ blocks }) => blocks)) !== undefined) {
      // The document took none of it. Page by page, so that the one it refuses does not keep the others away.
      for (const [at, one] of pages.entries()) {
        const refused = await put(`${one.blocks.mark}alone`, [one.blocks]);
        if (refused === undefined) continue;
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
