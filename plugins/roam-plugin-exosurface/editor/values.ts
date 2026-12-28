// What a person sets in a line beside its words: a tick, a pick, a time, a number. Reads what they wrote, gives the edits of one
// act, and follows the line's own controls.
import type { Edit } from "../../roam-page-code/built/live-document.js";
import type { SurfaceBlock } from "./surface-page.ts";

export type ValueEdit = Extract<Edit, { do: "value" }>;
/** What the page says at once of what a person did, and asks nobody: what they wrote is no value, the block is kept, or it is gone. */
export type NotRead = "notTime" | "notNumber" | "keptStays" | "gone";

/** "14:00" of a time as people write it; null when it is none. */
export function timeOf(said: string): string | null {
  const [, hours, minutes = "0", half] = /^(\d{1,2})(?::?(\d{2}))?\s*(am|pm)?$/i.exec(said) ?? [];
  if (hours === undefined) return null;
  const late = half?.toLowerCase();
  const hour = late === "pm" && Number(hours) < 12 ? Number(hours) + 12 : late === "am" && Number(hours) === 12 ? 0 : Number(hours);
  return hour > 23 || Number(minutes) > 59 ? null : `${String(hour).padStart(2, "0")}:${minutes.padStart(2, "0")}`;
}
/** A number and its unit, which is `unit` when none is written; null when it is no number. */
function readNumber<Unit>(said: string, unit: Unit): { readonly value: number; readonly unit: string | Unit } | null {
  const [, dollars, digits, after = ""] = /^(\$)?\s*(\d[\d,]*\.?\d*|\.\d+)\s*(.{0,16})$/.exec(said.trim() || "0") ?? [];
  if (digits === undefined) return null;
  const value = Number(digits.replaceAll(",", ""));
  return Number.isFinite(value) ? { value, unit: dollars ?? (after.trim() || unit) } : null;
}

/** The edits that give a block what the person set: a box's tick, a choice's option, the words of a time or a number, or the number of a slider. None: it has that already. */
export function valueEdits(block: SurfaceBlock, said: boolean | string | number): readonly ValueEdit[] | NotRead {
  if (block.type !== "input") return [];
  const { ref, value: has } = block;
  const set = (field: string, value: NonNullable<ValueEdit["value"]>, was: unknown): ValueEdit[] => (value === was ? [] : [{ do: "value", ref, field, value }]);
  switch (has.holds) {
    case "check":
      return set("value", said, has.value);
    case "time": {
      const time = said === "" ? "" : timeOf(String(said));
      return time === null ? "notTime" : set("value", time, has.value);
    }
    case "number": {
      const now = typeof said === "number" ? { value: said, unit: has.unit } : readNumber(String(said), has.unit);
      return now === null ? "notNumber" : [...set("value", now.value, has.value), ...set("unit", now.unit, has.unit)];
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

type Field = HTMLInputElement & { dirty?: boolean };
/**
 * Tells what the person sets in a line's controls. What they write in a time or a number is theirs until they are done with it,
 * by Enter or by leaving it; `redraw` shows the block's value again after Escape. `done`: Enter goes on to the line's words.
 */
export function followControls(
  { ck, when, val }: { readonly ck: HTMLInputElement; readonly when: Field; readonly val: Field },
  { set, redraw, done }: { readonly set: (said: boolean | string) => void; readonly redraw: () => void; readonly done: () => void },
): void {
  ck.addEventListener("change", () => { set(ck.checked); });
  for (const field of [when, val]) {
    field.addEventListener("input", () => { field.dirty = true; });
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
}
