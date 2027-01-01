// A person's hands on the outline and on the arrows that fold a section, in a real browser, for the tests and the demo.
import assert from "node:assert/strict";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import type { BlockBody } from "../editor/blocks.ts";
import { insert, plain } from "./every-kind.ts";

export const heading = (ref: string, words: string, level: 1 | 2 = 1, parent: string | null = null) =>
  insert(ref, { type: "text", text: true, value: { as: "heading", level } } satisfies BlockBody, { "": words }, parent);
export const line = (ref: string, words: string, parent: string | null = null) => insert(ref, plain, { "": words }, parent);

/** The outline as it reads: a line for each heading, two spaces for each it is under, and what is said behind it. */
const LISTED = `(() => {
  const read = (list, depth) => [...(list?.children ?? [])].flatMap((one) => {
    const button = one.querySelector(":scope > button");
    return ["  ".repeat(depth) + [...button.children].map((part) => part.textContent).join(", ") + (button.ariaCurrent ? " <" : ""), ...read(one.querySelector(":scope > ul"), depth + 1)];
  });
  return read(document.querySelector("nav.outline > ul"), 0);
})()`;
const OUTLINE = `[...document.querySelectorAll(".exo-bar button")].find((one) => one.textContent === "Outline")`;
export const entry = (words: string) => `[...document.querySelectorAll("nav.outline button")].find((one) => one.querySelector(".words").textContent === ${JSON.stringify(words)})`;

export function foldingOn(browser: Browser) {
  const arrow = (ref: string) => `document.querySelector('.b[data-id="${ref}"] .fold')`;
  /**
   * Presses with the mouse in the middle of what `find` finds, once nothing lies over it. What is not in the window is
   * not pressed: a button of the bar has to be there. `scrolls`: it is brought there first, up or down, as a person scrolls to a line or an entry.
   */
  const click = async (find: string, scrolls = false) => {
    const at = `((one) => { if (!one) return null; const { left, top, width, height } = one.getBoundingClientRect(), x = left + width / 2, y = top + height / 2; if (${String(scrolls)} && (y < 0 || y >= innerHeight)) { one.scrollIntoView({ block: "center" }); return null; } return one.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })(${find})`;
    await browser.wait(at);
    const place = await browser.evaluate<{ readonly x: number; readonly y: number }>(at);
    for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", clickCount: 1 });
  };
  return {
    arrow, click: (find: string) => click(find),
    /** Scrolls a block to the middle of the window. */
    scrollTo: async (ref: string) => { await browser.evaluate(`document.querySelector('.b[data-id="${ref}"]').scrollIntoView({ block: "center" })`); },
    /** Presses the arrow of a heading: it folds, or opens. */
    fold: (ref: string) => click(arrow(ref), true),
    /** What stands behind a heading: "" while it is open. */
    says: async (ref: string, words: string) => { await browser.wait(`document.querySelector('.b[data-id="${ref}"] .folds')?.textContent === ${JSON.stringify(words)}`); },
    /** Opens the outline or closes it. */
    outline: () => click(OUTLINE),
    /** Waits until the open outline reads so. */
    lists: async (...entries: readonly string[]) => {
      try {
        await browser.wait(`JSON.stringify(${LISTED}) === ${JSON.stringify(JSON.stringify(entries))}`);
      } catch {
        assert.deepEqual(await browser.evaluate(LISTED), entries);
      }
    },
    /** Chooses a heading in the open outline. */
    jump: (words: string) => click(entry(words), true),
    /** Waits until a block is in view, clear of the bar at the top and the foot. */
    inView: async (ref: string) => {
      await browser.wait(`((one) => one.checkVisibility() && one.getBoundingClientRect().top >= document.querySelector(".exo-bar").getBoundingClientRect().bottom && one.getBoundingClientRect().bottom <= innerHeight - 60)(document.querySelector('.b[data-id="${ref}"]'))`);
    },
  };
}
