// What is done on a session's live document, on the server: a person's acts for Exo, and Exo's reading and changes. Each is one save
// of the document's store; the rows beside it are made here, by `rowsOf`.
import { isDeepStrictEqual } from "node:util";
import { allow, ChordError, deny, forbidden, invalid, SessionRequests, type SessionId, type Static } from "@earendil-works/pi-roam/v1";
import { RequestOutcomeOf } from "@earendil-works/pi-roam/v1/server";
import type { Block, Shown, Surface } from "../roam-page-code/built/live-document.js";
import { startPart, workedIn } from "../roam-page-code/built/live-sections.js";
import { writeEdits } from "../roam-page-code/built/live-write.js";
import { asData, withData } from "./act-data.ts";
import { SurfaceActs } from "./contract.ts";
import { type Asked, type Dispatch, dispatchesOf, pickText, pressText } from "./dispatch.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import type { Message } from "./editor/threads.ts";
import { HoldingMost, wordsSought } from "./holding-most.ts";
import { changeEdits, insertEdits, markEdits, moveEdits, removeEdits, starting, threadWritten, valueEdits, type Write, writtenBack } from "./exo-form.ts";
import { cursorsOf } from "./exo-cursor.ts";
import { changesOf, knownOf, withChanges } from "./finished.ts";
import { isUnanswered, isYes, letIn, mayLive } from "./access.ts";
import { openPagesOf } from "./open-page.ts";
import { pausesOf } from "./pause.ts";
import type { ServerHost, ServerTx } from "./server-host.ts";
import { SAYS } from "./report.ts";
import { WayBack } from "./way-back/server.ts";
import { StoppedActs } from "./home/trash/stopped-acts.ts";
import { TrashStore } from "./home/trash/store.ts";
import { serveTrashedPage } from "./home/trash/trashed-page.ts";
import { servePlace } from "./surface-place.ts";
import { type CallersSave, Elsewhere, type RowsSelf, type SaveNow } from "./surface-store.ts";
import { serveSurfaces, type StillOpen, type SurfaceEdit, type Surfaces } from "./surfaces.ts";
import { serveThreads } from "./surface-threads.ts";
import { threadsOf } from "./threads-store.ts";
import { turnsOf } from "./turns.ts";
import { whenOf } from "./when.ts";

type Words = SaveNow["words"];

/** The rows that are saved with a change of the surface, or in a save of their own beside it. */
const rowsOf = (self: RowsSelf) => {
  const pauses = pausesOf(self);
  const turns = turnsOf(self);
  /** Every helper whose rows are a session's own: what is named here goes when the session is deleted. */
  const own = {
    cursors: cursorsOf(self),
    dispatches: dispatchesOf(self, pauses.standing, async (session, ctx) => (await (await ctx.get(TrashStore, {})).due({ session }, ctx)) !== null, turns.letGo, async (session, ctx) => { await (await ctx.get(WayBack, {})).settled({ session }, ctx); }),
    known: knownOf(self),
    pages: openPagesOf(self),
    pauses,
    turns,
    threads: threadsOf(self),
  };
  return {
    ...own,
    live: { ...own.cursors.live, ...own.pages.live, ...own.pauses.live, ...own.dispatches.live, undelivered: own.turns.undelivered, ...own.threads.live },
    forget: (tx: ServerTx, session: SessionId) => { for (const rows of Object.values(own)) rows.forget(tx, session); },
  };
};

/** Which page of a person has the surface, by the claims (open-page.ts). */
const stillOpen: StillOpen<ReturnType<typeof rowsOf>> = (tx, { pages }, page) => pages.stillOpen(tx, page);

/** Why an act starts nothing, for the person. */
class NoAct extends Error {}
/** What an act was about to tell, or to change, is not so any more: others kept theirs, or paused Exo, or changed the surface since it was worked out. */
class Outrun extends Error {}
/** How often an act is worked out anew because it was outrun. */
const TRIES = 5;

interface NotActed { ok: false; again: boolean; say: string }
type Answer = { ok: true } | NotActed;
const refused = ({ code, say }: { readonly code: string; readonly say: string }): NotActed => ({ ok: false, again: code === "busy", say });
/** An act that is kept, also when it is delivered again after it was dropped (dispatch.ts): then the person hears why it started nothing. */
const kept = ({ dropped }: Pick<Dispatch, "dropped">): Answer => (dropped === undefined ? { ok: true } : { ok: false, again: false, say: SAYS[dropped] });
const UNANSWERED: NotActed = { ok: false, again: true, say: "Pi Roam does not say now who may do this here. Exo was not asked; send it again." };
/** The blocks Exo's edits are about. */
const editedBy = (edits: readonly SurfaceEdit[]) => edits.flatMap((edit) => (edit.do === "insert" ? [edit.block.ref] : "ref" in edit ? [edit.ref] : []));
/** The last block of those that the edits leave there. */
const lastOf = (edits: readonly SurfaceEdit[]) => editedBy(edits.filter((edit) => edit.do !== "remove" && edit.do !== "join")).at(-1);

/** Answers how a deleted session's surface is taken away. */
export function serveActs(host: ServerHost): Pick<Surfaces<unknown>, "forget"> {
  /** The running store's, for what is kept outside a save of it. */
  let cursors: ReturnType<typeof cursorsOf> | undefined;
  let dispatches: ReturnType<typeof dispatchesOf> | undefined;
  let pages: ReturnType<typeof openPagesOf> | undefined;
  const surfaces = serveSurfaces(host, (self) => {
    const rows = rowsOf(self);
    ({ cursors, dispatches, pages } = rows);
    return rows;
  }, stillOpen);
  servePlace(host, surfaces);
  serveTrashedPage(host, surfaces);
  host.serve(StoppedActs, () => ({
    stop: async ({ session }, ctx) => {
      await dispatches?.stopAll(session, ctx);
      await (await ctx.get(WayBack, {})).stop({ session }, ctx);
      return null;
    },
    people: async ({ session }, ctx) => (await pages?.people(session, ctx)) ?? [],
  }));
  serveThreads(host, surfaces, stillOpen);
  host.serve(
    SurfaceActs,
    ({ session }, caller, _admitted, self) => {
      const mayRead = mayLive(self, session, caller, "read");
      const mayEdit = mayLive(self, session, caller, "edit");
      /** Exo reads there: kept beside the answer, which neither waits for it nor fails with it. */
      const reads = (ref: string | undefined): void => {
        if (caller.kind === "worker" && ref !== undefined) cursors?.read(session, ref);
      };
      /** Those of a turn's acts that are not over. One that is alone is not looked up. */
      const openOf = async (causes: readonly CauseId[] = [], ctx: Parameters<typeof surfaces.save>[2]): Promise<readonly Pick<Dispatch, "cause" | "kind" | "ref" | "about">[]> => {
        if (causes.length < 2) return [];
        const open = await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { dispatches }) => dispatches.openOf(tx, session, causes));
        return open.ok ? open.value : [];
      };
      /** The act a change is for: the one Exo names, else the only one of its turn that is not over. With none open it is the first, which is refused. */
      const actFor = async (named: string | undefined, first: CauseId | undefined, causes: readonly CauseId[] = [], ctx: Parameters<typeof surfaces.save>[2], late: Late = []): Promise<CauseId | undefined> => {
        if (named !== undefined) return actNamed(named, [...causes, ...late.flat()]);
        // In a turn with no act of its own it is for the one its report goes back to.
        if (first === undefined && late.length > 0) {
          const owed = await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { dispatches }) => owedIn(tx, dispatches, session, late));
          const [one, ...more] = owed.ok ? owed.value.filter(({ kind }) => kind !== "edit") : [];
          if (one !== undefined && more.length > 0) throw invalid("args", severalOpen([one, ...more]));
          return one?.cause;
        }
        const [one, ...more] = await openOf(causes, ctx);
        if (one !== undefined && more.length > 0) throw invalid("args", severalOpen([one, ...more]));
        return one?.cause ?? first;
      };
      /** The acts of its reports, each with the newest in its thread. */
      const lateNow = async (late: Late | undefined, ctx: Parameters<typeof surfaces.save>[2]): Promise<Late> => {
        if (late === undefined || late.length === 0) return [];
        const now = await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { dispatches }) => Promise.all(late.map((causes) => dispatches.withNewest(tx, session, causes))));
        return now.ok ? now.value : late;
      };
      interface Draw<Asked> { readonly id: string; readonly round: number; readonly cause?: CauseId | undefined; readonly causes?: readonly CauseId[] | undefined; readonly late?: Late | undefined; readonly asked: Asked }
      const draw = async <Asked extends { readonly revision: number; readonly answers?: string | undefined; readonly why?: string | undefined }>(
        { id, round, cause: first, causes, late: brought, asked }: Draw<Asked>, editsOf: (asked: Asked) => SurfaceEdit[], ctx: Parameters<typeof surfaces.operate>[2], on?: number,
      ) => {
        if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws this way");
        const late = await lateNow(brought, ctx);
        const cause = await actFor(asked.answers, first, causes, ctx, late);
        const beside = besideOf(cause, causes, late);
        const operation = { id, round, seen: asked.revision, why: asked.why, edits: editsOf(asked) };
        // One of a report is a doing of its own: what Exo did in the act's own turn is not taken back with it.
        const told = await surfaces.operate({ session, ...operation, ...(cause !== undefined && beside === undefined && { cause }) }, () => mayEdit.value, ctx,
          async (tx, { cursors, dispatches, known, turns }, { revision }) => {
            // Its edits were worked out on revision `on`, and hold for no other.
            if (on !== undefined && revision !== on + 1) throw new Outrun();
            if (cause !== undefined && beside === undefined) await dispatches.stillOn(tx, session, cause);
            known.know(tx, session, editedBy(operation.edits), revision);
            if (beside !== undefined) await turns.landed(tx, session, operation.round, beside, "drew");
            else if (cause !== undefined) {
              dispatches.drew(tx, session, cause);
              await turns.drew(tx, session, operation.round, cause);
            }
            cursors.put(tx, session, lastOf(operation.edits), "writing");
          });
        if (!told.ok) throw invalid("args", told.say);
        // What someone else changed in between Exo has not read: it goes on from what it saw, and its own changes never count against it.
        return { revision: told.revision === asked.revision + 1 ? told.revision : asked.revision };
      };
      /** Exo's sections written back: what is different from what it read, as one change, worked out anew when someone was quicker. */
      const write = async ({ asked: { parts, answers, why }, ...change }: Draw<Static<typeof Write>>, ctx: Parameters<typeof surfaces.operate>[2]) => {
        if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws this way");
        const back = writtenBack(parts);
        if (!back.ok) throw invalid("args", back.reason);
        const asked = { revision: back.seen, answers, why };
        for (let left = TRIES; left > 0; left--) {
          const now = answered(await surfaces.sinceRead({ session, since: back.seen }, () => mayRead.value, ctx));
          // Sent again after it was taken: the same id is answered as it was, whatever it would come to now.
          if (now.later.some(({ id }) => id === change.id)) return draw({ ...change, asked }, () => [], ctx);
          const told = writeEdits(now, back.sections, { kind: "exo", session }, back.parts);
          if (!told.ok) throw invalid("args", told.reason);
          if (told.edits.length === 0) return { revision: back.seen };
          try {
            return await draw({ ...change, asked }, () => told.edits, ctx, now.revision);
          } catch (error) {
            if (!(error instanceof Outrun)) throw error;
          }
        }
        throw invalid("args", "Others are changing the surface just now. Nothing was changed; send it again.");
      };
      type SaveCtx = Parameters<typeof surfaces.save>[2];
      /** Keeps what Exo's worker tells of its turn. It changes nothing on the surface: an Exo that may only read it loses no words. */
      const ofTurn = async <T,>(keep: CallersSave<ReturnType<typeof rowsOf>, T>, ctx: SaveCtx): Promise<{ readonly kept: true; readonly value: T } | { readonly kept: false }> => {
        if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo tells of its turns");
        const told = await surfaces.save({ session }, () => mayRead.value, ctx, keep);
        if (told.ok) return { kept: true, value: told.value };
        if (told.code !== "busy") throw invalid("args", told.say);
        return { kept: false };
      };
      /** Runs an act of a person's: who acts is the signed-in caller, never anything the page says. Its no is their answer. */
      const byCaller = async <Done extends { ok: true }>(act: (by: Pick<Dispatch, "person" | "name">) => Promise<Done | NotActed>): Promise<Done | NotActed> => {
        if (caller.kind !== "person") throw forbidden("exosurface: only a person acts this way");
        try {
          return await act({ person: caller.person, name: caller.name });
        } catch (error) {
          if (isUnanswered(error)) return UNANSWERED;
          if (error instanceof NoAct) return { ok: false, again: false, say: error.message };
          throw error;
        }
      };
      type Act = Pick<Dispatch, "cause" | "kind" | "person" | "name"> & { readonly page: string };
      interface Asks {
        /** The blocks it is about, none for the whole surface: Exo gets their sections. */
        readonly refs: readonly string[];
        readonly reads?: (surface: Surface) => ReturnType<typeof offered>["reads"];
        /** What Exo is asked, in the save that keeps the act; throws why it is not. */
        readonly ask: (now: SaveNow, tx: ServerTx, rows: ReturnType<typeof rowsOf>) => Promise<Asked>;
      }
      /** Keeps an act for Exo, once. Up to revision `seen` nothing that was taken back is left to tell. */
      const keep = async ({ page, ...act }: Act, { reads, ask }: Asks, seen: number, ctx: SaveCtx): Promise<Answer> => {
        const told = await surfaces.save({ session, ...(reads && { reads }) }, () => mayEdit.value, ctx, (tx, rows, now) =>
          rows.dispatches.keep(tx, { session, ...act }, async () => {
            if (!(await stillOpen(tx, rows, { session, person: act.person, page }))) throw new Elsewhere();
            const asked = await ask(now, tx, rows);
            await rows.known.toldBack(tx, session, seen);
            return asked;
          }));
        return told.ok ? kept(told.value) : refused(told);
      };
      interface Finished {
        readonly at?: number | undefined;
        readonly finished?: readonly string[] | undefined;
      }
      type Alongside = (tx: ServerTx, rows: ReturnType<typeof rowsOf>) => Promise<void>;
      /** An act that changes the surface too. */
      interface Changes {
        readonly asked: Asked;

        /** Saves `alongside` with the change, or neither. */
        readonly save: (alongside: Alongside) => ReturnType<typeof surfaces.operate>;
      }
      /** `change`: works it out, anew in each try. `refs` as in `Asks`. */
      interface Changing {
        readonly refs: readonly string[];
        readonly change: () => Promise<Changes>;
      }
      /** The person's words for the whole surface, and where they are to stand on it as a line. */
      type OnLine = Readonly<{ text: string; line: Readonly<{ ref: string; parent: string | null; before: string | null }> }>;
      /** Saves `alongside` with the request's line, a new one, or neither. */
      const putLine = async ({ text, line: { ref, parent, before } }: OnLine, { cause, page, at }: Pick<Act, "cause" | "page"> & { readonly at: number }, ctx: SaveCtx, alongside: Alongside) => {
        const put: SurfaceEdit = { do: "insert", block: { ref, type: "text", text: true, value: { as: "plain" } }, words: { "": text }, parent, before };
        const told = await surfaces.operate({ session, id: `line of ${cause}`, page, seen: at, finishes: true, edits: [put] }, () => mayEdit.value, ctx, async (tx, rows, { revision }) => {
          await alongside(tx, rows);
          rows.known.know(tx, session, [ref], revision);
        });
        const isPlaceGone = !told.ok && (told.code === "place" || told.code === "gone");
        return isPlaceGone ? { ...told, say: "The place for your line is no longer on the surface. Nothing was sent." } : told;
      };
      /**
       * Keeps an act with what its person finished before it, and what was taken back of Exo's since it last heard of that: one
       * version, one row, one turn, saved together or not at all. With none of it an act is kept alone, and a look not at all:
       * then it answers null, also when something was taken back, which starts no turn. An act that is `Changing`
       * is always kept, together with its change; a version of what was finished is recorded just before, as the surface was without it.
       */
      const keepFinished = async ({ page, ...by }: Act, { at = 0, finished = [] }: Finished, asks: Asks | Changing, ctx: SaveCtx): Promise<Answer | null> => {
        const act = { session, ...by };
        const isLook = act.kind === "edit";
        const reads = "ask" in asks ? asks.reads : undefined;
        const refs = [...new Set(finished)];
        for (let left = TRIES; left > 0; left--) {
          const seen = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, rows) => {
            const before = await rows.dispatches.kept(tx, act);
            if (before) return { before };
            if (!(await stillOpen(tx, rows, { session, person: act.person, page }))) throw new Elsewhere();
            if (isLook && (await rows.pauses.standing(tx, session))) return {};
            return { since: await rows.known.since(tx, session, refs), backAfter: await rows.known.backAfter(tx, session) };
          });
          if (!seen.ok) return refused(seen);
          const { before, since, backAfter } = seen.value;
          if (before) return kept(before);
          if (since === undefined) return null;
          const now = await surfaces.changed({ session, blocks: since, backAfter }, () => mayRead.value, ctx);
          if (!now.ok) return { ok: false, again: false, say: `${now.reason} Exo was not asked.` };
          if (now.revision < at) return { ok: false, again: false, say: "The surface does not have this change. Exo was not asked." };
          if (isLook && changesOf(now.blocks).refs.length === 0) return null;
          const told = changesOf(now.blocks, now.back, by.person, now.overruled);
          if (told.changes.length === 0 && "ask" in asks) return keep({ page, ...by }, asks, now.revision, ctx);
          // An edit is about the first block it names, or the whole surface when that one is gone.
          const [first = null] = now.blocks.flatMap(({ ref, now }) => (ref === finished[0] && now !== null ? [ref] : []));
          const own = "ask" in asks ? asks : await asks.change();
          try {
            const beside = async (tx: ServerTx, rows: ReturnType<typeof rowsOf>, version: string | null, asks: () => ReturnType<Asks["ask"]>) => {
              const isOutrun = !isDeepStrictEqual(await rows.known.since(tx, session, refs), since) || (await rows.known.backAfter(tx, session)) !== backAfter || (isLook && (await rows.pauses.standing(tx, session)));
              if (isOutrun) throw new Outrun();
              await rows.dispatches.keep(tx, act, async () => {
                const { text, ...asked } = await asks();
                return { ...asked, ...(isLook && { ref: first }), text: told.changes.length === 0 ? text : withChanges(text, told.changes, version) };
              });
              // What someone changed in a block after it was taken back is not told until it is finished.
              for (const { at, blocks } of now.back) rows.known.know(tx, session, blocks.map(({ ref }) => ref), at);
              rows.known.know(tx, session, told.refs, now.revision);
              await rows.known.toldBack(tx, session, now.revision);
            };
            // A finish's id is one of its own among all of the person's: no operation of a page's is called so.
            const finish = (alongside?: Parameters<typeof surfaces.finish>[3]) => surfaces.finish({ session, id: `finished before ${act.cause}`, page, ...(reads && { reads }) }, () => mayEdit.value, ctx, alongside);
            let recorded: string | null = null;
            if (!("ask" in own) && told.changes.length > 0) {
              const made = await finish();
              if (!made.ok) return refused(made);
              recorded = made.version;
            }
            const done = "ask" in own
              ? await finish((tx, rows, made, inSave) => beside(tx, rows, made.version, () => own.ask(inSave, tx, rows)))
              : await own.save((tx, rows) => beside(tx, rows, recorded, () => Promise.resolve(own.asked)));
            if (done.ok) return { ok: true };
            if (done.code === "elsewhere") throw new Elsewhere();
            return refused(done);
          } catch (error) {
            if (!(error instanceof Outrun)) throw error;
          }
        }
        return { ok: false, again: true, say: "Others are finishing changes here just now. Exo was not asked; send it again." };
      };
      /** Keeps an act that is no look: it always starts its turn. */
      const keepWith = async (act: Act, before: Finished, asks: Asks, ctx: SaveCtx): Promise<Answer> => (await keepFinished(act, before, asks, ctx)) ?? { ok: true };
      return {
        pause: async ({ page, paused }, ctx) => {
          if (caller.kind !== "person") throw forbidden("exosurface: only a person pauses Exo");
          const { person } = caller;
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, rows) => {
            if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
            if (!paused && (await rows.pauses.standing(tx, session))) await rows.dispatches.giveUp(tx, session);
            rows.pauses.set(tx, session, paused);
            return (paused ? await rows.dispatches.looksNotBegun(tx, session) : await rows.dispatches.toCallBack(tx, session))?.length !== 0;
          });
          if (!told.ok) return refused(told);
          // Beside the answer, which waits for it a moment only: the session's worker may be slow, or start anew.
          if (told.value) await dispatches?.callBack(session, ctx);
          return { ok: true };
        },
        look: ({ cause, page, ...before }, ctx) =>
          byCaller(async (by) => (await keepFinished({ kind: "edit", cause, ...by, page }, before, {
            refs: [],
            ask: () => Promise.resolve({ ref: null, text: `${by.name} finished a change on the surface.` }),
          }, ctx)) ?? { ok: true }),
        press: ({ cause, ref, page, ...before }, ctx) =>
          byCaller((by) => keepWith({ kind: "press", cause, ...by, page }, before, {
            refs: [ref],
            reads: (surface) => offered(surface, ref).reads,
            ask: async (now) => ({ ref, text: pressed(await now.surface(), ref, (of, slot) => now.words(of, slot)) }),
          }, ctx)),
        pick: ({ cause, page, ref, picked, at = 0, finished }, ctx) =>
          byCaller(async (by) => {
            const operation = { session, id: cause, page, seen: at };
            const told = await keepFinished({ kind: "choice", cause, ...by, page }, { at, finished }, { refs: [ref], change: async () => {
              const now = await surfaces.read(session, () => mayRead.value, ctx);
              if (!now.ok) throw new NoAct(`${now.reason} Nothing was sent.`);
              const text = pickedIn(now.blocks, ref, picked);
              // As this save leaves it: on any other revision it is worked out anew.
              const after = { ...now, revision: now.revision + 1, blocks: now.blocks.map((block) => (block.ref === ref ? { ...block, value: { ...block.value, picked } } : block)) };
              return {
                asked: { ref, text },
                save: (alongside) => surfaces.operate({ ...operation, finishes: true, edits: [{ do: "value", ref, field: "picked", value: picked }] }, () => mayEdit.value, ctx, async (tx, rows, { revision }) => {
                  if (revision !== after.revision) throw new Outrun();
                  await alongside(tx, rows);
                  rows.known.know(tx, session, [ref], revision);
                }),
              };
            } }, ctx);
            if (told?.ok === false) return told;
            // Taken by now, also when it was sent before: asked again, it only says in which revision.
            const taken = await surfaces.operate({ ...operation, edits: [] }, () => mayEdit.value, ctx);
            return taken.ok ? { ok: true, revision: taken.revision } : refused(taken);
          }),
        request: ({ cause, page, text, ref, about, line, ...before }, ctx) =>
          byCaller(async (by) => {
            const act: Act = { kind: "request", cause, ...by, page };
            const asks: Asks = {
              refs: about ?? (ref === null ? [] : [ref]),
              ask: async (now) => {
                if (text.trim() === "") throw new NoAct("The request is empty. Nothing was sent.");
                if (ref !== null && !(await now.surface()).blocks.has(ref)) throw new NoAct("This block is no longer on the surface. Nothing was sent.");
                if (about !== undefined) {
                  const { blocks } = await now.surface();
                  if (!about.every((one) => blocks.has(one))) throw new NoAct("A block you selected is no longer on the surface. Nothing was sent.");
                }
                return { ref, text, said: text, ...(about !== undefined && { about }) };
              },
            };
            if (about !== undefined && (ref !== null || line !== undefined)) throw invalid("args", "a request with `about` has no ref and no line");
            if (line === undefined) return keepWith(act, before, asks, ctx);
            if (ref !== null) throw invalid("args", "a request with a line is about the whole surface");
            if (text.trim() === "") throw new NoAct("The request is empty. Nothing was sent.");
            return (await keepFinished(act, before, { refs: [], change: () => Promise.resolve({
              asked: { ref: null, said: text, text: withData(text, "surface-line", { ref: line.ref }) },
              save: (alongside) => putLine({ text, line }, { cause, page, at: before.at ?? 0 }, ctx, alongside),
            }) }, ctx)) ?? { ok: true };
          }),
        comment: ({ cause, page, message, text, on, ...before }, ctx) =>
          byCaller(async (by) => {
            let ref: string | null;
            if ("block" in on) ref = on.block;
            else {
              // A thread stays on its block; Exo is told the line that block's words are in now, none when it is gone.
              const there = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, { threads }, now) => {
                const about = await threads.about(tx, session, on.thread);
                return about && { ref: await now.standsAt(about.thread.block) };
              });
              if (!there.ok) return refused(there);
              if (there.value === null) throw new NoAct("That thread is no longer there. Nothing was sent.");
              ({ ref } = there.value);
            }
            return keepWith({ kind: "comment", cause, ...by, page }, before, {
              refs: ref === null ? [] : [ref],
              ask: async (now, tx, { threads }) => {
                // Read before the message is put there: a save does not see what it writes itself.
                const about = "block" in on ? null : await threads.about(tx, session, on.thread);
                const others = "block" in on ? await threads.openOn(tx, session, on.block) : (about?.others ?? []);
                const act = { id: cause, at: Date.now(), author: { kind: "person", ...by }, message, text } as const;
                const there = about?.thread.messages.find(({ id }) => id === message);
                // Asked again, it stays where it is, and only the act is new.
                const isAgain = there?.author.kind === "person" && there.author.person === by.person && there.text === text;
                if (!isAgain) {
                  const taken = await threads.take(tx, session, "block" in on ? { ...act, do: "add", ...on } : { ...act, do: "reply", ...on }, now);
                  // Thrown out of the save, so that the act for Exo is not kept either.
                  if (!taken.ok) throw new NoAct(taken.say);
                }
                return { ref, thread: on.thread, said: text, ...(isAgain && { again: text }), text: withData(text, "surface-thread", threadWritten(about?.thread.messages.filter((one) => one !== there) ?? [], others)) };
              },
            }, ctx);
          }),
        versions: async (asked, ctx) => {
          const { versions, next } = answered(await surfaces.versions({ session, ...asked }, () => mayRead.value, ctx));
          // Cast: the session of an Exo's own rows is one of Pi Roam's.
          return { versions: versions.map((one) => {
            if ("unreadable" in one) return one;
            const { author, ...line } = one;
            return { ...line, author: author.kind === "exo" ? { ...author, session: author.session as SessionId } : author };
          }), next };
        },
        bringBack: ({ cause, page, version, ref }, ctx) =>
          byCaller(async () => {
            const told = await surfaces.bringBack({ session, id: cause, page, version, ref }, { read: () => mayRead.value, edit: () => mayEdit.value }, ctx);
            if (told.ok) return { ok: true, revision: told.revision, refs: told.refs };
            if (told.code === "elsewhere") throw new Elsewhere();
            return refused(told);
          }),
        read: async ({ ref, from, after, version }, ctx) => {
          const of = from !== undefined ? { from } : ref !== undefined ? { ref } : null;
          const may = () => mayRead.value;
          if (version !== undefined) return answered(await surfaces.version({ session, version, after, ...of }, may, ctx));
          if (of === null) return answered(await surfaces.index({ session, after }, may, ctx));
          const told = answered(await surfaces.section({ session, after, ...of }, may, ctx));
          reads(told.section.blocks[0]?.ref);
          return told;
        },
        search: async (asked, ctx) => {
          const told = answered(await surfaces.search({ session, ...asked }, () => mayRead.value, ctx));
          reads(told.matches[0]?.ref);
          return told;
        },
        view: async ({ round, since, causes }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo is shown the surface this way");
          // The section in the view follows Exo's work, never a person's clicks (#744, ADR 0011).
          const workedOn: CallersSave<ReturnType<typeof rowsOf>, { readonly about: readonly string[]; readonly changed?: readonly string[] }> = async (tx, { dispatches, threads, turns }, now) => {
            const { blocks } = await now.surface();
            const thereOf = (refs: readonly string[] = []) => refs.filter((ref) => blocks.has(ref));
            // Where it last changed the surface in this turn. A read does not count: its answer stays in the talk, and the view does not.
            const worked = thereOf((await now.exoChanged({ round }))?.refs);
            const asked = await dispatches.blocksOf(tx, session, causes);
            if (worked.length > 0) return { about: asked, changed: worked };
            // A comment is about its line, also when that is gone.
            const acts = await Promise.all(causes.map(async (cause) => (await dispatches.actOf(tx, session, cause))?.act));
            if (asked.length > 0 || acts.some((act) => act?.kind === "comment")) return { about: asked };
            // Of the whole surface: where it last changed anything in a turn before, or since then answered: at the line of its comment, else in words, at what it was asked about.
            const changed = await now.exoChanged({ before: round });
            const made = (await threads.madeIn(tx, session)).map(({ round, cause, block }) => ({ round, causes: [cause], block })).reverse();
            const answers = [...(await turns.inWords(tx, session)), ...made].filter((one) => one.round > (changed?.round ?? 0) && one.round < round).sort((one, two) => two.round - one.round);
            for (const { causes, block } of answers)
              for (const cause of causes.toReversed()) {
                const act = (await dispatches.actOf(tx, session, cause))?.act;
                // A finished change asks nothing.
                const at = act === undefined || act.kind === "edit" ? [] : block === undefined ? await dispatches.askedOf(tx, session, cause) : [block];
                const there = (await Promise.all(at.map((ref) => now.standsAt(ref)))).filter((ref) => ref !== null);
                if (there.length > 0) return { about: there };
              }
            return { about: thereOf(changed?.refs).slice(-1) };
          };
          const found = await surfaces.save({ session }, () => mayRead.value, ctx, async (tx, rows, now) => ({ ...(await workedOn(tx, rows, now)), others: since === undefined ? [] : await now.othersChanged(since) }));
          // Exo's worker asks again on this one alone (view-now.ts); `read` below lets the same silence out as it is.
          if (!found.ok) throw found.code === "busy" ? new ChordError({ code: "unavailable", reason: "busy", message: found.say }) : invalid("args", found.say);
          const now = await surfaces.read(session, () => mayRead.value, ctx);
          if (!now.ok) throw invalid("args", now.reason);
          const { about, changed, others } = found.value;
          const refs = changed === undefined ? about : workedIn(now.blocks, about, changed);
          return { view: asData(starting((letters) => startPart(now, refs, letters, others.map((one) => ({ ...one, at: whenOf(one.at) }))))), ...(now.typed && { typed: now.typed }) };
        },
        said: async ({ words, held, before = Infinity }, ctx) => {
          // It saves nothing: a save sees the comments and the surface at one moment, and asks for the right before and after.
          const told = await surfaces.save({ session }, () => mayRead.value, ctx, async (tx, { threads }, now) => {
            const { blocks, revision } = await now.surface();
            const its = new HoldingMost<Pick<Message, "at" | "thread" | "block"> & { readonly entry: 0 }>(wordsSought(words), held);
            for await (const { at, thread, block, text } of threads.saidByExo(tx, session)) if (at < before) its.look(text, { at, thread, block, entry: 0 });
            return { revision, held: its.held, found: its.found.map(({ at, thread, block, words }) => ({ at, thread, words, ...(!blocks.has(block) && { blockGone: true as const }) })) };
          });
          if (!told.ok) throw invalid("args", told.say);
          return told.value;
        },
        whoAnswered: async ({ requests }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo asks who answered it");
          const asked = () => { if (!isYes(mayRead.value)) throw invalid("args", "You have no access to this surface."); };
          asked();
          const told = await Promise.all(requests.map(async (request) => {
            try {
              // Pi Roam tells a session's worker of that session's own requests alone, and refuses any other.
              await (await ctx.get(SessionRequests, { session })).read({ request }, ctx);
              const outcome = (await ctx.get(RequestOutcomeOf, { request })).outcome.value;
              if (outcome.kind !== "resolved") return null;
              // A question is over with its first answer.
              const [answer] = outcome.answers;
              return { ...(answer?.name !== undefined && { who: answer.name }), at: answer?.at ?? outcome.at };
            } catch (error) {
              // Whatever is wrong with one of them, a search goes on without its name; the end of the turn ends it.
              if (ctx.abortSignal?.aborted) throw error;
              return null;
            }
          }));
          asked();
          return told;
        },
        insert: (change, ctx) => draw(change, insertEdits, ctx),
        change: (change, ctx) => draw(change, changeEdits, ctx),
        remove: (change, ctx) => draw(change, removeEdits, ctx),
        move: (change, ctx) => draw(change, moveEdits, ctx),
        value: (change, ctx) => draw(change, valueEdits, ctx),
        write: (change, ctx) => write(change, ctx),
        mark: (change, ctx) => draw(change, markEdits, ctx),
        reply: async ({ id, round, cause: first, causes, late: brought, asked: { thread, text } }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo replies this way");
          const cause = (await openOf(causes, ctx))[0]?.cause ?? first;
          const late = await lateNow(brought, ctx);
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, { cursors, dispatches, threads, turns }, now) => {
            if (cause !== undefined) await dispatches.stillOn(tx, session, cause);
            // It answers the comments that Exo has of its own thread, whichever act of the turn is open first, and is for the first open one without an answer.
            const its = (await Promise.all((causes ?? []).map(async (one) => ((await dispatches.actOf(tx, session, one))?.act.thread === thread ? [one] : [])))).flat();
            const open = (await dispatches.openOf(tx, session, its)).map((act) => act.cause);
            // And what a report brought for one that is over: for the newest there.
            const before = (await Promise.all([...new Set(late.flat())].map(async (one) => ((await dispatches.actOf(tx, session, one))?.act.thread === thread ? [one] : [])))).flat().at(-1);
            const answers = (await turns.unanswered(tx, session, round, open, (one) => dispatches.actOf(tx, session, one)))[0] ?? open.at(-1) ?? cause;
            const taken = await threads.take(tx, session, { do: "reply", id, at: Date.now(), author: { kind: "exo", session }, thread, message: id, text }, now, madeFor(answers, round));
            if (!taken.ok) throw invalid("args", taken.say);
            // In a thread that nobody wrote in this turn it answers a finished change, as a new comment does; words for a request or a press still go back to Exo.
            const isToEdit = its.length === 0 && cause !== undefined && (await dispatches.actOf(tx, session, cause))?.act.kind === "edit";
            await turns.answered(tx, session, round, isToEdit ? [cause] : its);
            if (before !== undefined) await turns.landed(tx, session, round, besideOf(before, causes, late) ?? [before], "said");
            const about = await threads.about(tx, session, thread);
            if (about) cursors.put(tx, session, await now.standsAt(about.thread.block), "writing");
          });
          if (!told.ok) throw invalid("args", told.say);
          return { thread };
        },
        commentByExo: async ({ id, round, cause: first, causes, late: brought, asked: { ref, text, answers } }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo comments this way");
          const late = await lateNow(brought, ctx);
          const cause = await actFor(answers, first, causes, ctx, late);
          const beside = besideOf(cause, causes, late);
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, { cursors, dispatches, threads, turns }, now) => {
            if (cause !== undefined && beside === undefined) await dispatches.stillOn(tx, session, cause);
            const taken = await threads.take(tx, session, { do: "add", id, at: Date.now(), author: { kind: "exo", session }, block: ref, thread: id, message: id, text }, now, madeFor(beside === undefined ? cause : undefined, round));
            if (!taken.ok) throw invalid("args", taken.code === "gone" ? `The block ${ref} is not on the surface. Nothing was added: find where it belongs now with search or read, and comment there.` : taken.say);
            cursors.put(tx, session, ref, "writing");
            // A person's comment is answered in its own thread alone.
            if (cause === undefined || (await dispatches.actOf(tx, session, cause))?.act.kind === "comment") return;
            await (beside === undefined ? turns.answered(tx, session, round, [cause]) : turns.landed(tx, session, round, beside, "said"));
          });
          if (!told.ok) throw invalid("args", told.say);
          return { thread: id };
        },
        resolve: async ({ id, round, cause: first, causes = [], asked: { thread, resolved, answers } }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo resolves this way");
          const cause = await actFor(answers, first, causes, ctx);
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, { cursors, dispatches, threads, turns }, now) => {
            if (cause !== undefined) await dispatches.stillOn(tx, session, cause);
            const about = await threads.about(tx, session, thread);
            // One told as failed may stand in the turn too: it asks for nothing any more.
            const open = await dispatches.openOf(tx, session, causes);
            // Whether a person asked for just this is for Exo to read; here it is only known that someone said something in this turn.
            const isAsked = open.some(({ kind }) => kind === "comment" || kind === "request");
            if (about?.thread.messages.some(({ author }) => author.kind === "person") && !isAsked) throw invalid("args", resolved ? `${NOT_ASKED}; if something in it no longer holds, say so there with reply.` : `${NOT_ASKED}.`);
            const taken = await threads.take(tx, session, { do: resolved ? "resolve" : "reopen", id, at: Date.now(), author: { kind: "exo", session }, thread }, now);
            if (!taken.ok) throw invalid("args", `${taken.say} Nothing was changed.`);
            // What was asked in the thread itself is answered with this: a reply after it would open the thread again. A finished
            // change asks nothing, so it is answered as by a comment; words for a request or a press still go back to Exo.
            const isAnswered = (act: (typeof open)[number]) => (act.kind === "comment" ? resolved && act.thread === thread : act.kind === "edit" && act.cause === cause && about?.thread.resolved !== resolved);
            await turns.answered(tx, session, round, open.filter(isAnswered).map((act) => act.cause));
            if (about) cursors.put(tx, session, await now.standsAt(about.thread.block), "writing");
          });
          if (!told.ok) throw invalid("args", told.say);
          return { thread };
        },
        ended: async (ended, ctx) => {
          const told = await ofTurn((tx, { dispatches, turns }) => turns.ended(tx, session, ended, (cause) => dispatches.actOf(tx, session, cause)), ctx);
          return { kept: told.kept, open: told.kept ? told.value : null };
        },
        owed: async ({ asked }, ctx) => {
          const told = await ofTurn(async (tx, { dispatches }) => {
            const its = await Promise.all(asked.map(async (one) => (typeof one === "string" ? { cause: one, kind: undefined } : dispatches.owedOf(tx, session, one))));
            const acts = its.filter((act) => act !== undefined);
            const isAsked = acts.some(({ kind }) => kind !== "edit");
            return [...new Set(acts.filter(({ kind }) => !isAsked || kind !== "edit").map(({ cause }) => cause))];
          }, ctx);
          if (!told.kept) throw new ChordError({ code: "unavailable", reason: "busy", message: "exosurface: whose the words are could not be read now" });
          return { causes: told.value };
        },
        isOpen: async ({ causes }, ctx) => {
          const told = await ofTurn((tx, { dispatches }) => dispatches.openOf(tx, session, causes), ctx);
          return { kept: told.kept, open: told.kept && told.value.length > 0 };
        },
        began: async ({ causes }, ctx) => ({ kept: (await ofTurn(async (tx, { cursors, dispatches }) => { cursors.put(tx, session, await dispatches.began(tx, session, causes), "reading"); }, ctx)).kept }),
        looksToCallBack: async (_asked, ctx) => {
          const told = await ofTurn((tx, { dispatches }) => dispatches.toCallBack(tx, session), ctx);
          return { looks: told.kept ? told.value : null };
        },
        looksFound: async (found, ctx) =>
          ({ kept: (await ofTurn(async (tx, { cursors, dispatches }) => { cursors.put(tx, session, await dispatches.looksFound(tx, session, found), "reading"); }, ctx)).kept }),
        over: async (over, ctx) =>
          ({ kept: (await ofTurn((tx, { dispatches, turns }) => dispatches.over(tx, session, over, (act) => turns.answerTo(tx, session, over.round, act)), ctx)).kept }),
      };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
  return surfaces;
}

/** For each report in a turn, the acts it goes back to. */
type Late = readonly (readonly CauseId[])[];
/** The act that each report's words are for, once. */
async function owedIn(tx: ServerTx, dispatches: ReturnType<typeof dispatchesOf>, session: SessionId, late: Late) {
  const its = (await Promise.all(late.map((causes) => dispatches.owedOf(tx, session, causes)))).filter((act) => act !== undefined);
  return [...new Map(its.map((act) => [act.cause, act])).values()];
}
/** The acts that an answer to `cause` settles a report for, with it; undefined: it is of the turn itself, or of none. */
const besideOf = (cause: CauseId | undefined, causes: readonly CauseId[] = [], late: Late = []): readonly CauseId[] | undefined => {
  if (cause === undefined || causes.includes(cause)) return undefined;
  const its = late.filter((acts) => acts.includes(cause)).flat();
  return its.length === 0 ? undefined : [...new Set(its)];
};

const madeFor = (cause: CauseId | undefined, round: number) => (cause === undefined ? undefined : { cause, round });
/** Why Exo may not resolve or reopen a thread by itself. A reply opens a thread, so only who would resolve it is told of one. */
const NOT_ASKED = "Nothing was changed: a person has written in this thread, and this turn has no comment or request of a person's. Leave the thread as it is";
/** The act Exo names, which must be of its round. */
function actNamed(named: string, causes: readonly CauseId[]): CauseId {
  if (causes.includes(named)) return named;
  throw invalid("args", `Nothing was changed: ${JSON.stringify(named)} is no act of this turn. \`answers\` is the \`act\` in a \`surface-act\` of this turn${causes.length === 0 ? ", which has none: leave it out" : `: ${causes.join(", ")}`}.`);
}
/** Why a change that names no act is refused, with all that Exo needs to send it again. */
const severalOpen = (open: readonly Pick<Dispatch, "cause" | "kind" | "ref" | "about">[]): string =>
  `Nothing was changed: several acts of this turn are open. Send it again with the one it is for in \`answers\`: ${open.map(({ cause, kind, ref, about }) => `${JSON.stringify(cause)} (${kind}, ${about?.join(" and ") ?? ref ?? "the whole surface"})`).join(", ")}.`;

/** What was read, or the reason alone as the error Exo gets. */
function answered<T extends { readonly ok: true } | { readonly ok: false; readonly reason: string }>(told: T): Found<T> {
  if (!told.ok) throw invalid("args", told.reason);
  const found: { ok?: true } = { ...told };
  delete found.ok;
  return found as Found<T>;
}
type Found<T> = T extends { readonly ok: true } ? Omit<T, "ok"> : never;

/** Whether a block stands in a group that is marked as an example: nothing in one is real. */
function inExample({ blocks }: { readonly blocks: ReadonlyMap<string, Block> }, { parent }: Block): boolean {
  for (let above = parent; above !== null; ) {
    const group = blocks.get(above);
    if (group === undefined) return false;
    if (group.value["example"] === true) return true;
    above = group.parent;
  }
  return false;
}

/** The button and the inputs it offers that are there now, with the texts their labels and values are. */
function offered(surface: Surface, ref: string) {
  const button = surface.blocks.get(ref);
  const sends = button?.type === "button" && !inExample(surface, button) ? button.value["sends"] : [];
  const inputs = (Array.isArray(sends) ? sends : []).flatMap((name) => {
    const block = typeof name === "string" ? surface.blocks.get(name) : undefined;
    return block?.type === "input" && !inExample(surface, block) ? [block] : [];
  });
  return { button, inputs, reads: [{ ref, slot: "" }, ...inputs.flatMap(({ ref, slots }) => slots.map((slot) => ({ ref, slot })))] };
}

/** What Exo reads of the press of `ref`: its action and the values it offers, all as saved. */
function pressed(surface: Surface, ref: string, words: Words): string {
  const { button, inputs } = offered(surface, ref);
  if (button?.type !== "button") throw new NoAct("This button is no longer on the surface. Nothing was sent.");
  if (inExample(surface, button)) throw new NoAct("This button is part of an example. Nothing was sent.");
  const values = inputs.map((input) => ({ ref: input.ref, label: words(input.ref, ""), value: valueOf(surface, input, words) }));
  const label = words(ref, "");
  const { action } = button.value;
  if (typeof action !== "string") throw new NoAct("This button names no action. Nothing was sent.");
  const said = values.map(({ label, value }) => `${label}: ${inWords(value)}`);
  return pressText({
    text: `▸ ${[label, ...said].join(" · ")}`,
    button: ref, label, action,
    values: Object.fromEntries(values.map(({ ref, value }) => [ref, value])),
  });
}

/** What Exo reads of a pick in the choice `ref`, from the surface before it. Throws why it is none. */
function pickedIn(shown: readonly Shown[], ref: string, picked: readonly string[]): string {
  const blocks = new Map(shown.map((block) => [block.ref, block]));
  const choice = blocks.get(ref);
  const before = choice?.type === "input" && choice.value["holds"] === "choice" ? choice.value["picked"] : undefined;
  const optionsOf = (refs: readonly unknown[]) => refs.flatMap((name) => {
    const option = typeof name === "string" ? blocks.get(name) : undefined;
    return option?.type === "option" && option.parent === ref ? [{ option: option.ref, label: option.words[""] ?? "", sends: option.value["sends"] }] : [];
  });
  const now = optionsOf(picked);
  if (choice === undefined || !Array.isArray(before) || now.length < picked.length) throw new NoAct("This choice or its option is no longer on the surface. Nothing was sent.");
  if (inExample({ blocks }, choice)) throw new NoAct("This choice is part of an example. Nothing was sent.");
  if (isDeepStrictEqual(before, picked)) throw new NoAct("This is picked already. Nothing was sent.");
  return pickText({ choice: ref, label: choice.words[""] ?? "", picked: now, before: optionsOf(before) });
}

type Offered = string | number | boolean | null | { readonly number: number; readonly unit: string } | readonly string[];

/** A number with a unit is offered with it: "12" alone would not say kilos or pounds. */
function valueOf({ blocks }: Surface, { ref, value }: Block, words: Words): Offered {
  if (value["holds"] === "words") return words(ref, "value");
  if (value["holds"] !== "choice") {
    const { value: held, unit } = value;
    if (typeof held === "number") return typeof unit === "string" && unit !== "" ? { number: held, unit } : held;
    return typeof held === "string" || typeof held === "boolean" ? held : null;
  }
  const picked = (Array.isArray(value["picked"]) ? value["picked"] : []).flatMap((name) => {
    const sends = typeof name === "string" ? blocks.get(name)?.value["sends"] : undefined;
    return typeof sends === "string" ? [sends] : [];
  });
  return value["many"] === true ? picked : (picked[0] ?? null);
}

/** A value in the line that says the press. */
function inWords(value: Offered): string {
  if (value === null || value === "") return "(empty)";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value !== "object") return String(value);
  if ("unit" in value) return `${String(value.number)} ${value.unit}`;
  return value.length === 0 ? "(empty)" : value.join(", ");
}
