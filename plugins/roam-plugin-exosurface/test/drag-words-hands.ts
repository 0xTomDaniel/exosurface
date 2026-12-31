// A mouse dragged over the words of a surface's lines, in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { handleOn } from "./moving-hands.ts";

/** A place in a line: before which of the letters that a person sees there. */
export type Letter = readonly [ref: string, at: number];
interface Point {
  readonly x: number;
  readonly y: number;
}
const CTRL = 2;

export function dragWordsOn(browser: Browser) {
  const { mouse } = handleOn(browser);
  const point = (ref: string, at: number) => browser.evaluate<Point>(`(() => {
    const line = document.querySelector('.b[data-id="${ref}"] .txt');
    const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    let left = ${String(at)}, end;
    while (texts.nextNode()) {
      const text = texts.currentNode;
      if (text.length === 0 || text.parentElement.closest(".mk")) continue;
      const range = document.createRange();
      if (left < text.length) {
        range.setStart(text, left);
        range.setEnd(text, left + 1);
        const { left: x, top, bottom } = range.getBoundingClientRect();
        return { x: x + 1, y: (top + bottom) / 2 };
      }
      left -= text.length;
      range.selectNodeContents(text);
      const last = [...range.getClientRects()].at(-1);
      end = { x: last.right, y: (last.top + last.bottom) / 2 };
    }
    const { left: x, top } = line.getBoundingClientRect();
    return end ?? { x: x + 2, y: top + 10 };
  })()`);
  let at: Point = { x: 0, y: 0 };
  /** As a hand goes: over what lies between. */
  const goesTo = async (to: Point) => {
    const from = at;
    for (let n = 1; n <= 6; n++) await mouse("mouseMoved", at = { x: from.x + ((to.x - from.x) * n) / 6, y: from.y + ((to.y - from.y) * n) / 6 });
  };
  const goes = async (...to: Letter) => { await goesTo(await point(...to)); };
  const presses = async (...from: Letter) => {
    at = await point(...from);
    await mouse("mouseMoved", at, 0);
    await mouse("mousePressed", at);
  };
  const letGo = () => mouse("mouseReleased", at);
  /** Over these places one after the other, and holds there. */
  const over = async ([from, ...others]: readonly [Letter, ...Letter[]]) => {
    await presses(...from);
    for (const to of others) await goes(...to);
  };
  const withCtrl = (key: "c" | "v" | "x", command: "copy" | "paste" | "cut") => async () => {
    const code = { key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0), modifiers: CTRL };
    await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...code, commands: [command] });
    await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...code });
  };
  return {
    point, goes, goesTo, presses, letGo, over,
    selects: async (all: readonly [Letter, ...Letter[]]) => {
      await over(all);
      await letGo();
    },
    copy: withCtrl("c", "copy"), paste: withCtrl("v", "paste"), cut: withCtrl("x", "cut"),
    /** Presses the key of a letter, as a keyboard does: the page hears of the key before the letter comes. */
    letter: async (text: string) => {
      const key = { key: text, code: text === " " ? "Space" : `Key${text.toUpperCase()}`, windowsVirtualKeyCode: text.toUpperCase().charCodeAt(0) };
      await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, text });
      await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
    },
    /** The selected words as the browser has them, a line for each block; none: "". */
    words: () => browser.evaluate<string>(`String(getSelection()).replace(/\\n+/g, "\\n")`),
    /** The lines are not edited while words of several are selected. */
    switched: () => browser.evaluate<boolean>(`document.querySelector(".over-lines") !== null`),
  };
}
