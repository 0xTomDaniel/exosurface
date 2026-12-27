// What is done on a session's live document, on the server: a person's acts for Exo, and Exo's reading and changes. Each is one save
// of the document's store; the rows beside it are made here, by `rowsOf`.
import { isDeepStrictEqual } from "node:util";
import { allow, deny, forbidden, invalid, type SessionId } from "@earendil-works/pi-roam/v1";
import type { Block, Surface } from "../roam-page-code/built/live-document.js";
import { contextOf, sectionOf } from "../roam-page-code/built/live-sections.js";
import { SurfaceActs } from "./contract.ts";
import { type Dispatch, dispatchesOf, pressText, withData } from "./dispatch.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { changeEdits, found, insertEdits, reading, threadWritten } from "./exo-form.ts";
import { changesOf, knownOf, withChanges } from "./finished.ts";
import { isUnanswered, letIn, mayLive } from "./access.ts";
import { openPagesOf } from "./open-page.ts";
import { pausesOf } from "./pause.ts";
import type { ServerHost, ServerTx } from "./server-host.ts";
import { SAYS } from "./report.ts";
import { servePlace } from "./surface-place.ts";
import { type CallersSave, Elsewhere, type RowsSelf, type SaveNow } from "./surface-store.ts";
import { serveSurfaces, type StillOpen, type SurfaceEdit } from "./surfaces.ts";
import { threadsOf } from "./threads-store.ts";
import { turnStart } from "./turn-start.ts";
import { turnsOf } from "./turns.ts";

type Words = SaveNow["words"];

/** The rows that are saved with a change of the surface, or in a save of their own beside it. */
const rowsOf = (self: RowsSelf) => {
  /** Every helper whose rows are a session's own: what is named here goes when the session is deleted. */
  const own = {
    dispatches: dispatchesOf(self),
    known: knownOf(self),
    pages: openPagesOf(self),
    pauses: pausesOf(self),
    turns: turnsOf(self),
    threads: threadsOf(self),
  };
  return {
    ...own,
    live: { ...own.pages.live, ...own.pauses.live, ...own.dispatches.live, undelivered: own.turns.undelivered, ...own.threads.live },
    forget: (tx: ServerTx, session: SessionId) => { for (const rows of Object.values(own)) rows.forget(tx, session); },
  };
};

/** Which page of a person has the surface, by the claims (open-page.ts). */
const stillOpen: StillOpen<ReturnType<typeof rowsOf>> = (tx, { pages }, page) => pages.stillOpen(tx, page);

/** Why an act starts nothing, for the person. */
class NoAct extends Error {}
/** What an act was about to tell is not so any more: others kept theirs, or paused Exo, since it was worked out. */
class Outrun extends Error {}
/** How often an act is worked out anew because it was outrun. */
const TRIES = 5;

type Answer = { ok: true } | { ok: false; again: boolean; say: string };
const refused = ({ code, say }: { readonly code: string; readonly say: string }): Answer => ({ ok: false, again: code === "busy", say });
/** An act that is kept, also when it is delivered again after it was dropped (dispatch.ts): then the person hears why it started nothing. */
const kept = ({ dropped }: Pick<Dispatch, "dropped">): Answer => (dropped === undefined ? { ok: true } : { ok: false, again: false, say: SAYS[dropped] });
const UNANSWERED: Answer = { ok: false, again: true, say: "Pi Roam does not say now who may do this here. Exo was not asked; send it again." };
/** The blocks Exo's edits are about. */
const editedBy = (edits: readonly SurfaceEdit[]) => edits.flatMap((edit) => (edit.do === "insert" ? [edit.block.ref] : "ref" in edit ? [edit.ref] : []));

export function serveActs(host: ServerHost): void {
  const surfaces = serveSurfaces(host, rowsOf, stillOpen);
  servePlace(host, surfaces);
  host.serve(
    SurfaceActs,
    ({ session }, caller, _admitted, self) => {
      const mayRead = mayLive(self, session, caller, "read");
      const mayEdit = mayLive(self, session, caller, "edit");
      type Draw = Pick<Parameters<typeof surfaces.operate>[0], "id" | "seen" | "edits"> & { readonly round: number; readonly cause: CauseId | undefined };
      const draw = async ({ cause, ...operation }: Draw, ctx: Parameters<typeof surfaces.operate>[2]) => {
        if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws this way");
        const told = await surfaces.operate({ session, ...operation, ...(cause !== undefined && { cause }) }, () => mayEdit.value, ctx,
          async (tx, { dispatches, known, turns }, { revision }) => {
            known.know(tx, session, editedBy(operation.edits), revision);
            if (cause !== undefined) dispatches.drew(tx, session, cause);
            await turns.drew(tx, session, operation.round);
          });
        if (!told.ok) throw invalid("args", told.say);
        return { revision: told.revision };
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
      const byCaller = async (act: (by: Pick<Dispatch, "person" | "name">) => Promise<Answer>): Promise<Answer> => {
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
        readonly ask: (now: SaveNow, tx: ServerTx, rows: ReturnType<typeof rowsOf>) => Promise<Pick<Dispatch, "ref" | "thread" | "text">>;
      }
      /** Keeps an act for Exo, once, with what every turn starts with. */
      const keep = async ({ page, ...act }: Act, { refs, reads, ask }: Asks, ctx: SaveCtx): Promise<Answer> => {
        const start = await turnStart(surfaces, { session, refs }, () => mayRead.value, ctx);
        if (!start.ok) return start;
        const told = await surfaces.save({ session, ...(reads && { reads }) }, () => mayEdit.value, ctx, (tx, rows, now) =>
          rows.dispatches.keep(tx, { session, ...act }, async () => {
            if (!(await stillOpen(tx, rows, { session, person: act.person, page }))) throw new Elsewhere();
            const { text, ...asked } = await ask(now, tx, rows);
            return { ...asked, text: start.told(text) };
          }));
        return told.ok ? kept(told.value) : refused(told);
      };
      type By = Pick<Dispatch, "cause" | "person" | "name"> & { readonly page: string; readonly at: number; readonly finished: readonly string[] };
      /**
       * Keeps an act with what its person finished before it: one version, one row, one turn, saved together or not at all.
       * `button`: the press it is, null for a look. Answers null, with nothing kept, when none of it is to be told.
       */
      const keepFinished = async ({ cause, person, name, page, at, finished }: By, button: string | null, ctx: SaveCtx): Promise<Answer | null> => {
        const act = { session, cause, person, name, kind: button === null ? "edit" : "press" } as const;
        const refs = [...new Set(finished)];
        const reads = (surface: Surface) => (button === null ? [] : offered(surface, button).reads);
        for (let left = TRIES; left > 0; left--) {
          const first = await surfaces.save({ session, reads }, () => mayEdit.value, ctx, async (tx, rows, now) => {
            const before = await rows.dispatches.kept(tx, act);
            if (before) return { before };
            if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
            if (button === null && (await rows.pauses.standing(tx, session))) return {};
            const words = button === null ? `${name} finished a change on the surface.` : pressed(await now.surface(), button, (of, slot) => now.words(of, slot));
            return { words, since: await rows.known.since(tx, session, refs) };
          });
          if (!first.ok) return refused(first);
          const { before, words, since } = first.value;
          if (before) return kept(before);
          if (since === undefined) return null;
          const now = await surfaces.changed({ session, blocks: since }, () => mayRead.value, ctx);
          if (!now.ok) return { ok: false, again: false, say: `${now.reason} Exo was not asked.` };
          if (now.revision < at) return { ok: false, again: false, say: "The surface does not have this change. Exo was not asked." };
          const told = changesOf(now.blocks);
          if (told.refs.length === 0) return null;
          // An edit is about the first block it names, or the whole surface when that one is gone.
          const [about = null] = now.blocks.flatMap(({ ref, now }) => (ref === finished[0] && now !== null ? [ref] : []));
          const start = await turnStart(surfaces, { session, refs: [...(button === null ? [] : [button]), ...told.refs] }, () => mayRead.value, ctx);
          if (!start.ok) return start;
          const text = start.told(withChanges(words, told.changes));
          try {
            // A finish's id is one of its own among all of the person's: no operation of a page's is called so.
            const done = await surfaces.finish({ session, id: `finished before ${cause}`, page }, () => mayEdit.value, ctx, async (tx, rows) => {
              const isOutrun = !isDeepStrictEqual(await rows.known.since(tx, session, refs), since) || (button === null && (await rows.pauses.standing(tx, session)));
              if (isOutrun) throw new Outrun();
              await rows.dispatches.keep(tx, act, () => Promise.resolve({ ref: button ?? about, text }));
              rows.known.know(tx, session, told.refs, now.revision);
            });
            if (done.ok) return { ok: true };
            if (done.code === "elsewhere") throw new Elsewhere();
            return refused(done);
          } catch (error) {
            if (!(error instanceof Outrun)) throw error;
          }
        }
        return { ok: false, again: true, say: "Others are finishing changes here just now. Exo was not asked; send it again." };
      };
      return {
        pause: async ({ page, paused }, ctx) => {
          if (caller.kind !== "person") throw forbidden("exosurface: only a person pauses Exo");
          const { person } = caller;
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, rows) => {
            if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
            rows.pauses.set(tx, session, paused);
          });
          return told.ok ? { ok: true } : refused(told);
        },
        look: (act, ctx) => byCaller(async (by) => (await keepFinished({ ...act, ...by }, null, ctx)) ?? { ok: true }),
        press: ({ cause, ref, page, at = 0, finished = [] }, ctx) =>
          byCaller(async (by) => {
            const both = finished.length === 0 ? null : await keepFinished({ cause, ...by, page, at, finished }, ref, ctx);
            return both ?? keep({ kind: "press", cause, ...by, page }, {
              refs: [ref],
              reads: (surface) => offered(surface, ref).reads,
              ask: async (now) => ({ ref, text: pressed(await now.surface(), ref, (of, slot) => now.words(of, slot)) }),
            }, ctx);
          }),
        request: ({ cause, page, text, ref }, ctx) =>
          byCaller((by) => keep({ kind: "request", cause, ...by, page }, {
            refs: ref === null ? [] : [ref],
            ask: async (now) => {
              if (text.trim() === "") throw new NoAct("The request is empty. Nothing was sent.");
              if (ref !== null && !(await now.surface()).blocks.has(ref)) throw new NoAct("This block is no longer on the surface. Nothing was sent.");
              return { ref, text };
            },
          }, ctx)),
        comment: ({ cause, page, message, text, on }, ctx) =>
          byCaller(async (by) => {
            let ref = "block" in on ? on.block : undefined;
            if (ref === undefined) {
              // A thread stays on its block, so this holds for the save below.
              const there = await surfaces.save({ session }, () => mayEdit.value, ctx, (tx, { threads }) => threads.about(tx, session, on.thread));
              if (!there.ok) return refused(there);
              if (there.value === null) throw new NoAct("That thread is no longer there. Nothing was sent.");
              ref = there.value.thread.block;
            }
            const block = ref;
            return keep({ kind: "comment", cause, ...by, page }, {
              refs: [block],
              ask: async (now, tx, { threads }) => {
                // Read before the message is put there: a save does not see what it writes itself.
                const about = "block" in on ? null : await threads.about(tx, session, on.thread);
                const others = about?.others ?? (await threads.openOn(tx, session, block));
                const act = { id: cause, at: Date.now(), author: { kind: "person", ...by }, message, text } as const;
                const taken = await threads.take(tx, session, "block" in on ? { ...act, do: "add", ...on } : { ...act, do: "reply", ...on }, now);
                // Thrown out of the save, so that the act for Exo is not kept either.
                if (!taken.ok) throw new NoAct(taken.say);
                return { ref: block, thread: on.thread, text: withData(text, "surface-thread", threadWritten(about?.thread.messages ?? [], others)) };
              },
            }, ctx);
          }),
        read: async ({ ref }, ctx) => {
          if (ref !== undefined) {
            const { revision, section } = answered(await surfaces.section({ session, ref }, () => mayRead.value, ctx));
            return reading(revision, section);
          }
          const { revision, blocks } = answered(await surfaces.read(session, () => mayRead.value, ctx));
          return reading(revision, sectionOf(blocks, null) ?? NO_OPENING, contextOf(blocks).index);
        },
        search: async ({ words }, ctx) => {
          const { revision, matches } = answered(await surfaces.search({ session, words }, () => mayRead.value, ctx));
          return found(revision, matches);
        },
        insert: ({ id, round, cause, asked }, ctx) => draw({ id, round, cause, seen: asked.revision, edits: insertEdits(asked) }, ctx),
        change: ({ id, round, cause, asked }, ctx) => draw({ id, round, cause, seen: asked.revision, edits: changeEdits(asked) }, ctx),
        reply: async ({ id, round, asked: { thread, text } }, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo replies this way");
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, { dispatches, threads, turns }, now) => {
            const taken = await threads.take(tx, session, { do: "reply", id, at: Date.now(), author: { kind: "exo", session }, thread, message: id, text }, now);
            if (!taken.ok) throw invalid("args", taken.say);
            await turns.replied(tx, session, round, thread, (cause) => dispatches.actOf(tx, session, cause));
          });
          if (!told.ok) throw invalid("args", told.say);
          return { thread };
        },
        ended: async (ended, ctx) => {
          const told = await ofTurn((tx, { dispatches, turns }) => turns.ended(tx, session, ended, (cause) => dispatches.actOf(tx, session, cause)), ctx);
          return { kept: told.kept, open: told.kept ? told.value : null };
        },
        began: async ({ causes }, ctx) => ({ kept: (await ofTurn((tx, { dispatches }) => dispatches.began(tx, session, causes), ctx)).kept }),
        over: async (over, ctx) =>
          ({ kept: (await ofTurn((tx, { dispatches, turns }) => dispatches.over(tx, session, over, (act) => turns.answerTo(tx, session, over.round, act)), ctx)).kept }),
      };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}

/** Nothing stands before the first heading. */
const NO_OPENING = { ref: null, path: [], blocks: [], keep: [] };
/** What was read, or the reason alone as the error Exo gets. */
function answered<T extends { readonly ok: true } | { readonly ok: false; readonly reason: string }>(told: T): Extract<T, { readonly ok: true }> {
  if (!told.ok) throw invalid("args", told.reason);
  return told as Extract<T, { readonly ok: true }>;
}

/** Whether a block stands in a group that is marked as an example: nothing in one is real. */
function inExample({ blocks }: Surface, { parent }: Block): boolean {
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
