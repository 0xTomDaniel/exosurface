// What a person sees of a line while Exo's words are played in it, frame by frame, for the test and the demo of that.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** `eye`: the letters a person sees. `all`: what stands there for a screen reader or a copy. `off`: how far Exo's cursor is from the end of the last letter seen, across and down, in pixels; null: no letter, or no cursor that writes. `at`: in milliseconds. */
export interface Seen {
  readonly eye: string;
  readonly all: string;
  readonly off: readonly [across: number, down: number] | null;
  readonly at: number;
}
/** From now on the page notes each change of what that line shows. */
export const watch = (browser: Browser, ref: string) => browser.evaluate(`{
  const seen = window.seen = [];
  const off = (letters) => {
    const cursor = document.querySelector(".exo-cursor.ink.writing");
    if (!letters?.length || !cursor?.checkVisibility()) return null;
    const last = document.createRange();
    last.setStart(letters, letters.length - 1);
    last.setEnd(letters, letters.length);
    const letter = [...last.getClientRects()].at(-1), at = cursor.getBoundingClientRect();
    return [at.left - letter.right, at.top - letter.top];
  };
  const look = () => {
    const line = document.querySelector('.b[data-id="${ref}"] .txt');
    if (line) {
      const eye = [...line.childNodes].filter((one) => !one.matches?.(".vh")).map((one) => one.textContent).join("");
      if (seen.at(-1)?.eye !== eye) seen.push({ eye, all: line.textContent, off: off(line.firstChild), at: performance.now() });
    }
    if (window.seen === seen) requestAnimationFrame(look);
  };
  look();
}`);
/** Waits until the line shows these words, and gives all it showed since. */
export async function seenUntil(browser: Browser, words: string): Promise<readonly Seen[]> {
  await browser.wait(`window.seen.at(-1)?.eye === ${JSON.stringify(words)}`);
  return browser.evaluate<readonly Seen[]>("window.seen");
}
/** As a person who prefers reduced motion has it. */
export const calm = (browser: Browser) => browser.call("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
