// A person's hands on the handles beside a surface's blocks, in a real browser, for the tests and the demo.
import assert from "node:assert/strict";
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

interface Point {
  readonly x: number;
  readonly y: number;
}
/** Where a dragged block is let go: a place of another block. */
type To = { readonly above: string } | { readonly below: string } | { readonly rightOf: string };
const MENU = `document.querySelector("[role=menu]")`;
const SEEN = `[...document.querySelectorAll(".sheet .b")].filter((one) => one.checkVisibility({ checkOpacity: true })).map((one) => one.querySelector(".txt").textContent)`;

export function handleOn(browser: Browser) {
  /** Of a line, a step or a row, or the one above columns. */
  const handle = (ref: string) => `document.querySelector('[data-id="${ref}"] > .hd, tr[data-id="${ref}"] > td > .hd, .over:has(+ [data-id="${ref}"]) > .hd')`;
  const box = (ref: string) => browser.evaluate<Readonly<Record<"left" | "top" | "right" | "bottom" | "width", number>>>(`document.querySelector('[data-id="${ref}"]').getBoundingClientRect().toJSON()`);
  const mouse = (type: "mousePressed" | "mouseMoved" | "mouseReleased", { x, y }: Point, buttons = type === "mouseReleased" ? 0 : 1) =>
    browser.call("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && buttons === 0 ? "none" : "left", buttons, clickCount: 1 });
  const there = (ref: string, is: boolean) => browser.wait(`(${handle(ref)}?.checkVisibility() ?? false) === ${String(is)}`);
  const middle = async (one: string): Promise<Point> =>
    browser.evaluate<Point>(`(({ left, top, width, height }) => ({ x: left + width / 2, y: top + height / 2 }))(${one}.getBoundingClientRect())`);
  const click = async (one: string) => {
    const at = await middle(one);
    await mouse("mousePressed", at);
    await mouse("mouseReleased", at);
  };
  const tap = async (one: string) => {
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await middle(one)] });
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  const itemOf = (name: string) => `[...${MENU}.querySelectorAll("[role=menuitem]")].find((item) => item.textContent === ${JSON.stringify(name)})`;
  const items = () => browser.evaluate<readonly string[]>(`[...(${MENU}?.querySelectorAll("[role=menuitem]") ?? [])].map((item) => item.textContent)`);
  const placeAt = async (to: To): Promise<Point> => {
    const target = await box("above" in to ? to.above : "below" in to ? to.below : to.rightOf);
    return "above" in to ? { x: target.left + 60, y: target.top + 2 } : "below" in to ? { x: target.left + 60, y: target.bottom - 2 } : { x: target.right - 20, y: (target.top + target.bottom) / 2 };
  };
  let at: Point = { x: 0, y: 0 };
  /** Drags the handle of a block to a place, and holds it there. */
  const lift = async (ref: string, to: To) => {
    await there(ref, true);
    // As a hand comes: over the block, beside it, to its handle.
    const { left, top } = await box(ref);
    for (const x of [left + 30, left - 15]) await mouse("mouseMoved", { x, y: top + 10 }, 0);
    const from = await middle(handle(ref));
    await mouse("mouseMoved", from, 0);
    await mouse("mousePressed", from);
    await mouse("mouseMoved", { x: from.x + 4, y: from.y + 8 });
    at = await placeAt(to);
    await mouse("mouseMoved", at);
  };
  /** Until a click is heard again: the page swallows those that the browser makes of a drag's end, until a timer that may wait for the next frame. */
  const settled = () => browser.evaluate("new Promise((done) => { requestAnimationFrame(() => { requestAnimationFrame(() => { setTimeout(done); }); }); })");
  const letGo = async () => {
    await mouse("mouseReleased", at);
    await settled();
  };
  return {
    handle, there, mouse, middle, items, lift, letGo, touch: tap,
    drag: async (ref: string, to: To) => {
      await lift(ref, to);
      await letGo();
    },
    /** The same with a finger. */
    dragByFinger: async (ref: string, to: To) => {
      await there(ref, true);
      const from = await middle(handle(ref));
      for (const [type, points] of [["touchStart", [from]], ["touchMove", [{ x: from.x + 4, y: from.y + 8 }]], ["touchMove", [await placeAt(to)]], ["touchEnd", []]] as const) await browser.call("Input.dispatchTouchEvent", { type, touchPoints: points });
      await settled();
    },
    /** The blocks shown as lifted. */
    lifted: () => browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".sheet .lift")].map((one) => one.dataset.id)`),
    /** Waits until one line stands left of another, at the same height, each in a column. */
    beside: async (left: string, right: string) => {
      await browser.wait(`((one, other) => one?.closest(".col") && other?.closest(".col") && Math.abs(one.getBoundingClientRect().top - other.getBoundingClientRect().top) < 2 && one.getBoundingClientRect().right < other.getBoundingClientRect().left)(document.querySelector('[data-id="${left}"]'), document.querySelector('[data-id="${right}"]'))`);
    },
    /** Waits until a line stands in no column. */
    full: async (ref: string) => { await browser.wait(`document.querySelector('[data-id="${ref}"]')?.parentElement === document.querySelector(".sheet")`); },
    /** Ctrl and Shift with an arrow, in the line with the cursor. */
    arrow: async (key: "ArrowUp" | "ArrowDown") => {
      for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key, code: key, windowsVirtualKeyCode: key === "ArrowUp" ? 38 : 40, modifiers: 10 });
    },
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
    choose: async (name: string) => { await click(itemOf(name)); },
    /** Opens the menu with a finger, and takes these one after the other. */
    tap: async (ref: string, ...names: readonly string[]) => {
      await there(ref, true);
      await tap(handle(ref));
      await browser.wait(MENU);
      for (const name of names) await tap(itemOf(name));
    },
    /** Goes down the open menu with the arrow to these one after the other, each taken with Enter. */
    byKeys: async (press: (key: "ArrowDown" | "Enter") => Promise<void>, ...names: readonly string[]) => {
      for (const name of names) {
        for (let left = (await items()).indexOf(name); left > 0; left--) await press("ArrowDown");
        assert.equal(await browser.evaluate("document.activeElement.textContent"), name);
        await press("Enter");
      }
    },
    /** Waits until the page shows these lines, in this order. */
    shows: async (words: readonly string[]) => { await browser.wait(`JSON.stringify(${SEEN}) === ${JSON.stringify(JSON.stringify(words))}`); },
  };
}
