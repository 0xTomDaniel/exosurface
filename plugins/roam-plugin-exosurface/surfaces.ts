// What can be done to a surface, on top of its store: take an operation, record a version, read it. The page turns call
// `operate` with writes of their own, saved with the edit or not at all.
import { setImmediate } from "node:timers/promises";
import {
  allow,
  deny,
  method,
  obj,
  type PiRoamPrincipal,
  type SessionId,
  type TextAnchor,
  type Static,
} from "@earendil-works/pi-roam/v1";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import type { Edit, Operation, Outcome, Refusal, Shown, Suggestion, Surface } from "../roam-page-code/built/live-document.js";
import type { ChangedState, RemovedBlock, RoundBlock } from "../roam-page-code/built/live-before.js";
import { backEdits } from "../roam-page-code/built/live-back.js";
import { contextOf, type IndexRow, indexPart, LEAST, savedIn, searchPart, type Section, type SectionPart, sectionPart, versionPart } from "../roam-page-code/built/live-sections.js";
import { type MidTyping, partMark, type SinceRead } from "../roam-page-code/built/live-write.js";
import { SurfaceDocument, SurfaceWords } from "./document-contract.ts";
import type { Author } from "./editor/exo-on-surface.ts";
import { nameOf as wordsOf } from "./editor/version-blocks.ts";
import type { Told } from "./editor/versions-said.ts";
import { Found, LETTERS, SAID_LETTERS, STOOD_LETTERS } from "./exo-form.ts";
import { ActEnded } from "./joint-act.ts";
import { surfacesPlugin } from "./plugin.ts";
import { type Access, isUnanswered, isYes, letIn, mayLive } from "./access.ts";
import type { ServerCtx, ServerHost, ServerSelf } from "./server-host.ts";
import { type Alongside, type AlongsideFinish, Answered, type CallersSave, Elsewhere, followed, type Forgetting, type Holding, type LastTyped, LIVE, type Live, NEWEST, NoAccess, type NotTaken, type RowsSelf, type OwnStore, type PageOf, type Response, serveStore, type Since, type StillOpen, StoreObject, storeObject, type TakenBack, type ToldComment, Unreadable } from "./surface-store.ts";
import { pastOf, stoodAfter } from "./stood-before.ts";
import { type Blocks, whatChanged } from "./version-changes.ts";
import type { UnreadableLine, VersionLine } from "./versions-store.ts";
import { logLoaded, nameOf, refusedAs, serveTexts, StepMissed, textFor, type TextPlace, type TextWrite, together, untilTaken } from "./surface-text.ts";

export type { PageOf, StillOpen } from "./surface-store.ts";
/** One edit, as `operate` takes it. */
export type SurfaceEdit = Edit;

/** `changed` is also said when the exact words are not there now. `busy`: it could not be saved in time; the same id may be sent again. */
type SurfaceRefusal = Omit<Refusal, "code" | "suggests"> & { code: Refusal["code"] | "busy" | "unreadable" | "elsewhere" };
interface Taken {
  ok: true;
  revision: number;
  repeated: boolean;
}
interface Unread {
  ok: false;
  reason: string;
}
interface Asked extends Omit<Operation, "author" | "time"> {
  readonly session: SessionId;
  /** The page a person sends it from; none for Exo. */
  readonly page?: string;
  /** It is a finished change by itself: the version of the surface with it is recorded in the same save. */
  readonly finishes?: true;
}
/** Whether the caller has the right to it at this moment, to edit the session or for a `save` maybe only to read it, from an object that holds the answer: the save itself asks. */
type MayNow = () => Access;
/** `reads` names, from a first look at the surface, texts a save will ask for, and so spares it starting over for them. */
interface Saved {
  readonly session: SessionId;
  readonly reads?: (surface: Surface) => readonly { readonly ref: string; readonly slot: string }[];
}
/** The caller of `ctx` is the author. Each answer that is not `ok` changed nothing, `alongside` included; what that throws reaches the caller as it is. */
/** A part with `asRead`: what it says of itself when Exo writes it back (live-write.ts). */
type Marked<Part> = Part extends { readonly ok: true } ? Part & { readonly asRead: string } : Part;
/** As many texts as `asRead` names at most; one more that is being typed in then counts as changed since, once it is written back. */
const TYPED = 40;
/** The part that `read` makes in the letters the longest `asRead` it can have leaves of an answer, and with it that. */
function marked<Read extends { readonly ok: true; readonly revision: number; readonly section: SectionPart }>(typing: readonly MidTyping[], read: (letters: number) => Read | { ok: false; reason: string }) {
  const [typed, ref] = [typing.slice(0, TYPED), "x".repeat(80)];
  // A revision so long stands for the few letters more that a count and a sum can have.
  const longest = partMark({ revision: Number.MAX_SAFE_INTEGER, section: { ref, blocks: [{ ref }, ...typed] } }, typed);
  const part = read(LETTERS - JSON.stringify({ asRead: longest }).length);
  return part.ok ? { ...part, asRead: partMark(part, typed) } : part;
}
export interface Surfaces<Rows> {
  /** Takes every edit with `alongside`, in one save, or none of it. The same author and id are taken once. */
  operate(asked: Asked, mayEdit: MayNow, ctx: ServerCtx, alongside?: Alongside<Rows>): Promise<Taken | SurfaceRefusal>;
  /** The whole surface for someone who `may` read it: its blocks in reading order with their words, from one save, the texts someone is typing in just now, and where someone typed last. It starts no text. Fails as busy while Pi Roam does not say. */
  read(session: SessionId, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; blocks: Shown[]; typing: MidTyping[]; typed?: LastTyped } | Unread>;
  /** The whole surface now and what became of it after revision `since`, read as `read` is: what a surface written back is compared with. */
  sinceRead(asked: { readonly session: SessionId; readonly since: number }, may: MayNow, ctx: ServerCtx): Promise<(SinceRead & { ok: true }) | Unread>;
  /**
   * What a turn of Exo's starts with, read as `read` is: the innermost section of the block `ref`, whole, and every section
   * there is. No section without a `ref`, or when that block is gone.
   */
  context(asked: { readonly session: SessionId; readonly ref?: string }, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; section: Section | null; index: IndexRow[] } | Unread>;
  /**
   * One part of a section, read as `read` is: a heading's own, any other block's innermost, or for null the opening content;
   * with `from` that block's, from it on. `after`: the `next` of the part before.
   */
  section(asked: { readonly session: SessionId; readonly after?: string | undefined } & ({ readonly ref: string | null } | { readonly from: string }), may: MayNow, ctx: ServerCtx): Promise<Marked<ReturnType<typeof sectionPart>>>;
  /** One part of the index of all sections and, after its last row, of the opening content, read as `read` is. `after` as in `section`. */
  index(asked: { readonly session: SessionId; readonly after?: string | undefined }, may: MayNow, ctx: ServerCtx): Promise<Marked<ReturnType<typeof indexPart>>>;
  /** One part of where `words` stand now, read as `read` is: in reading order, one match for each text and value that has them, upper and lower case alike, and of what stood `before` and does no more (stood-before.ts). `after`: the `next` of one of the two, which alone goes on. */
  search(asked: { readonly session: SessionId; readonly words: string; readonly after?: string | undefined }, may: MayNow, ctx: ServerCtx): Promise<({ ok: true } & Static<typeof Found>) | Unread>;
  /**
   * One part of the version `version` of this surface, for someone who `may` read the surface now: all its blocks in reading
   * order, or with `ref` or `from` that section as it was then. `after` as in `section`, for this version alone.
   */
  version(asked: { readonly session: SessionId; readonly version: string; readonly ref?: string | undefined; readonly from?: string | undefined; readonly after?: string | undefined }, may: MayNow, ctx: ServerCtx): Promise<ReturnType<typeof versionPart>>;
  /** The versions of this surface, the newest first, a part at a time, read as `read` is, each with what it changed since the one before. `after`: the `next` of the part before; `day`: from the last one of that day or before it on. */
  versions(asked: { readonly session: SessionId; readonly after?: string | undefined; readonly day?: string | undefined }, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; versions: ((VersionLine & Told) | UnreadableLine)[]; next: string | null } | Unread>;
  /**
   * Brings `version` back for a person, or with `ref` that block of it alone, as their one operation `id`, with its version. The surface as it
   * was just before has a version of its own first. Worked out on the surface as it is, anew when someone changes that meanwhile.
   * `refs`: the blocks it changed, in reading order; none, and no version, when all was so already. The same id is taken once.
   */
  bringBack(asked: { readonly session: SessionId; readonly id: string; readonly page: string; readonly version: string; readonly ref?: string | undefined }, may: { readonly read: MayNow; readonly edit: MayNow }, ctx: ServerCtx): Promise<(Taken & { refs: string[] }) | SurfaceRefusal>;
  /** The blocks someone removed that are not back, newest first, read as `read` is: one entry for a block with all that went inside it, `held`. No joined line, closed column or what an undo took away. */
  removed(session: SessionId, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; blocks: RemovedBlock[] } | Unread>;
  /** What Exo's latest round, with every round that shares a cause with it, did that is still its doing, read as `read` is. No `rounds` when Exo did nothing yet. */
  round(session: SessionId, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; rounds: number[]; blocks: RoundBlock[]; comments: ToldComment[]; responses?: Response[] } | Unread>;
  /** What Exo did for each act about the line `ref` that is still its doing, the oldest act first, read as `read` is. */
  responses(asked: { readonly session: SessionId; readonly ref: string }, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; responses: Response[] } | Unread>;
  /**
   * What stood in each of `blocks` at its revision `since` and what stands there now, in that order, read as `read` is.
   * Where someone was typing in a text at `since`, `before` has its words from before they began. `back`: what people took back
   * of Exo's after revision `backAfter` and did not undo since, each act by itself, the oldest first; none without it.
   * What stood in a block that was is then what that act left. `overruled`: Exo's values that a person's took the place of unseen after `backAfter` too; none without it.
   */
  changed(asked: { readonly session: SessionId; readonly blocks: readonly Since[]; readonly backAfter?: number }, may: MayNow, ctx: ServerCtx): Promise<{ ok: true; revision: number; blocks: ChangedState[]; back: TakenBack[]; overruled: NotTaken[] } | Unread>;
  /** Lets a suggestion of Exo's go, for everybody, if its value still stands beside the person's: no operation, no revision. */
  letGo(asked: Omit<Suggestion, "at"> & Pick<Asked, "session" | "page">, mayEdit: MayNow, ctx: ServerCtx): Promise<{ ok: true } | SurfaceRefusal>;
  /** Records one version of the surface now, or names the one this author has at its revision, with `alongside` in the same save. The same author and id are taken once. It waits for no text. */
  finish(asked: Pick<Asked, "session" | "id" | "page">, mayEdit: MayNow, ctx: ServerCtx, alongside?: AlongsideFinish<Rows>): Promise<(Taken & { version: string | null }) | SurfaceRefusal>;
  /**
   * Ends Exo's `round`, however its run ended: records one version of the surface when the round changed it since its last
   * one, else none, `version` null. Safe to call again. A round that goes on is ended again. A subagent's round is its own.
   */
  endRound(asked: { readonly session: SessionId; readonly round: number }, mayEdit: MayNow, ctx: ServerCtx): Promise<(Taken & { version: string | null }) | SurfaceRefusal>;
  /**
   * Saves rows of the caller's own for someone who `may` when the save begins and when it ends: no operation, no revision.
   * `write` may run more than once and only its last run is saved. What it or `reads` throws reaches the caller as it is,
   * and nothing is saved.
   */
  save<T>(asked: Saved, may: MayNow, ctx: ServerCtx, write: CallersSave<Rows, T>): Promise<{ ok: true; value: T } | SurfaceRefusal>;
  /** Takes away all that is kept of a session deleted for good. It may run more than once. */
  forget(session: SessionId, ctx: ServerCtx): Promise<void>;
}

/** Who writes: a person, or Exo as the worker of this very session. */
function authorOf(principal: PiRoamPrincipal | undefined, session: SessionId): Author | undefined {
  if (principal?.kind === "person") return { kind: "person", person: principal.person, name: principal.name };
  return principal?.kind === "worker" && principal.session === session ? { kind: "exo", session: principal.session } : undefined;
}

/** What was asked cannot be, whatever is on the surface. */
class Misasked extends Error {}
/** The page a change comes from, of the person signed in. Exo has none. */
function pageOf(principal: PiRoamPrincipal | undefined, session: SessionId, page: string | undefined): PageOf | null {
  if (principal?.kind === "person" && page !== undefined) return { session, person: principal.person, page };
  if (principal?.kind === "person") throw new Misasked("A person's change must name the page it comes from.");
  if (page !== undefined) throw new Misasked("Only a person's change comes from a page.");
  return null;
}

/** The first words an edit gives, each with its block. */
function given(edit: Edit): readonly { readonly ref: string; readonly text: string }[] {
  if (edit.do === "insert") return Object.values(edit.words).map((text) => ({ ref: edit.block.ref, text }));
  if (edit.do === "text" && edit.old === "") return [{ ref: edit.ref, text: edit.new }];
  if (edit.do === "turn") return Object.values(edit.words ?? {}).map((text) => ({ ref: edit.ref, text }));
  return edit.do === "value" ? (edit.words ?? []).map(({ ref = edit.ref, text }) => ({ ref, text })) : [];
}
/** What the exact edits write: one entry a text, its edits in the order given. Throws `Misasked` where no text can take what is asked. */
function planned(session: SessionId, edits: readonly Edit[]): TextWrite[] {
  const replaced = new Map<string, { place: TextPlace; replace: { old: string; new: string }[] }>();
  const made = new Set(edits.flatMap((edit) => (edit.do === "insert" ? [edit.block.ref] : [])));
  for (const edit of edits) {
    const split = given(edit).find(({ text }) => !text.isWellFormed());
    if (split !== undefined) throw new Misasked(`The words given for the block ${split.ref} hold half a character.`);
    if (edit.do !== "text") continue;
    if (made.has(edit.ref)) throw new Misasked(`The block ${edit.ref} is new in this operation: give it its words there.`);
    // First words are the document's to give, in `Save.words`: only the save sees whether the text is empty.
    if (edit.old === "") continue;
    const place = { session, ref: edit.ref, slot: edit.slot ?? "" };
    const text = replaced.get(nameOf(place)) ?? { place, replace: [] };
    text.replace.push({ old: edit.old, new: edit.new });
    replaced.set(nameOf(place), text);
  }
  return [...replaced.values()];
}

/**
 * Holds the store as long as the server runs. A save that the disk refuses ends the store's object, and Pi Roam starts it
 * again only when someone who holds it asks: every call on a surface does, once and first. So a disk that stays full costs one
 * start a call. A page that is opened then has nothing yet to call: it asks by itself (`useRefused`, surface-refused.tsx).
 */
const StoreKeeper = surfacesPlugin.local("store-keeper", { version: 1, params: {}, members: { wake: method(obj({})) } });
/** Throws while the store cannot be opened, for who makes what needs it. One that a refused save ended is started again. */
export async function assertOpens(ctx: ServerCtx): Promise<void> {
  try {
    (await ctx.get(StoreObject, {})).release();
  } catch {
    // Its keeper runs only once the store did: of one refused from the start there is none to wait for.
    const keeper = await ctx.get(StoreKeeper, {}, { readyTimeout: 1_000 });
    await keeper.wake({}, ctx).finally(() => { keeper.release(); });
    (await ctx.get(StoreObject, {})).release();
  }
}
const MAY_NOT_READ: Unread = { ok: false, reason: "You do not have the right to read this surface." };
/** How many versions one part of the list has at most. */
const LISTED = 50;
/** How often an act starts over because its texts moved underneath. */
const TRIES = 5;

/** The surface was changed since an act was worked out on it. */
class Outrun extends Error {}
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
 * `stillOpen` says from the caller's rows which page of a person has the surface: a page that lost it saves nothing more.
 * `rowsOf` makes the caller's row helpers, which each `alongside` and `save` is given. They hold the queries of `live` under that name: the plugin's own
 * unless a test has a store of its own.
 */
export function serveSurfaces<Rows extends Holding<typeof LIVE>>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, stillOpen: StillOpen<Rows>): Surfaces<Rows>;
export function serveSurfaces<const L extends Live, Rows extends Holding<L>>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, stillOpen: StillOpen<Rows>, live: L): Surfaces<Rows>;
export function serveSurfaces<Rows extends Forgetting>(host: ServerHost, rowsOf: (self: RowsSelf) => Rows, stillOpen: StillOpen<Rows>, live: Live = LIVE): Surfaces<Rows> {
  const Store = storeObject(live) as OwnStore;
  const store = serveStore(host, rowsOf, stillOpen, Store, (rows) => (Object.keys(live).length === 0 ? {} : (rows as unknown as { readonly live: object }).live));
  serveTexts(host, store);

  host.serve(StoreKeeper, (_params, self) => {
    const kept = self.get(Store, {});
    return {
      wake: () => {
        if (kept.state.value.kind === "failed") kept.retry();
        return Promise.resolve(null);
      },
    };
  });
  /** The store, held and running. */
  const holding = async (ctx: ServerCtx) => {
    const keeper = await ctx.get(StoreKeeper, {});
    await keeper.wake({}, ctx).finally(() => { keeper.release(); });
    return ctx.get(Store, {});
  };

  /** Runs `use` for the caller; whatever ends it without a save becomes the answer they are told. */
  const answering = async <T>(session: SessionId, ctx: ServerCtx, use: (author: Author) => Promise<T>): Promise<T | SurfaceRefusal> => {
    const held = await holding(ctx);
    const refusal = async (code: SurfaceRefusal["code"], say: string): Promise<SurfaceRefusal> => {
      const revision = code === "unreadable" ? 0 : await store.revision(session, ctx);
      return { ok: false, code, say, revision };
    };
    try {
      const author = authorOf(ctx.principal, session);
      if (author === undefined) return await refusal("denied", "Only a person or Exo writes on a surface. Nothing was changed.");
      return await use(author);
    } catch (error) {
      if (error instanceof Thrown) throw error.error;
      if (error instanceof Answered) return error.outcome as T;
      if (error instanceof Misasked) return await refusal("invalid", `${error.message} Nothing was changed.`);
      if (error instanceof Elsewhere) return await refusal("elsewhere", `${error.message} Nothing was changed.`);
      if (error instanceof NoAccess) return await refusal("denied", "You do not have the right to do this on this surface. Nothing was changed.");
      if (isUnanswered(error)) return await refusal("busy", "Pi Roam does not say now who may do this here. Nothing was changed; send it again.");
      if (error instanceof Unreadable) return await refusal("unreadable", `${error.message} Nothing was changed.`);
      if (error instanceof ActEnded) return await refusal("busy", `This could not be saved: ${error.message}. Nothing was changed; send it again.`);
      const refused = refusedAs(error);
      if (refused !== null) return await refusal(refused, `${(error as Error).message}. Nothing was changed; read ${refused === "gone" ? "the surface" : "the block"} again.`);
      throw error;
    } finally {
      held.release();
    }
  };
  const now = () => new Date().toISOString();
  const wrapped = (alongside: Alongside<Rows> | undefined): Alongside<Rows> | undefined =>
    alongside && ((tx, rows, made) => callers(() => alongside(tx, rows, made)));
  /** The texts `reads` names, from a first look at the surface. */
  const namedBy = async ({ session, reads }: Saved, ctx: ServerCtx): Promise<TextPlace[]> =>
    reads === undefined ? [] : (await store.read(session, ctx).then((surface) => callers(() => reads(surface)))).map(({ ref, slot }) => ({ session, ref, slot }));
  /** What `use` reads of the store for someone who `may` read before and after it, or why it cannot be read. */
  const reading = async <T extends object>(may: MayNow, ctx: ServerCtx, use: () => Promise<T>): Promise<(T & { ok: true }) | Unread> => {
    if (!isYes(may())) return MAY_NOT_READ;
    const held = await holding(ctx);
    try {
      const found = await use();
      return isYes(may()) ? { ...found, ok: true } : MAY_NOT_READ;
    } catch (error) {
      if (error instanceof Unreadable) return { ok: false, reason: error.message };
      throw error;
    } finally {
      held.release();
    }
  };

  const surfaces: Surfaces<Rows> = {
    operate: async ({ session, page, finishes, ...asked }, mayEdit, ctx, alongside) => {
      const outcome = await answering(session, ctx, async (author) => {
        const from = pageOf(ctx.principal, session, page);
        const writes = planned(session, asked.edits);
        const marks = asked.edits.flatMap((edit) => (edit.do === "split" && edit.at !== null ? [{ place: { session, ref: edit.ref, slot: "" }, at: edit.at as TextAnchor }] : []));
        const operation = { ...asked, author, time: now() };
        return store.ruling(session, async () => {
          const outcome = await untilTaken(TRIES, async ({ places, sets: ruled }) => {
            const { outcome: foreseen, asks, sets: guessed } = await store.foresee(session, operation, ctx);
            if (foreseen.ok ? foreseen.save === null : asks.length === 0) return foreseen;
            // The words an act changes or judges by are read in the same save as it. A refusal without them may be wrong: then a
            // save only looks, and what it would set comes with the next try.
            const sets = ruled ?? (foreseen.ok ? guessed : null);
            return together({ asked: [...asks, ...places], marks, writes: sets === null ? [] : [...writes, ...sets] }, ctx, (texts) => store.take(session, operation, texts, { sets, mayEdit, page: from, finishes, alongside: wrapped(alongside) }, ctx));
          }).catch((error: unknown) => {
            if (error instanceof Answered) return error.outcome as Outcome;
            throw error;
          });
          // A refusal comes without a save, which would ask for the right: who has none hears nothing of the document, and leaves no suggestion.
          if (!outcome.ok && !isYes(mayEdit())) throw new NoAccess("the caller may not do this here");
          return outcome;
        });
      });
      if (outcome.ok) return { ok: true, revision: outcome.revision, repeated: outcome.repeated };
      const { ok, code, say, revision } = outcome;
      return { ok, code, say, revision };
    },
    letGo: ({ session, page, ...one }, mayEdit, ctx) =>
      answering(session, ctx, async (author) => {
        if (author.kind !== "person") throw new Misasked("Only a person lets a suggestion go.");
        await store.letGo(session, one, { mayEdit, page: pageOf(ctx.principal, session, page) }, ctx);
        return { ok: true as const };
      }),
    read: async (session, may, ctx) => reading(may, ctx, () => store.shown(session, ctx)),
    sinceRead: async ({ session, since }, may, ctx) => reading(may, ctx, () => store.sinceRead(session, since, ctx)),
    removed: async (session, may, ctx) => reading(may, ctx, () => store.removed(session, ctx)),
    round: async (session, may, ctx) => reading(may, ctx, () => store.round(session, ctx)),
    responses: async ({ session, ref }, may, ctx) => reading(may, ctx, () => store.responses(session, ref, ctx)),
    changed: async ({ session, blocks, backAfter }, may, ctx) => reading(may, ctx, () => store.changed(session, blocks, backAfter, ctx)),
    context: async ({ session, ref }, may, ctx) => {
      const now = await surfaces.read(session, may, ctx);
      return now.ok ? { ok: true, revision: now.revision, ...contextOf(now.blocks, ref) } : now;
    },
    section: async ({ session, after, ...of }, may, ctx) => {
      const now = await surfaces.read(session, may, ctx);
      return now.ok ? marked(now.typing, (letters) => sectionPart(now, of, { letters, after })) : now;
    },
    index: async ({ session, after }, may, ctx) => {
      const now = await surfaces.read(session, may, ctx);
      return now.ok ? marked(now.typing, (letters) => indexPart(now, { letters, after })) : now;
    },
    search: async ({ session, words, after }, may, ctx) => {
      const now = await surfaces.read(session, may, ctx);
      if (!now.ok) return now;
      if (words.trim() === "") return { ok: false, reason: "Say which words to look for." };
      const cursor = stoodAfter(after, words);
      const LEFT = LETTERS - SAID_LETTERS - STOOD_LETTERS;
      const partIn = (letters: number) => (cursor === undefined ? searchPart(now, words, { letters, after }) : { ok: true as const, revision: now.revision, matches: [], next: null });
      const whole = partIn(LEFT);
      if (!whole.ok) return whole;
      // It asks once more whether they may read, after the last of its reads.
      return reading(may, ctx, async () => {
        const past = await pastOf(words, now.blocks, {
          steps: () => store.steps(session, ctx),
          operationsIn: (from, to) => store.operationsIn(session, from, to, ctx),
          gone: (ref) => store.gone(session, ref, ctx),
        });
        const before = after !== undefined && cursor === undefined ? { found: [], next: null } : await past.before({ letters: STOOD_LETTERS, after: cursor });
        const matches: Static<typeof Found>["matches"] = [];
        for (const match of whole.matches) {
          const wrote = await past.wrote(match);
          matches.push({ ...match, ...(wrote !== undefined && Object.keys(wrote).length > 0 && { wrote }) });
        }
        // Who and when take letters too: fewer matches then, the first of the same.
        const size = JSON.stringify(matches).length;
        const fewer = size > LEFT ? partIn(Math.max(LEAST, Math.floor((LEFT * LEFT) / size))) : whole;
        const part = fewer.ok ? fewer : whole;
        return { ...part, matches: matches.slice(0, part.matches.length), before };
      });
    },
    version: async ({ session, version, after, ...of }, may, ctx) => {
      const kept = await reading(may, ctx, async () => {
        const row = await store.version(session, version, ctx);
        // Also of another surface's: nothing says that there is one.
        if (row === null) return { part: { ok: false as const, reason: `This surface has no version ${JSON.stringify(version)}.` } };
        return { part: versionPart({ surface: session, id: version, row }, of, { letters: LETTERS, after }) };
      });
      return kept.ok ? kept.part : kept;
    },
    // All of it is made ready before `reading` asks for the last time whether they may read.
    versions: ({ session, after, day }, may, ctx) => reading(may, ctx, async () => {
      const { wholes, acts, more, versions: lines } = await store.versions(session, { after, day, most: LISTED }, ctx);
      const blocksOf = (n: number): Blocks | null => { const row = wholes[n]?.() ?? null; return row === null ? null : (savedIn(row)?.blocks ?? null); };
      const versions: ((VersionLine & Told) | UnreadableLine)[] = [];
      let was = more ? blocksOf(lines.length) : [];
      for (const [n, line] of [...lines.entries()].reverse()) {
        const [before, is] = [was, blocksOf(n)];
        was = is;
        if ("unreadable" in line) {
          versions.unshift(line);
          continue;
        }
        const act = line.cause === null ? undefined : acts.get(line.cause);
        const about = act?.ref ?? null;
        versions.unshift({
          ...line,
          did: before === null || is === null ? null : whatChanged(before, is),
          for: act === undefined ? null : { kind: act.kind, name: act.name, words: about === null ? null : (wordsOf(about, is ?? []) ?? wordsOf(about, before ?? [])) },
        });
        // A large surface takes a while: others are served between two of its versions.
        await setImmediate();
      }
      return { versions, next: more ? (versions.at(-1)?.id ?? null) : null };
    }),
    bringBack: ({ session, id, page, version, ref }, may, ctx) =>
      answering(session, ctx, async (author) => {
        if (author.kind !== "person") throw new Misasked("Only a person brings a version back.");
        if (!isYes(may.edit())) throw new NoAccess("the caller may not do this here");
        const taken = async (repeated: boolean) => {
          const act = await store.operation(session, author, id, ctx);
          return act && { ok: true as const, revision: act.revision, repeated, refs: act.changed.map((one) => one.ref) };
        };
        const saved = await store.version(session, version, ctx);
        if (saved === null) throw new Misasked(`This surface has no version ${JSON.stringify(version)}.`);
        const old = savedIn(saved);
        if (old === null) throw new Unreadable(`The version ${version} cannot be read: what is stored of it is not whole.`);
        for (let left = TRIES; left > 0; left--) {
          const before = await taken(true);
          if (before !== null) return before;
          const now = await surfaces.read(session, may.read, ctx);
          if (!now.ok) throw new Unreadable(now.reason);
          const told = backEdits(now, old.blocks, ref);
          if (!told.ok) return { ok: false as const, code: "invalid" as const, say: told.reason, revision: now.revision };
          if (told.edits.length === 0) {
            // Recorded too: sent again once others wrote, it would bring back what stands no more.
            const isTaken = await store.changedNothing(session, { id, author, time: new Date().toISOString(), revision: now.revision }, { mayEdit: may.edit, page: pageOf(ctx.principal, session, page) }, ctx);
            if (isTaken) return { ok: true as const, revision: now.revision, repeated: false, refs: [] };
            continue;
          }
          const operation = { id, seen: now.revision, asWas: true as const, edits: told.edits };
          // What the document refuses here it refuses whatever the words are, so nothing is recorded for it.
          const { outcome } = await store.foresee(session, { ...operation, author, time: "" }, ctx);
          if (outcome.revision > now.revision + (outcome.ok ? 1 : 0)) continue;
          if (!outcome.ok) return { ok: false as const, code: outcome.code, say: outcome.say, revision: outcome.revision };
          const kept = await surfaces.finish({ session, id: `before ${id} at ${String(now.revision)}`, page }, may.edit, ctx);
          if (!kept.ok) return kept;
          // Another act has that id, and what stands now would be in no version.
          if (kept.version === null) throw new Misasked("The name of this act was used before; bring the version back under a new one.");
          if (kept.revision !== now.revision) continue;
          try {
            const done = await surfaces.operate({ session, page, finishes: true, ...operation }, may.edit, ctx, (_tx, _rows, { revision }) => {
              if (revision !== now.revision + 1) throw new Outrun();
            });
            if (done.ok) return (await taken(done.repeated)) ?? { ...done, refs: [] };
            // On the surface it was worked out on it is a real no; on a later one it was too late.
            if (done.revision === now.revision || !["changed", "gone", "moved", "place", "kept", "invalid"].includes(done.code)) return done;
          } catch (error) {
            if (!(error instanceof Outrun)) throw error;
          }
        }
        throw new ActEnded("others are changing the surface just now");
      }),
    finish: async ({ session, id, page }, mayEdit, ctx, alongside) => {
      const outcome = await answering(session, ctx, (author) =>
        store.finish(session, { id, author, time: now() }, { mayEdit, page: pageOf(ctx.principal, session, page), alongside: alongside && ((...args) => callers(() => alongside(...args))) }, ctx));
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated, version: outcome.version } : outcome;
    },
    endRound: async ({ session, round }, mayEdit, ctx) => {
      const outcome = await answering(session, ctx, async (author) => {
        if (author.kind !== "exo") throw new Misasked("Only Exo ends a round of its own.");
        return store.endRound(session, { round, author, time: now() }, mayEdit, ctx);
      });
      return outcome.ok ? { ok: true, revision: outcome.revision, repeated: outcome.repeated, version: outcome.version } : outcome;
    },
    save: async ({ session, ...asked }, may, ctx, write) =>
      answering(session, ctx, async () => {
        const named = await namedBy({ session, ...asked }, ctx);
        return untilTaken(TRIES, async ({ places }) => ({
          ok: true as const,
          value: await together({ asked: [...named, ...places] }, ctx, (texts) =>
            store.save(session, may, texts, (tx, rows, seen) => callers(() => write(tx, rows, seen)), ctx)),
        }));
      }),
    forget: async (session, ctx) => {
      const held = await holding(ctx);
      await held.forget({ session }, ctx).finally(() => { held.release(); });
    },
  };

  type Admitting = Pick<ServerSelf, "get" | "derive">;
  const admit = ({ session }: { readonly session: SessionId }, principal: PiRoamPrincipal, self: Admitting) =>
    self.derive([letIn(self, session, principal)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface")));
  host.serve(
    SurfaceDocument,
    ({ session }, principal, _admitted, self) => {
      const { heads, newest, suggested, state } = self.get(Store, {});
      const mayEdit = mayLive(self, session, principal, "edit");
      return {
        live: self.derive(
          [self.liveQuery(heads.of, { session }, { first: 1 }), self.liveQuery(newest.of, { session }, { first: NEWEST }), mayEdit, suggested, state],
          ([head, last, may, all, { kind }]) => ({ ...followed(head.rows[0]?.body, last.rows), ...(kind === "failed" ? { problem: "This surface could not be saved. What was saved before is still there." } : {}), mayEdit: may === "no answer" ? null : may === "yes", suggestions: all[session] ?? [] }),
        ),
        operate: ({ edits, ...rest }, ctx) => surfaces.operate({ ...rest, session, edits: edits as Edit[] }, () => mayEdit.value, ctx),
        letGo: (asked, ctx) => surfaces.letGo({ ...asked, session }, () => mayEdit.value, ctx),
        finish: (asked, ctx) => surfaces.finish({ ...asked, session }, () => mayEdit.value, ctx),
        // It changes nothing on the surface: an Exo that lost the right to edit meanwhile still leaves the version of its changes.
        endRound: ({ round }, ctx) => surfaces.endRound({ session, round }, () => "yes", ctx),
        version: async ({ id }, ctx) => {
          const held = await holding(ctx);
          return (await store.version(session, id, ctx).finally(() => { held.release(); })) as never;
        },
        // Whoever holds this object was let in to read, and is put out at a real no: silence takes nothing from them.
        read: async (ctx) => {
          const now = await surfaces.read(session, () => "yes", ctx);
          return now.ok ? { ok: true, revision: now.revision, blocks: now.blocks } : now;
        },
        removed: (ctx) => surfaces.removed(session, () => "yes", ctx),
        round: (ctx) => surfaces.round(session, () => "yes", ctx),
        responses: ({ ref }, ctx) => surfaces.responses({ session, ref }, () => "yes", ctx),
        changes: ({ since }, ctx) => reading(() => "yes", ctx, () => store.changes(session, since, ctx)),
      };
    },
    { admit },
  );
  host.serve(
    SurfaceWords,
    ({ session, ref, slot, page }, principal, _admitted, self) => {
      const mayEdit = mayLive(self, session, principal, "edit");
      const text = textFor(self, { session, ref, slot }, callerOfPrincipal(principal), { author: authorOf(principal, session), page: principal.kind === "person" ? { session, person: principal.person, page } : null, mayWrite: mayEdit });
      return {
        ...text,
        wordsEdit: async (args: Parameters<typeof text.wordsEdit>[0], ctx: ServerCtx) => {
          (await holding(ctx)).release();
          return text.wordsEdit(args, ctx);
        },
      };
    },
    {
      // Pi Roam's text reads its log as it starts, so nobody is let in before the log has loaded.
      admit: ({ session, ref, slot }, principal, self: Admitting) =>
        self.derive([letIn(self, session, principal), logLoaded(self, { session, ref, slot })], ([yes]) =>
          yes ? allow({}) : deny("exosurface: no access to this surface")),
    },
  );
  return surfaces;
}
