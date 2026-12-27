// What is done on a session's live document, on the server: a person's acts for Exo, and Exo's reading and changes. Each is one save
// of the document's store; the rows beside it are made here, by `rowsOf`.
import { allow, deny, forbidden, invalid } from "@earendil-works/pi-roam/v1";
import type { Block, Surface } from "../roam-page-code/built/live-document.js";
import { SurfaceActs } from "./contract.ts";
import { type Dispatch, dispatchesOf, pressText } from "./dispatch.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { changeEdits, insertEdits, reading } from "./exo-form.ts";
import { letIn, mayLive } from "./access.ts";
import { openPagesOf } from "./open-page.ts";
import type { ServerHost } from "./server-host.ts";
import { servePlace } from "./surface-place.ts";
import { Elsewhere, type RowsSelf, type SaveNow } from "./surface-store.ts";
import { serveSurfaces, type StillOpen } from "./surfaces.ts";
import { turnsOf } from "./turns.ts";

type Words = SaveNow["words"];

/** The rows that are saved with a change of the surface, or in a save of their own beside it. */
const rowsOf = (self: RowsSelf) => {
  const pages = openPagesOf(self);
  const turns = turnsOf(self);
  return { dispatches: dispatchesOf(self), pages, turns, live: { ...pages.live, undelivered: turns.undelivered } };
};

/** Which page of a person has the surface, by the claims (open-page.ts). */
const stillOpen: StillOpen<ReturnType<typeof rowsOf>> = (tx, { pages }, page) => pages.stillOpen(tx, page);

/** What a person hears of an act of theirs that was kept and then started nothing. */
const DROPPED = {
  noAccess: "You no longer have the right to do this on this surface. Exo was not asked.",
  notStarted: "Pi Roam did not take this. Exo was not asked.",
} as const;

/** Why an act starts nothing, for the person. */
class NoAct extends Error {}

export function serveActs(host: ServerHost): void {
  const surfaces = serveSurfaces(host, rowsOf, stillOpen);
  servePlace(host, surfaces);
  host.serve(
    SurfaceActs,
    ({ session }, caller, _admitted, self) => {
      const mayRead = mayLive(self, session, caller, "read");
      const mayEdit = mayLive(self, session, caller, "edit");
      type SaveCtx = Parameters<typeof surfaces.operate>[2];
      type Draw = Pick<Parameters<typeof surfaces.operate>[0], "id" | "seen" | "edits"> & { readonly round: number; readonly cause: CauseId | undefined };
      const draw = async ({ cause, ...operation }: Draw, ctx: SaveCtx) => {
        if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo draws this way");
        const told = await surfaces.operate({ session, ...operation, ...(cause !== undefined && { cause }) }, () => mayEdit.value, ctx,
          (tx, { turns }) => turns.drew(tx, session, operation.round));
        if (!told.ok) throw invalid("args", told.say);
        return { revision: told.revision };
      };
      /** Keeps a person's act for Exo, once; `ask` says in the same save what Exo is asked, or throws why it is not. */
      const keep = async (
        kind: Dispatch["kind"], { cause, page }: { readonly cause: string; readonly page: string },
        reads: (surface: Surface) => ReturnType<typeof offered>["reads"], ask: (now: SaveNow) => Promise<{ ref: string | null; text: string }>, ctx: SaveCtx,
      ) => {
        // Who acts is the signed-in caller, never anything the page says.
        if (caller.kind !== "person") throw forbidden("exosurface: only a person acts this way");
        const { person, name } = caller;
        try {
          const told = await surfaces.save({ session, reads }, () => mayEdit.value, ctx, (tx, rows, now) =>
            rows.dispatches.keep(tx, { session, cause, kind, person, name }, async () => {
              if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
              return ask(now);
            }));
          if (!told.ok) return { ok: false as const, again: told.code === "busy", say: told.say };
          // Delivered again after it was dropped (dispatch.ts): the person hears why it started nothing.
          const { dropped } = told.value;
          return dropped === undefined ? { ok: true as const } : { ok: false as const, again: false, say: DROPPED[dropped] };
        } catch (error) {
          if (error instanceof NoAct) return { ok: false as const, again: false, say: error.message };
          throw error;
        }
      };
      return {
        press: ({ ref, ...act }, ctx) =>
          keep("press", act, (surface) => offered(surface, ref).reads, async (now) => ({ ref, text: pressed(await now.surface(), ref, (of, slot) => now.words(of, slot)) }), ctx),
        request: ({ ref, text, ...act }, ctx) =>
          keep("request", act, () => [], async (now) => {
            if (text.trim() === "") throw new NoAct("The request is empty. Nothing was sent.");
            if (ref !== null && !(await now.surface()).blocks.has(ref)) throw new NoAct("This block is no longer on the surface. Nothing was sent.");
            return { ref, text };
          }, ctx),
        read: async (ctx) => {
          const told = await surfaces.save({ session, reads: everyText }, () => mayRead.value, ctx, async (_tx, _rows, now) => reading(await now.surface(), (of, slot) => now.words(of, slot)));
          if (!told.ok) throw invalid("args", told.say);
          return told.value;
        },
        insert: ({ id, round, cause, asked }, ctx) => draw({ id, round, cause, seen: asked.revision, edits: insertEdits(asked) }, ctx),
        change: ({ id, round, cause, asked }, ctx) => draw({ id, round, cause, seen: asked.revision, edits: changeEdits(asked) }, ctx),
        ended: async (ended, ctx) => {
          if (caller.kind !== "worker") throw forbidden("exosurface: only the session's Exo ends its turns");
          // Kept words change nothing on the surface: an Exo that may only read it loses none.
          const told = await surfaces.save({ session }, () => mayRead.value, ctx, (tx, { turns }) => turns.ended(tx, session, ended));
          if (!told.ok && told.code !== "busy") throw invalid("args", told.say);
          return { kept: told.ok };
        },
      };
    },
    {
      admit: ({ session }, caller, self) =>
        self.derive([letIn(self, session, caller)], ([yes]) => (yes ? allow({}) : deny("exosurface: no access to this surface"))),
    },
  );
}

const everyText = ({ blocks }: Surface) => [...blocks.values()].flatMap(({ ref, slots }) => slots.map((slot) => ({ ref, slot })));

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
