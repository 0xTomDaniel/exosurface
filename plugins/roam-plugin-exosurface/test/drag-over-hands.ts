// A person's mouse dragged over a surface's blocks from the empty space around them, in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { handleOn } from "./moving-hands.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}
/** The rectangle of a drag that goes on. */
export const REACH = `document.querySelector(".reach")`;

export function dragOverOn(browser: Browser) {
  const { mouse } = handleOn(browser);
  const box = (ref: string) => browser.evaluate<Readonly<Record<"left" | "top" | "right" | "bottom" | "height", number>>>(`document.querySelector('[data-id="${ref}"]').getBoundingClientRect().toJSON()`);
  let at: Point = { x: 0, y: 0 };
  /** Moves the pressed mouse there, as a hand does: over what lies between. */
  const goes = async (to: Point) => {
    const from = at;
    for (let n = 1; n <= 5; n++) await mouse("mouseMoved", at = { x: from.x + ((to.x - from.x) * n) / 5, y: from.y + ((to.y - from.y) * n) / 5 });
  };
  const presses = async (from: Point) => {
    at = from;
    await mouse("mouseMoved", at, 0);
    await mouse("mousePressed", at);
  };
  /** The empty space beside a block: left of its handle, or behind its end. */
  const beside = async (ref: string, side: "left" | "right" = "left"): Promise<Point> => {
    const { left, right, top, bottom } = await box(ref);
    return { x: side === "left" ? left - 29 : right + 6, y: (top + bottom) / 2 };
  };
  const letGo = () => mouse("mouseReleased", at);
  return {
    box, beside, presses, goes, letGo,
    /** Drags from beside the first of these blocks to beside each of the others, one after the other, and holds there. */
    over: async (refs: readonly string[], side?: "left" | "right") => {
      const [first = "", ...others] = refs;
      await presses(await beside(first, side));
      for (const ref of others) await goes(await beside(ref, side));
    },
    /** The same, and lets go. */
    selects: async (refs: readonly string[], side?: "left" | "right") => {
      const [first = "", ...others] = refs;
      await presses(await beside(first, side));
      for (const ref of others) await goes(await beside(ref, side));
      await letGo();
    },
  };
}
