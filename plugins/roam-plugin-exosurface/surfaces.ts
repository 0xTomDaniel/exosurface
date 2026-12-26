// What can be done to a surface, on top of its store: take an operation, record a version, read it. The page turns call
// `operate` with writes of their own, saved with the edit or not at all.
import {
  allow,
  constant,
  deny,
  type PiRoamPrincipal,
  type ThingId,
  type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives, thingServer } from "@earendil-works/pi-roam/v1/server";
import type { Edit, Operation, Refusal } from "../bb-plugin-exosurface/legacy/surface/src/live-document.ts";
import { SurfaceKind, SurfaceWords } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { ActEnded } from "./joint-act.ts";
import type { ServerCtx, ServerHost, ServerSelf } from "./server-host.ts";
import { type Alongside, Answered, revisionIn, serveStore, StoreObject, Unreadable } from "./surface-store.ts";
import { isTextRefusal, nameOf, serveTexts, textFor, Texts, type TextPlace, type TextWrite, together, untilTaken } from "./surface-text.ts";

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
  readonly surface: ThingId;
  readonly edits: readonly SurfaceEdit[];
}
/** The caller of `ctx` is the author. Each answer that is not `ok` changed nothing, `alongside` included. */
export interface Surfaces {
  /** Takes every edit with `alongside`, in one save, or none of it. The same author and id are taken once. */
  operate(asked: Asked, ctx: ServerCtx, alongside?: Alongside): Promise<Taken | SurfaceRefusal>;
  /** Records one version of the surface now, or names the one it has. */
  finish(asked: Pick<Asked, "surface" | "id">, ctx: ServerCtx): Promise<(Taken & { version: string | null }) | SurfaceRefusal>;
}

function authorOf(principal: PiRoamPrincipal | undefined): Author | undefined {
  if (principal?.kind === "person") return { kind: "person", person: principal.person, name: principal.name };
  return principal?.kind === "worker" ? { kind: "exo", session: principal.session } : undefined;
}

/** The edits as the document takes them, and what each text gets: one entry a text, its edits in the order given. */
function planned(surface: ThingId, asked: readonly SurfaceEdit[]): { edits: Edit[]; writes: TextWrite[] } | string {
  const replaced = new Map<string, { place: TextPlace; replace: { old: string; new: string }[] }>();
  const started: TextWrite[] = [];
  const edits: Edit[] = [];
  const made = new Set(asked.flatMap((edit) => (edit.do === "insert" ? [edit.ref] : [])));
  for (const edit of asked) {
    if (edit.do === "insert") {
      const { ref, type, value, words, parent, before } = edit;
      for (const [slot, start] of Object.entries(words)) if (start !== "") started.push({ place: { surface, ref, slot }, start });
      edits.push({ do: "insert", block: { ref, type, value, slots: Object.keys(words) }, parent, before });
      continue;
    }
    edits.push(edit);
    if (edit.do !== "text") continue;
    if (made.has(edit.ref)) return `The block ${edit.ref} is new in this operation: give it its words there. Nothing was changed.`;
    const place = { surface, ref: edit.ref, slot: edit.slot ?? "" };
    const text = replaced.get(nameOf(place)) ?? { place, replace: [] };
    text.replace.push({ old: edit.old, new: edit.new });
    replaced.set(nameOf(place), text);
  }
  return { edits, writes: [...replaced.values(), ...started] };
}

/** How often an act starts over because its texts moved underneath. */
const TRIES = 5;

export function serveSurfaces(host: ServerHost): Surfaces {
  const store = serveStore(host);
  serveTexts(host, store);

  /** Runs `use` for the caller; whatever ends it without a save becomes the answer they are told. */
  const answering = async <T>(surface: ThingId, ctx: ServerCtx, use: (author: Author) => Promise<T>): Promise<T | SurfaceRefusal> => {
    const held = await ctx.get(StoreObject, {});
    const refusal = async (code: SurfaceRefusal["code"], say: string): Promise<SurfaceRefusal> => {
      const revision = code === "unreadable" ? 0 : (await store.read(surface, ctx)).revision;
      return { ok: false, code, say, revision };
    };
    try {
      const author = authorOf(ctx.principal);
      if (author === undefined) return await refusal("denied", "Only a person or Exo writes on a surface. Nothing was changed.");
      return await use(author);
    } catch (error) {
      if (error instanceof Answered) return error.outcome as T;
      if (error instanceof Unreadable) return await refusal("unreadable", `${error.message} Nothing was changed.`);
      if (error instanceof ActEnded) return await refusal("busy", `This could not be saved: ${error.message}. Nothing was changed; send it again.`);
      if (isTextRefusal(error)) return await refusal("changed", `${error.message}. Nothing was changed; read the block again.`);
      throw error;
    } finally {
      held.release();
    }
  };
  const now = () => new Date().toISOString();

  const surfaces: Surfaces = {
    operate: async ({ surface, edits: asked, ...rest }, ctx, alongside) => {
      const outcome = await answering(surface, ctx, async (author) => {
        const plan = planned(surface, asked);
        if (typeof plan === "string") return { ok: false as const, code: "invalid" as const, say: plan, revision: (await store.read(surface, ctx)).revision };
        const operation = { ...rest, author, time: now(), edits: plan.edits };
        return untilTaken(TRIES, async (alsoRead) => {
          const { outcome: foreseen, asks } = await store.foresee(surface, operation, ctx);
          if (!foreseen.ok || foreseen.save === null) return foreseen;
          // The words an act changes or judges by are read in the same save as it.
          return together([...asks, ...alsoRead], plan.writes, ctx, (texts) => store.take(surface, operation, texts, alongside, ctx));
        });
      });
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated } : outcome;
    },
    finish: async ({ surface, id }, ctx) => {
      const outcome = await answering(surface, ctx, (author) =>
        untilTaken(TRIES, async () => {
          const { blocks } = await store.read(surface, ctx);
          const reads = [...blocks.values()].flatMap(({ ref, slots }) => slots.map((slot) => ({ surface, ref, slot })));
          return together(reads, [], ctx, (texts) => store.finish(surface, { id, author, time: now() }, texts, ctx));
        }),
      );
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated, version: outcome.version } : outcome;
    },
  };

  thingServer(host, SurfaceKind, {
    texts: [Texts],
    implement: ({ thing, self }) => {
      const { heads } = self.get(StoreObject, {});
      return {
        live: () => self.derive([self.liveQuery(heads.of, { surface: thing }, { first: 1 })], ([{ rows }]) => revisionIn(rows[0]?.body)),
        operate: ({ id, seen, edits }, ctx) => surfaces.operate({ surface: thing, id, seen, edits: edits as SurfaceEdit[] }, ctx),
        finish: ({ id }, ctx) => surfaces.finish({ surface: thing, id }, ctx),
        version: async ({ id }, ctx) => (await store.version(thing, id, ctx)) as never,
        read: async (ctx) => {
          try {
            const { revision, order, blocks } = await store.read(thing, ctx);
            return { ok: true, revision, blocks: order.flatMap((ref) => blocks.get(ref) ?? []) };
          } catch (error) {
            if (error instanceof Unreadable) return { ok: false, reason: error.message };
            throw error;
          }
        },
      };
    },
    // Pi Roam does not know these texts are the surface's (surface-text.ts, bend A), so they go here.
    deleted: async (thing, ctx) => {
      const held = await ctx.get(StoreObject, {});
      try {
        await store.forget(thing, ctx);
      } finally {
        held.release();
      }
    },
  });
  serveWords(host);
  return surfaces;
}

interface Place {
  readonly workspace: WorkspaceId;
  readonly surface: ThingId;
}
/** Serves each block's text to those who may read its surface; typing asks again, in the save itself, who may write. */
function serveWords(host: ServerHost): void {
  const mayRead = ({ workspace, surface }: Place, principal: PiRoamPrincipal, self: Pick<ServerSelf, "get" | "derive">) => {
    const nobody = deny("exosurface.surfaces: no access to this surface");
    if (principal.kind === "server") return constant(nobody);
    return self.derive([answersFor(self, workspace, principal)], ([answers]) => (ticksOn(answers, surface).includes("look") ? allow({}) : nobody));
  };
  host.serve(
    SurfaceWords,
    ({ workspace, surface, ref, slot }, principal, _admitted, self) => {
      const answers = answersFor(self, workspace, principal);
      return textFor(self, { surface, ref, slot }, callerOfPrincipal(principal), {
        author: authorOf(principal),
        mayWrite: () => ticksOn(answers.value, surface).includes("write"),
      });
    },
    { admit: mayRead },
  );
}
const answersFor = (self: Pick<ServerSelf, "get">, workspace: WorkspaceId, principal: PiRoamPrincipal) =>
  self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
function ticksOn(answers: Readonly<Record<string, { readonly kind: string; readonly ticks: readonly string[] }>>, surface: ThingId): readonly string[] {
  const answer = Object.hasOwn(answers, surface) ? answers[surface] : undefined;
  return answer?.kind === SurfaceKind.name ? answer.ticks : [];
}
