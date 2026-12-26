// What can be done to a surface, on top of its store: take an operation, record a version, read it. The page turns call
// `operate` with writes of their own, saved with the edit or not at all.
import {
  allow,
  deny,
  type PiRoamPrincipal,
  type SessionId,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import type { Edit, Operation, Refusal } from "../roam-page-code/built/live-document.js";
import { SurfaceDocument, SurfaceWords } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { ActEnded } from "./joint-act.ts";
import { type Access, isUnanswered, letIn, mayLive } from "./may-live.ts";
import type { ServerCtx, ServerHost, ServerSelf } from "./server-host.ts";
import { type Alongside, Answered, NoAccess, revisionIn, type RowsSelf, serveStore, StoreObject, Unreadable } from "./surface-store.ts";
import { isTextRefusal, logLoaded, nameOf, serveTexts, textFor, type TextPlace, type TextWrite, together, untilTaken } from "./surface-text.ts";

/** An edit as it is asked for: a new block names its texts with their first words. */
type SurfaceEdit =
  | Exclude<Edit, { do: "insert" }>
  | { do: "insert"; ref: string; type: string; value: Inserted["block"]["value"]; words: Record<string, string>; parent: string | null; before: string | null };
type Inserted = Extract<Edit, { do: "insert" }>;
/** `changed` is also said when the exact words are not there now. `busy`: it could not be saved in time; the same id may be sent again. */
type SurfaceRefusal = Omit<Refusal, "code"> & { code: Refusal["code"] | "busy" | "unreadable" };
interface Taken {
  ok: true;
  revision: number;
  repeated: boolean;
}
interface Asked extends Pick<Operation, "id" | "seen" | "round" | "cause"> {
  readonly session: SessionId;
  readonly edits: readonly SurfaceEdit[];
}
/** Whether the caller may edit the session at this moment, from an object that holds the answer: the save itself asks. */
type MayNow = () => Access;
/** The caller of `ctx` is the author. Each answer that is not `ok` changed nothing, `alongside` included. */
export interface Surfaces<Rows> {
  /** Takes every edit with `alongside`, in one save, or none of it. The same author and id are taken once. */
  operate(asked: Asked, mayEdit: MayNow, ctx: ServerCtx, alongside?: Alongside<Rows>): Promise<Taken | SurfaceRefusal>;
  /** Records one version of the surface now, or names the one it has. */
  finish(asked: Pick<Asked, "session" | "id">, mayEdit: MayNow, ctx: ServerCtx): Promise<(Taken & { version: string | null }) | SurfaceRefusal>;
}

/** Who writes: a person, or Exo as the worker of this very session. */
function authorOf(principal: PiRoamPrincipal | undefined, session: SessionId): Author | undefined {
  if (principal?.kind === "person") return { kind: "person", person: principal.person, name: principal.name };
  return principal?.kind === "worker" && principal.session === session ? { kind: "exo", session: principal.session } : undefined;
}

/** The edits as the document takes them, and what each text gets: one entry a text, its edits in the order given. */
function planned(session: SessionId, asked: readonly SurfaceEdit[]): { edits: Edit[]; writes: TextWrite[] } | string {
  const replaced = new Map<string, { place: TextPlace; replace: { old: string; new: string }[] }>();
  const started: TextWrite[] = [];
  const edits: Edit[] = [];
  const made = new Set(asked.flatMap((edit) => (edit.do === "insert" ? [edit.ref] : [])));
  for (const edit of asked) {
    if (edit.do === "insert") {
      const { ref, type, value, words, parent, before } = edit;
      for (const [slot, start] of Object.entries(words)) if (start !== "") started.push({ place: { session, ref, slot }, start });
      edits.push({ do: "insert", block: { ref, type, value, slots: Object.keys(words) }, parent, before });
      continue;
    }
    edits.push(edit);
    if (edit.do !== "text") continue;
    if (made.has(edit.ref)) return `The block ${edit.ref} is new in this operation: give it its words there. Nothing was changed.`;
    const place = { session, ref: edit.ref, slot: edit.slot ?? "" };
    const text = replaced.get(nameOf(place)) ?? { place, replace: [] };
    text.replace.push({ old: edit.old, new: edit.new });
    replaced.set(nameOf(place), text);
  }
  return { edits, writes: [...replaced.values(), ...started] };
}

/** How often an act starts over because its texts moved underneath. */
const TRIES = 5;

/** `rowsOf` makes the caller's row helpers, which each `alongside` is given. */
export function serveSurfaces<Rows>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows): Surfaces<Rows> {
  const store = serveStore(host, rowsOf);
  serveTexts(host, store);

  /** Runs `use` for the caller; whatever ends it without a save becomes the answer they are told. */
  const answering = async <T>(session: SessionId, ctx: ServerCtx, use: (author: Author) => Promise<T>): Promise<T | SurfaceRefusal> => {
    const held = await ctx.get(StoreObject, {});
    const refusal = async (code: SurfaceRefusal["code"], say: string): Promise<SurfaceRefusal> => {
      const revision = code === "unreadable" ? 0 : (await store.read(session, ctx)).revision;
      return { ok: false, code, say, revision };
    };
    try {
      const author = authorOf(ctx.principal, session);
      if (author === undefined) return await refusal("denied", "Only a person or Exo writes on a surface. Nothing was changed.");
      return await use(author);
    } catch (error) {
      if (error instanceof Answered) return error.outcome as T;
      if (error instanceof NoAccess) return await refusal("denied", "You may not write on this surface. Nothing was changed.");
      if (isUnanswered(error)) return await refusal("busy", "Pi Roam does not say now who may write here. Nothing was changed; send it again.");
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
    operate: async ({ session, edits: asked, ...rest }, mayEdit, ctx, alongside) => {
      const outcome = await answering(session, ctx, async (author) => {
        const plan = planned(session, asked);
        if (typeof plan === "string") return { ok: false as const, code: "invalid" as const, say: plan, revision: (await store.read(session, ctx)).revision };
        const operation = { ...rest, author, time: now(), edits: plan.edits };
        return untilTaken(TRIES, async (alsoRead) => {
          const { outcome: foreseen, asks } = await store.foresee(session, operation, ctx);
          if (!foreseen.ok || foreseen.save === null) return foreseen;
          // The words an act changes or judges by are read in the same save as it.
          return together([...asks, ...alsoRead], plan.writes, ctx, (texts) => store.take(session, operation, texts, { mayEdit, alongside }, ctx));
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
  };

  type Admitting = Pick<ServerSelf, "get" | "derive">;
  const admit = ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal, self: Admitting) =>
    self.derive([letIn(self, session, principal)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface")));
  host.serve(
    SurfaceDocument,
    ({ session }, principal, _admitted, self) => {
      const { heads } = self.get(StoreObject, {});
      const mayEdit = mayLive(self, session, principal, "edit");
      return {
        live: self.derive([self.liveQuery(heads.of, { session }, { first: 1 })], ([{ rows }]) => revisionIn(rows[0]?.body)),
        operate: ({ edits, ...rest }, ctx) => surfaces.operate({ ...rest, session, edits: edits as SurfaceEdit[] }, () => mayEdit.value, ctx),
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
