// A person's hands on the handles beside a surface's blocks, in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

interface Point {
  readonly x: number;
  readonly y: number;
}
const MENU = `document.querySelector("[role=menu]")`;
const SEEN = `[...document.querySelectorAll(".sheet .b")].filter((one) => one.checkVisibility({ checkOpacity: true })).map((one) => one.querySelector(".txt").textContent)`;

export function handleOn(browser: Browser) {
  const handle = (ref: string) => `document.querySelector('[data-id="${ref}"] > .hd')`;
  const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", { x, y }: Point) =>
    browser.call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
  const there = (ref: string, is: boolean) => browser.wait(`(${handle(ref)}?.checkVisibility() ?? false) === ${String(is)}`);
  const middle = async (one: string): Promise<Point> =>
    browser.evaluate<Point>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))(${one}.getBoundingClientRect())`);
  const click = async (one: string) => {
    const at = await middle(one);
    await mouse("mousePressed", at);
    await mouse("mouseReleased", at);
  };
  const items = () => browser.evaluate<readonly string[]>(`[...(${MENU}?.querySelectorAll("[role=menuitem]") ?? [])].map((item) => item.textContent)`);
  return {
    handle, there, mouse, middle, items,
    /** Presses the handle of a block with the mouse, which opens its menu. */
    press: async (ref: string) => {
      await there(ref, true);
      await click(handle(ref));
      await browser.wait(MENU);
    },
    /** Presses a key on the handle, as someone without a mouse does. */
    key: async (ref: string, key: "Enter") => {
      await there(ref, true);
      await browser.evaluate(`${handle(ref)}.focus()`);
      for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
      await browser.wait(MENU);
    },
    choose: async (name: string) => { await click(`[...${MENU}.querySelectorAll("[role=menuitem]")].find((item) => item.textContent === ${JSON.stringify(name)})`); },
    /** Waits until the page shows these lines, in this order. */
    shows: async (words: readonly string[]) => { await browser.wait(`JSON.stringify(${SEEN}) === ${JSON.stringify(JSON.stringify(words))}`); },
  };
}
