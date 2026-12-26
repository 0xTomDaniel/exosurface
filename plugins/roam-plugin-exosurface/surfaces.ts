// What can be done to a surface, on top of its store: take an operation, record a version, read it. The page turns call
// `operate` with writes of their own, saved with the edit or not at all.
import {
  allow,
  deny,
  type PiRoamPrincipal,
  type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import type { Edit, Operation, Refusal, Surface } from "../roam-page-code/built/live-document.js";
import { SurfaceDocument, SurfaceWords } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { ActEnded } from "./joint-act.ts";
import { type Access, isUnanswered, letIn, mayLive } from "./may-live.ts";
import type { ServerCtx, ServerHost, ServerSelf } from "./server-host.ts";
import { type Alongside, Answered, type CallersSave, type Holding, LIVE, type Live, NoAccess, revisionIn, type RowsSelf, type OwnStore, serveStore, storeObject, Unreadable } from "./surface-store.ts";
import { isTextRefusal, logLoaded, nameOf, serveTexts, StepMissed, textFor, type TextPlace, type TextWrite, together, untilTaken } from "./surface-text.ts";

/** `changed` is also said when the exact words are not there now. `busy`: it could not be saved in time; the same id may be sent again. */
type SurfaceRefusal = Omit<Refusal, "code"> & { code: Refusal["code"] | "busy" | "unreadable" };
interface Taken {
  ok: true;
  revision: number;
  repeated: boolean;
}
interface Asked extends Omit<Operation, "author" | "time"> {
  readonly session: SessionId;
}
/** Whether the caller has the right to it at this moment, to edit the session or for a `save` maybe only to read it, from an object that holds the answer: the save itself asks. */
type MayNow = () => Access;
/** `reads` names, from a first look at the surface, texts a save will ask for, and so spares it starting over for them. */
interface Saved {
  readonly session: SessionId;
  readonly reads?: (surface: Surface) => readonly { readonly ref: string; readonly slot: string }[];
}
/** The caller of `ctx` is the author. Each answer that is not `ok` changed nothing, `alongside` included. */
export interface Surfaces<Rows> {
  /** Takes every edit with `alongside`, in one save, or none of it. The same author and id are taken once. */
  operate(asked: Asked, mayEdit: MayNow, ctx: ServerCtx, alongside?: Alongside<Rows>): Promise<Taken | SurfaceRefusal>;
  /** Records one version of the surface now, or names the one it has. */
  finish(asked: Pick<Asked, "session" | "id">, mayEdit: MayNow, ctx: ServerCtx): Promise<(Taken & { version: string | null }) | SurfaceRefusal>;
  /**
   * Saves rows of the caller's own for someone who `may` when the save begins and when it ends: no operation, no revision.
   * `write` may run more than once and only its last run is saved. What it or `reads` throws reaches the caller as it is,
   * and nothing is saved.
   */
  save<T>(asked: Saved, may: MayNow, ctx: ServerCtx, write: CallersSave<Rows, T>): Promise<{ ok: true; value: T } | SurfaceRefusal>;
}

/** Who writes: a person, or Exo as the worker of this very session. */
function authorOf(principal: PiRoamPrincipal | undefined, session: SessionId): Author | undefined {
  if (principal?.kind === "person") return { kind: "person", person: principal.person, name: principal.name };
  return principal?.kind === "worker" && principal.session === session ? { kind: "exo", session: principal.session } : undefined;
}

/** The first words an edit gives, each with its block. */
function given(edit: Edit): readonly { readonly ref: string; readonly text: string }[] {
  if (edit.do === "insert") return Object.values(edit.words).map((text) => ({ ref: edit.block.ref, text }));
  return edit.do === "value" ? (edit.words ?? []).map(({ ref = edit.ref, text }) => ({ ref, text })) : [];
}
/** What the exact edits write: one entry a text, its edits in the order given. Or why no text can take what is asked. */
function planned(session: SessionId, edits: readonly Edit[]): TextWrite[] | string {
  const replaced = new Map<string, { place: TextPlace; replace: { old: string; new: string }[] }>();
  const made = new Set(edits.flatMap((edit) => (edit.do === "insert" ? [edit.block.ref] : [])));
  for (const edit of edits) {
    const split = given(edit).find(({ text }) => !text.isWellFormed());
    if (split !== undefined) return `The words given for the block ${split.ref} hold half a character. Nothing was changed.`;
    if (edit.do !== "text") continue;
    if (made.has(edit.ref)) return `The block ${edit.ref} is new in this operation: give it its words there. Nothing was changed.`;
    const place = { session, ref: edit.ref, slot: edit.slot ?? "" };
    const text = replaced.get(nameOf(place)) ?? { place, replace: [] };
    text.replace.push({ old: edit.old, new: edit.new });
    replaced.set(nameOf(place), text);
  }
  return [...replaced.values()];
}

/** How often an act starts over because its texts moved underneath. */
const TRIES = 5;

/** What a caller's own function threw, so that it is told from an error of the save's. */
class Thrown extends Error {
  readonly error: unknown;
  constructor(error: unknown) {
    super("a caller's function threw");
    this.error = error;
  }
}
/** Runs a caller's function. An error of the save's that came through it stays what it is. */
async function callers<T>(use: () => T | Promise<T>): Promise<T> {
  try {
    return await use();
  } catch (error) {
    throw error instanceof StepMissed || error instanceof Unreadable ? error : new Thrown(error);
  }
}

/**
 * `rowsOf` makes the caller's row helpers, which each `alongside` and `save` is given. They hold the queries of `live` under that name: the plugin's own
 * unless a test has a store of its own.
 */
export function serveSurfaces<Rows extends Holding<typeof LIVE>>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows): Surfaces<Rows>;
export function serveSurfaces<const L extends Live, Rows extends Holding<L>>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, live: L): Surfaces<Rows>;
export function serveSurfaces<Rows>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, live: Live = LIVE): Surfaces<Rows> {
  const Store = storeObject(live) as OwnStore;
  const store = serveStore(host, rowsOf, Store, (rows) => (Object.keys(live).length === 0 ? {} : (rows as { readonly live: object }).live));
  serveTexts(host, store);

  /** Runs `use` for the caller; whatever ends it without a save becomes the answer they are told. */
  const answering = async <T>(session: SessionId, ctx: ServerCtx, use: (author: Author) => Promise<T>): Promise<T | SurfaceRefusal> => {
    const held = await ctx.get(Store, {});
    const refusal = async (code: SurfaceRefusal["code"], say: string): Promise<SurfaceRefusal> => {
      const revision = code === "unreadable" ? 0 : await store.revision(session, ctx);
      return { ok: false, code, say, revision };
    };
    try {
      const author = authorOf(ctx.principal, session);
      if (author === undefined) return await refusal("denied", "Only a person or Exo writes on a surface. Nothing was changed.");
      return await use(author);
    } catch (error) {
      if (error instanceof Answered) return error.outcome as T;
      if (error instanceof NoAccess) return await refusal("denied", "You do not have the right to do this on this surface. Nothing was changed.");
      if (isUnanswered(error)) return await refusal("busy", "Pi Roam does not say now who may do this here. Nothing was changed; send it again.");
      if (error instanceof Unreadable) return await refusal("unreadable", `${error.message} Nothing was changed.`);
      if (error instanceof ActEnded) return await refusal("busy", `This could not be saved: ${error.message}. Nothing was changed; send it again.`);
      if (isTextRefusal(error)) return await refusal("changed", `${error.message}. Nothing was changed; read the block again.`);
      throw error;
    } finally {
      held.release();
    }
  };
  const now = () => new Date().toISOString();

  const surfaces: Surfaces<Rows> = {
    operate: async ({ session, ...asked }, mayEdit, ctx, alongside) => {
      const outcome = await answering(session, ctx, async (author) => {
        const writes = planned(session, asked.edits);
        if (typeof writes === "string") return { ok: false as const, code: "invalid" as const, say: writes, revision: (await store.read(session, ctx)).revision };
        const operation = { ...asked, author, time: now() };
        return untilTaken(TRIES, async (alsoRead) => {
          const { outcome: foreseen, asks, sets } = await store.foresee(session, operation, ctx);
          if (!foreseen.ok || foreseen.save === null) return foreseen;
          // The words an act changes or judges by are read in the same save as it.
          return together([...asks, ...alsoRead], [...writes, ...sets], ctx, (texts) => store.take(session, operation, texts, { sets, mayEdit, alongside }, ctx));
        });
      });
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated } : outcome;
    },
    finish: async ({ session, id }, mayEdit, ctx) => {
      const outcome = await answering(session, ctx, (author) =>
        untilTaken(TRIES, async (alsoRead) => {
          const done = { id, author, time: now() };
          const { outcome: foreseen, asks } = await store.foreseeFinish(session, done, ctx);
          if (!foreseen.ok || foreseen.save === null) return foreseen;
          return together([...asks, ...alsoRead], [], ctx, (texts) => store.finish(session, done, texts, { mayEdit }, ctx));
        }),
      );
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated, version: outcome.version } : outcome;
    },
    save: async ({ session, reads }, may, ctx, write) => {
      try {
        return await answering(session, ctx, async () => {
          const looked = reads === undefined ? [] : await store.read(session, ctx).then((surface) => callers(() => reads(surface)));
          const named = looked.map(({ ref, slot }) => ({ session, ref, slot }));
          return untilTaken(TRIES, async (alsoRead) => ({
            ok: true as const,
            value: await together([...named, ...alsoRead], [], ctx, (texts) =>
              store.save(session, may, texts, (tx, rows, seen) => callers(() => write(tx, rows, seen)), ctx)),
          }));
        });
      } catch (error) {
        throw error instanceof Thrown ? error.error : error;
      }
    },
  };

  type Admitting = Pick<ServerSelf, "get" | "derive">;
  const admit = ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal, self: Admitting) =>
    self.derive([letIn(self, session, principal)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface")));
  host.serve(
    SurfaceDocument,
    ({ session }, principal, _admitted, self) => {
      const { heads } = self.get(Store, {});
      const mayEdit = mayLive(self, session, principal, "edit");
      return {
        live: self.derive([self.liveQuery(heads.of, { session }, { first: 1 })], ([{ rows }]) => revisionIn(rows[0]?.body)),
        operate: ({ edits, ...rest }, ctx) => surfaces.operate({ ...rest, session, edits: edits as Edit[] }, () => mayEdit.value, ctx),
        finish: ({ id }, ctx) => surfaces.finish({ session, id }, () => mayEdit.value, ctx),
        version: async ({ id }, ctx) => (await store.version(session, id, ctx)) as never,
        read: async (ctx) => {
          try {
            const { revision, order, blocks } = await store.read(session, ctx);
            return { ok: true, revision, blocks: order.flatMap((ref) => blocks.get(ref) ?? []) };
          } catch (error) {
            if (error instanceof Unreadable) return { ok: false, reason: error.message };
            throw error;
          }
        },
      };
    },
    { admit },
  );
  host.serve(
    SurfaceWords,
    ({ session, ref, slot }, principal, _admitted, self) => {
      const mayEdit = mayLive(self, session, principal, "edit");
      return textFor(self, { session, ref, slot }, callerOfPrincipal(principal), { author: authorOf(principal, session), mayWrite: mayEdit });
    },
    {
      // Pi Roam's text reads its log as it starts, so nobody is let in before the log has loaded.
      admit: (place, principal, self: Admitting) =>
        self.derive([letIn(self, place.session, principal), logLoaded(self, place)], ([yes]) =>
          yes ? allow({}) : deny("exosurface: no access to this surface")),
    },
  );
  return surfaces;
}
