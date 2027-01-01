// What a person sets in a line beside its words: a tick, a pick, a time, a number. Reads what they wrote, gives the edits of one
// act, and follows the line's own controls.
import type { Edit } from "../../roam-page-code/built/live-document.js";
import type { FieldId, FieldValue, Ref } from "./blocks.ts";
import type { Suggested } from "./suggestion.ts";
import { shown, type SurfaceBlock } from "./surface-page.ts";

export type ValueEdit = Extract<Edit, { do: "value" }>;
/** Why what a person wrote is no value. */
export type NotRead = "notTime" | "notNumber";
/** What the page says at once of what a person did, and asks nobody: the block is kept, or it is gone. */
export type NotDone = "keptStays" | "gone";

/** "14:00" of a time as people write it; null when it is none. */
export function timeOf(said: string): string | null {
  const [, hours, minutes = "0", half] = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm)?$/i.exec(said) ?? [];
  if (hours === undefined) return null;
  const late = half?.toLowerCase();
  const hour = late === "pm" && Number(hours) < 12 ? Number(hours) + 12 : late === "am" && Number(hours) === 12 ? 0 : Number(hours);
  return hour > 23 || Number(minutes) > 59 ? null : `${String(hour).padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}
/** A number and its unit, which is `unit` when none is written; null when it is no number, or has words behind it that its dollar sign leaves no place for. */
function readNumber<Unit>(said: string, unit: Unit): { readonly value: number; readonly unit: string | Unit } | null {
  const [, dollars, digits, after = ""] = /^(\$)?\s*(\d[\d,]*\.?\d*|\.\d+)\s*(.{0,16})$/.exec(said.trim() || "0") ?? [];
  if (digits === undefined || (dollars !== undefined && after.trim() !== "")) return null;
  const value = Number(digits.replaceAll(",", ""));
  return Number.isFinite(value) ? { value, unit: dollars ?? (after.trim() || unit) } : null;
}

/**
 * The edits that give a block what the person set: a box's tick, a choice's option, the words of a time or a number, or the number of a slider. None: it has that already, or
 * the person left it as it was in `began`, the block when they began to write. What they do not say, as the unit, is as it was then too.
 */
export function valueEdits(block: SurfaceBlock, said: boolean | string | number, began = block): readonly ValueEdit[] | NotRead {
  if (block.type !== "input") return [];
  const { ref, value: has } = block;
  const was = began.type === "input" ? began.value : has;
  const set = (field: string, value: NonNullable<ValueEdit["value"]>, was: unknown): ValueEdit[] => (value === was ? [] : [{ do: "value", ref, field, value }]);
  switch (has.holds) {
    case "check":
      return set("value", said, has.value);
    case "time": {
      const time = said === "" ? "" : timeOf(String(said));
      if (time === null) return "notTime";
      return was.holds === "time" && was.value === time ? [] : set("value", time, has.value);
    }
    case "number": {
      const { value, unit } = was.holds === "number" ? was : has;
      const now = typeof said === "number" ? { value: said, unit } : readNumber(String(said), unit);
      if (now === null) return "notNumber";
      return now.value === value && now.unit === unit ? [] : [...set("value", now.value, has.value), ...set("unit", now.unit, has.unit)];
    }
    case "choice": {
      const option = String(said);
      const picked = has.picked.includes(option);
      if (has.many) return set("picked", picked ? has.picked.filter((one) => one !== option) : [...has.picked, option], undefined);
      return picked ? [] : set("picked", [option], undefined);
    }
    default:
      return [];
  }
}

/** The edits that give a step's or a row's cell what the person wrote in it. A time may be any words there, as "14 May"; written empty, the cell has nothing. `began` as in `valueEdits`. */
export function cellEdits(blocks: readonly SurfaceBlock[], ref: Ref, field: FieldId, said: string, began?: SurfaceBlock): readonly ValueEdit[] | NotRead {
  const row = blocks.find((block) => block.ref === ref);
  const drawing = blocks.find((block) => block.ref === row?.parent);
  if (row?.type !== "item" || drawing?.type !== "items") return [];
  const has = row.value.fields[field];
  const was = began?.type === "item" ? began.value.fields[field] : has;
  const edit = { do: "value", ref, field: `cell:${field}` } as const;
  const set = (value: FieldValue): readonly ValueEdit[] => (shown(value) === shown(has) ? [] : [{ ...edit, value: { ...value } }]);
  if (said === shown(was)) return [];
  if (said === "") return has === undefined ? [] : [edit];
  if (drawing.value.fields.find(({ id }) => id === field)?.holds === "time") return set({ time: timeOf(said) ?? said });
  const unitOf = (value: FieldValue | undefined) => (value !== undefined && "number" in value ? value.unit : undefined);
  // An empty cell takes the unit of the others in its column.
  const others = blocks.flatMap((block) => (block.type === "item" && block.parent === row.parent ? (unitOf(block.value.fields[field]) ?? []) : []));
  const now = readNumber(said, unitOf(was) ?? others[0] ?? "");
  if (now === null) return "notNumber";
  return was !== undefined && "number" in was && was.number === now.value && was.unit === now.unit ? [] : set({ number: now.value, unit: now.unit });
}

/** The edits that give a block the time, amount or priority that Exo suggests: an ordinary change of the person's, made on what they see now. */
export function suggestedEdits(block: SurfaceBlock, { ref, field, value }: Suggested): readonly (ValueEdit | Extract<Edit, { do: "priority" }>)[] {
  if ("priority" in value) return [{ do: "priority", ref, priority: value.priority }];
  if (block.type === "item") return [{ do: "value", ref, field, value: { ...value } }];
  const parts = "time" in value ? { value: value.time } : "number" in value ? { value: value.number, unit: value.unit, ...(value.as !== undefined && { as: value.as }) } : {};
  return Object.entries(parts).map(([part, said]) => ({ do: "value", ref, field: part, value: said }));
}

type Field = HTMLElement & { value: string; dirty?: boolean };
interface Follows {
  /** The first letter of a value, before it is taken. */
  readonly begins: () => void;
  /** What stands in the field after each letter, until it is taken. */
  readonly wrote: (said: string) => void;
  readonly set: (said: string) => void;
  readonly redraw: () => void;
  readonly done: () => void;
}
/**
 * Tells what the person sets in a line's controls. What they write in a time or a number is theirs until they are done with it,
 * by Enter or by leaving it; `redraw` shows the block's value again after Escape. `done`: Enter goes on to the line's words.
 */
export function followControls(
  { ck, when, val }: { readonly ck: HTMLInputElement; readonly when: Field; readonly val: Field },
  { set, ...then }: Omit<Follows, "set"> & { readonly set: (said: boolean | string) => void },
): void {
  ck.addEventListener("change", () => { set(ck.checked); });
  for (const field of [when, val]) followField(field, { set, ...then });
}
/** The same of one time or number. */
export function followField(field: Field, { begins, wrote, set, redraw, done }: Follows): void {
  field.addEventListener("input", () => {
    if (!field.dirty) begins();
    field.dirty = true;
    wrote(field.value);
  });
  field.addEventListener("blur", () => {
    if (!field.dirty) return;
    field.dirty = false;
    const said = field.value.trim();
    // The page may be at work: a drawing that takes the line away takes its focus too.
    queueMicrotask(() => { set(said); });
  });
  field.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      done();
      field.blur(); // Its words may not be open yet to take the caret.
    } else if (event.key === "Escape") {
      field.dirty = false;
      redraw();
    }
  });
}
