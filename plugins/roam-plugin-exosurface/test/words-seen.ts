// What a person sees of a line while Exo's words are played in it, frame by frame, for the test and the demo of that.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** `eye`: the letters a person sees. `all`: what stands there for a screen reader or a copy. `at`: in milliseconds. */
export interface Seen {
  readonly eye: string;
  readonly all: string;
  readonly at: number;
}
/** From now on the page notes each change of what that line shows. */
export const watch = (browser: Browser, ref: string) => browser.evaluate(`{
  const seen = window.seen = [];
  const look = () => {
    const line = document.querySelector('.b[data-id="${ref}"] .txt');
    if (line) {
      const eye = [...line.childNodes].filter((one) => !one.matches?.(".vh")).map((one) => one.textContent).join("");
      if (seen.at(-1)?.eye !== eye) seen.push({ eye, all: line.textContent, at: performance.now() });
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
