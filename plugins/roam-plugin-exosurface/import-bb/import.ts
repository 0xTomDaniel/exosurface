// Makes a surface of each BB page as a person does: New surface, its name, then its blocks in one operation of the surface's own
// document. A page is known by the refs of its blocks, those removed since too, so a second run finds it and leaves it alone.
// It does not say that a change is finished: that would start Exo on every page.
import { randomUUID } from "node:crypto";
import { BACKGROUND_CONTEXT as context, type SessionId, until } from "@earendil-works/pi-roam/v1";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { SurfacePlace } from "../contract.ts";
import { SurfaceDocument } from "../document-contract.ts";
import { MyHome, MySurfaces } from "../home/contract.ts";
import { SurfaceName } from "../naming/contract.ts";
import { type Note, translated } from "./blocks.ts";
import type { BbPage } from "./copy.ts";
import { compared } from "./count.ts";

/** A person's connection to Pi Roam. */
export type Connection = Awaited<ReturnType<TestServer["client"]>>;
export type Outcome = { readonly from: string; readonly name: string } & (
  | { readonly kind: "made"; readonly session: SessionId; readonly parts: number; readonly notes: readonly Note[]; readonly count: ReturnType<typeof compared> }
  | { readonly kind: "here already"; readonly session: SessionId }
  | { readonly kind: "failed"; readonly why: string }
);

export async function importPages(roam: Connection, pages: readonly BbPage[]): Promise<Outcome[]> {
  const mine = await roam.get(MyHome, {}, context);
  try {
    const here = await refsOnSurfaces(roam);
    const outcomes: Outcome[] = [];
    for (const page of pages) {
      const { from, name } = page;
      try {
        const { mark, inserts, parts, notes } = translated(page);
        const there = [...here].find(([, refs]) => refs.some((ref) => ref.startsWith(mark)))?.[0];
        if (there !== undefined) {
          // A run that stopped right after the blocks were saved left the making open: the next New surface would be this one.
          await mine.opened({ session: there }, context);
          outcomes.push({ kind: "here already", from, name, session: there });
          continue;
        }
        const { session } = await mine.newSurface({ act: randomUUID(), model: null }, context);
        if (session === null) throw new Error("Pi Roam made no surface");
        const saved = await filled(roam, session, name, { id: `${mark}import`, inserts });
        await mine.opened({ session }, context);
        outcomes.push({ kind: "made", from, name, session, parts, notes, count: compared(page, saved) });
      } catch (error) {
        outcomes.push({ kind: "failed", from, name, why: error instanceof Error ? error.message : String(error) });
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

type Operation = Parameters<Awaited<ReturnType<typeof documentOf>>["operate"]>[0];
const documentOf = (roam: Connection, session: SessionId) => roam.get(SurfaceDocument, { session }, context);

/** Names the new surface and puts the blocks on it; what the document has then. */
async function filled(roam: Connection, session: SessionId, name: string, { id, inserts }: { readonly id: string; readonly inserts: readonly object[] }) {
  const page = randomUUID();
  const place = await roam.get(SurfacePlace, { session, browser: "bb-import", page }, context);
  const document = await documentOf(roam, session);
  const title = await roam.get(SurfaceName, { session }, context);
  try {
    await until(place.open, (open) => open !== null, context);
    const before = await document.read(context);
    if (!before.ok || before.blocks.length > 0) throw new Error(`the new surface ${session} is not empty`);
    const named = await title.rename({ name }, context);
    if (!named.ok) throw new Error(`the surface cannot be named: ${named.why}`);
    if (inserts.length > 0) {
      const answer = await document.operate({ id, seen: before.revision, page, edits: inserts as Operation["edits"] }, context);
      if (!answer.ok) throw new Error(answer.say);
    }
    const after = await document.read(context);
    if (!after.ok) throw new Error(after.reason);
    return after.blocks;
  } finally {
    title.release();
    document.release();
    place.release();
  }
}
