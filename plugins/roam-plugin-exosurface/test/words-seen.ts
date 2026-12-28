// What a person sees of a line while Exo's words are played in it, frame by frame, for the test and the demo of that.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** `eye`: the letters a person sees. `all`: what stands there for a screen reader or a copy. `off`: how far Exo's cursor is from the end of the last letter seen, across and down, in pixels; null: no letter, or no cursor in sight. `at`: in milliseconds. */
export interface Seen {
  readonly eye: string;
  readonly all: string;
  readonly off: readonly [across: number, down: number] | null;
  readonly at: number;
}
/** The texts a line draws for the eye, as the browser lays them out: not one that is see-through or cut away to nothing. */
const DRAWN = `(line) => {
  const isCut = (one) => {
    const { overflowX, overflowY } = getComputedStyle(one), { width, height } = one.getBoundingClientRect();
    return (overflowX !== "visible" && width < 2) || (overflowY !== "visible" && height < 2);
  };
  const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), drawn = [];
  for (let text = texts.nextNode(); text; text = texts.nextNode()) {
    let one = text.parentElement;
    const isSeen = text.length > 0 && one.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    while (one !== line && !isCut(one)) one = one.parentElement;
    if (isSeen && one === line) drawn.push(text);
  }
  return drawn;
}`;
/** In the page: the letters of that line a person sees. */
export const seenOf = (ref: string) => `(${DRAWN})(document.querySelector('.b[data-id="${ref}"] .txt')).map((one) => one.data).join("")`;
/** From now on the page notes each change of what that line shows. */
export const watch = (browser: Browser, ref: string) => browser.evaluate(`{
  const seen = window.seen = [], drawn = ${DRAWN};
  const off = (letters) => {
    const cursor = document.querySelector(".exo-cursor");
    if (!letters || !cursor?.checkVisibility()) return null;
    const last = document.createRange();
    last.setStart(letters, letters.length - 1);
    last.setEnd(letters, letters.length);
    const letter = [...last.getClientRects()].at(-1), at = cursor.getBoundingClientRect();
    return [at.left - letter.right, at.top - letter.top];
  };
  const look = () => {
    const line = document.querySelector('.b[data-id="${ref}"] .txt');
    if (line) {
      const texts = drawn(line), eye = texts.map((one) => one.data).join("");
      if (seen.at(-1)?.eye !== eye) seen.push({ eye, all: line.textContent, off: off(texts.at(-1)), at: performance.now() });
    }
    if (window.seen === seen) requestAnimationFrame(() => { frame.disconnect(); frame.observe(document.body); });
  };
  // It is told in the frame itself, after all that others do in it. In a task behind the frame the page may be on its way to the next one, as nobody sees it.
  const frame = new ResizeObserver(look);
  look();
}`);
/** Waits until the line shows these words, and gives all it showed since. */
export async function seenUntil(browser: Browser, words: string): Promise<readonly Seen[]> {
  await browser.wait(`window.seen.at(-1)?.eye === ${JSON.stringify(words)}`);
  return browser.evaluate<readonly Seen[]>("window.seen");
}
/** As a person who prefers reduced motion has it. */
export const calm = (browser: Browser) => browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
