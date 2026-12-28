// A person's eyes and hands on lines with bold, italics, code and links, for their tests and demo/surface looks: what is seen in a
// line, and a press on one of its letters, wherever that is drawn.
import type { Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { handsOn } from "../demo/surface-page.ts";

type Hands = Pick<ReturnType<typeof handsOn>, "browser" | "part" | "wait">;
interface Place { readonly x: number; readonly y: number }

export function looksOn({ browser, part, wait }: Hands, { phone }: Pick<Viewport, "phone">) {
  const line = (ref: string, slot = "") => (slot === "" ? part(ref, ".txt:not([data-slot])") : part(ref, `.txt[data-slot="${slot}"]`));
  /** The left part of a letter of the line, counted with its marks, once it is in sight and nothing lies over it. */
  const letter = async (one: string, at: number): Promise<Place> => {
    const place = `((one) => {
      const texts = document.createTreeWalker(one, NodeFilter.SHOW_TEXT);
      let left = ${String(at)};
      while (texts.nextNode() && left >= texts.currentNode.length) left -= texts.currentNode.length;
      const range = document.createRange();
      range.setStart(texts.currentNode, left);
      range.setEnd(texts.currentNode, left + 1);
      const inSight = range.getBoundingClientRect();
      if (inSight.top < 80 || inSight.bottom > innerHeight - 120) one.scrollIntoView({ block: "center" });
      const { left: x, top, width, height } = range.getClientRects()[0], y = top + height / 2;
      return one.contains(document.elementFromPoint(x + width / 4, y)) ? { x: x + width / 4, y } : null;
    })(${one})`;
    await wait(place);
    return browser.evaluate<Place>(place);
  };
  const mouse = (type: string, place: Place, clickCount = 1) => browser.call("Input.dispatchMouseEvent", { type, ...place, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount });
  /** Two frames: what follows a press is over, and drawn. */
  const settled = () => browser.evaluate("new Promise((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done); }); }); })");
  const pressOn = async (place: Place, times = 1, atOnce = false) => {
    for (let count = 1; count <= times; count++) {
      if (phone) {
        await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [place] });
        await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await mouse("mousePressed", place, count);
        await mouse("mouseReleased", place, count);
      }
      if (!atOnce || count === times) await settled();
    }
  };
  return {
    line, letter, pressOn, settled,
    /** What a person sees in the line. */
    reads: (ref: string, slot?: string) => browser.evaluate<string>(`${line(ref, slot)}.innerText`),
    until: (ref: string, words: string, slot?: string) => wait(`${line(ref, slot)}?.innerText === ${JSON.stringify(words)}`),
    /** The parts of the line with a look of their own. */
    styles: (ref: string, slot?: string) => browser.evaluate<readonly string[]>(`[...${line(ref, slot)}.querySelectorAll("*")].filter((one) => one.checkVisibility()).map((one) => {
      const { fontWeight, fontStyle, fontFamily, textDecorationLine } = getComputedStyle(one), around = getComputedStyle(one.parentElement);
      const look = fontFamily !== around.fontFamily ? "code" : one.href ? "link" : fontStyle !== around.fontStyle ? "italic" : Number(fontWeight) > Number(around.fontWeight) ? "bold" : "none";
      return look + ": " + one.innerText;
    })`),
    rows: (ref: string) => browser.evaluate<number>(`(() => { const all = document.createRange(); all.selectNodeContents(${line(ref)}); return new Set([...all.getClientRects()].map(({ top }) => Math.round(top / 8))).size; })()`),
    selected: () => browser.evaluate<string>("getSelection().toString()"),
    /** Presses the left part of that letter, so that the cursor belongs before it. `atOnce`: the second press comes before the page has done anything after the first. */
    pressAt: async (ref: string, at: number, times = 1, { slot, atOnce }: { readonly slot?: string; readonly atOnce?: boolean } = {}) => { await pressOn(await letter(line(ref, slot), at), times, atOnce); },
    /** Presses in the line, right of its last letter. */
    pressAfter: async (ref: string) => {
      const place = await browser.evaluate<Place>(`((one) => { one.scrollIntoView({ block: "center" }); const all = document.createRange(); all.selectNodeContents(one); const last = [...all.getClientRects()].at(-1); return { x: last.right + 12, y: last.top + last.height / 2 }; })(${line(ref)})`);
      await pressOn(place);
    },
    leave: async () => {
      await browser.evaluate("document.activeElement.blur()");
      await settled();
    },
    drag: async (from: string, at: number, to: string, end: number) => {
      const [start, stop] = [await letter(line(from), at), await letter(line(to), end)];
      await mouse("mousePressed", start);
      for (const part of [0.3, 0.7, 1]) await mouse("mouseMoved", { x: start.x + (stop.x - start.x) * part, y: start.y + (stop.y - start.y) * part });
      await mouse("mouseReleased", stop);
      await settled();
    },
    shiftArrow: async (key: "ArrowRight" | "ArrowLeft") => {
      for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "ArrowRight" ? 39 : 37, modifiers: 8 });
    },
  };
}
