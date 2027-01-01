// What a person does with their own hands on the open page in a case of demo/replay: types a letter at a time, stops to think, goes to
// another line, writes on while Exo is at work. When Exo looks at it the page decides then, by its own rule.
import { setTimeout as sleep } from "node:timers/promises";
import { limited } from "./limits.ts";
import type { handsOn } from "./surface-page.ts";

export type Stroke =
  /** Types this where the caret is. */
  | { readonly types: string }
  /** Takes away so many letters before the caret. */
  | { readonly erases: number }
  /** Goes to the end of that line. */
  | { readonly to: string }
  /** Goes back to the end of the line they typed in last. */
  | { readonly back: true }
  /** Begins a new line below. */
  | { readonly newLine: true }
  /** Is in no line any more. */
  | { readonly leaves: true }
  /** Does nothing for so many milliseconds. */
  | { readonly thinks: number }
  /** Waits until Exo asks the model, for what is on the surface by then. */
  | { readonly until: "Exo is at it" };

/** A letter takes so long, some 80 words a minute: a fast typist, so that no pause comes from the typing itself. */
export const PACE_MS = 150;
/** The line the caret is in, on the page. */
const HERE = `document.activeElement?.closest(".b")?.dataset.id ?? null`;
/** Longer than the longest wait of the page's own (editor/finished-changes.ts), and the way to the model. */
const BEGINS_MS = 30_000;

/** Does `strokes` at `page`. `isAtIt`: whether a request is on its way; `goesOn` throws when the run is over. */
export async function doneByHand({ browser, putCaret, press, type }: ReturnType<typeof handsOn>, strokes: readonly Stroke[], pace: number, { isAtIt, goesOn }: { readonly isAtIt: () => boolean; readonly goesOn: () => void }): Promise<void> {
  let last: string | null = null;
  for (const stroke of strokes) {
    goesOn();
    if ("types" in stroke) {
      last = await browser.evaluate<string | null>(HERE);
      for (const letter of stroke.types) {
        await type(letter);
        await sleep(pace);
      }
    } else if ("erases" in stroke) {
      for (let left = stroke.erases; left > 0; left--) {
        await press("Backspace");
        await sleep(pace);
      }
    } else if ("to" in stroke) await putCaret(stroke.to);
    else if ("back" in stroke) {
      if (last === null) throw new Error("they typed in no line yet");
      await putCaret(last);
    } else if ("newLine" in stroke) {
      const was = await browser.evaluate<string | null>(HERE);
      await press("Enter");
      await limited("a new line", () => browser.wait(`(${HERE}) !== null && (${HERE}) !== ${JSON.stringify(was)}`), { browser });
    } else if ("leaves" in stroke) await browser.evaluate("document.activeElement?.blur()");
    else if ("thinks" in stroke) await sleep(stroke.thinks);
    else await limited("Exo to be at it", async () => { while (!isAtIt()) { goesOn(); await sleep(20); } }, { browser }, BEGINS_MS);
  }
}
