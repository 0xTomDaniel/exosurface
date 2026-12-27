// What is done on a session's live document, on the server: a person's press, and Exo's reading and changes. Each is one save
// of the document's store; the rows beside it are made here, by `rowsOf`.
import { allow, deny, forbidden, invalid } from "@earendil-works/pi-roam/v1";
import type { Block, Surface } from "../roam-page-code/built/live-document.js";
import { contextOf, sectionOf } from "../roam-page-code/built/live-sections.js";
import { SurfaceActs } from "./contract.ts";
import { dispatchesOf, pressText } from "./dispatch.ts";
import type { CauseId } from "./editor/exo-on-surface.ts";
import { changeEdits, found, insertEdits, reading } from "./exo-form.ts";
import { letIn, mayLive } from "./access.ts";
import { openPagesOf } from "./open-page.ts";
import { pausesOf } from "./pause.ts";
import type { ServerHost } from "./server-host.ts";
import { servePlace } from "./surface-place.ts";
import { Elsewhere, type RowsSelf, type SaveNow, StoreObject } from "./surface-store.ts";
import { serveSurfaces, type StillOpen } from "./surfaces.ts";
import { turnStart } from "./turn-start.ts";
import { turnsOf } from "./turns.ts";

type Words = SaveNow["words"];

/** The rows that are saved with a change of the surface, or in a save of their own beside it. */
const rowsOf = (self: RowsSelf) => {
  const pages = openPagesOf(self);
  const pauses = pausesOf(self);
  const turns = turnsOf(self);
  return { dispatches: dispatchesOf(self), pages, pauses, turns, live: { ...pages.live, ...pauses.live, undelivered: turns.undelivered } };
};

/** Which page of a person has the surface, by the claims (open-page.ts). */
const stillOpen: StillOpen<ReturnType<typeof rowsOf>> = (tx, { pages }, page) => pages.stillOpen(tx, page);

/** What a person hears of an act of theirs that was kept and then started nothing. */
const DROPPED = {
  noAccess: "You no longer have the right to do this on this surface. Exo was not asked.",
  notStarted: "Pi Roam did not take this. Exo was not asked.",
} as const;

/** Why a press starts nothing, for the person. */
class NoPress extends Error {}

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
          (tx, { turns }) => turns.drew(tx, session, operation.round));
        if (!told.ok) throw invalid("args", told.say);
        return { revision: told.revision };
      };
      const paused = self.liveQuery(self.get(StoreObject, {}).pauses.of, { session }, { first: 1 });
      return {
        paused: self.derive([paused], ([{ rows }]) => rows[0]?.paused === true),
        pause: async ({ page, paused }, ctx) => {
          if (caller.kind !== "person") throw forbidden("exosurface: only a person pauses Exo");
          const { person } = caller;
          const told = await surfaces.save({ session }, () => mayEdit.value, ctx, async (tx, rows) => {
            if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
            rows.pauses.set(tx, session, paused);
          });
          return told.ok ? { ok: true } : { ok: false, again: told.code === "busy", say: told.say };
        },
        press: async ({ cause, ref, page }, ctx) => {
          // Who pressed is the signed-in caller, never anything the page says.
          if (caller.kind !== "person") throw forbidden("exosurface: only a person presses");
          const { person, name } = caller;
          const start = await turnStart(surfaces, { session, refs: [ref] }, () => mayRead.value, ctx);
          if (!start.ok) return start;
          try {
            const told = await surfaces.save({ session, reads: (surface) => offered(surface, ref).reads }, () => mayEdit.value, ctx, (tx, rows, now) =>
              rows.dispatches.keep(tx, { session, cause, kind: "press", person, name }, async () => {
                if (!(await stillOpen(tx, rows, { session, person, page }))) throw new Elsewhere();
                return { ref, text: start.told(pressed(await now.surface(), ref, (of, slot) => now.words(of, slot))) };
              }));
            if (!told.ok) return { ok: false, again: told.code === "busy", say: told.say };
            // Delivered again after it was dropped (dispatch.ts): the person hears why it started nothing.
            const { dropped } = told.value;
            return dropped === undefined ? { ok: true } : { ok: false, again: false, say: DROPPED[dropped] };
          } catch (error) {
            if (error instanceof NoPress) return { ok: false, again: false, say: error.message };
            throw error;
          }
        },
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
  if (button?.type !== "button") throw new NoPress("This button is no longer on the surface. Nothing was sent.");
  if (inExample(surface, button)) throw new NoPress("This button is part of an example. Nothing was sent.");
  const values = inputs.map((input) => ({ ref: input.ref, label: words(input.ref, ""), value: valueOf(surface, input, words) }));
  const label = words(ref, "");
  const { action } = button.value;
  if (typeof action !== "string") throw new NoPress("This button names no action. Nothing was sent.");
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
