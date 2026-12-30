// A person at Exo's sidebar with one way of working, the keyboard alone or a finger, for the tests of Trash and demo/trash-whole;
// and all that a surface shows them, to compare what came back with what went.
import assert from "node:assert/strict";
import { versionsOn } from "../versions-hands.ts";
import type { RoamWindow } from "./roam-window.ts";

export type Way = "keyboard" | "touch";
const js = JSON.stringify;
/** The most presses of Tab from one thing to another on the page. */
const TABS = 80;

/**
 * Why what `selector` finds is not wholly there to see and to press: outside the window or its scrolled part, its words cut, or
 * something over it; null when it is.
 */
const AMISS = (selector: string) => `((one) => {
  if (!one?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return "not there";
  const { left, top, right, bottom } = one.getBoundingClientRect();
  // Scrolled to, an edge is a part of a pixel off.
  if (left < -1 || top < -1 || right > innerWidth + 1 || bottom > innerHeight + 1) return "outside the window";
  for (let around = one.parentElement; around !== null; around = around.parentElement) {
    if (getComputedStyle(around).overflow === "visible") continue;
    const part = around.getBoundingClientRect();
    if (left < part.left - 1 || top < part.top - 1 || right > part.right + 1 || bottom > part.bottom + 1) return "cut off by " + (around.className || around.nodeName);
  }
  if (one.scrollWidth > one.clientWidth + 1) return "wider than its place";
  const corners = [[left + 3, top + 3], [right - 3, top + 3], [left + 3, bottom - 3], [right - 3, bottom - 3], [(left + right) / 2, (top + bottom) / 2]];
  const over = corners.map(([x, y]) => document.elementFromPoint(x, y)).find((hit) => !(one.contains(hit) || hit?.contains(one)));
  return over === undefined ? null : "under " + (over?.className || over?.nodeName);
})(document.querySelector(${js(selector)}))`;

export function trashHands({ browser }: Pick<RoamWindow, "browser">, way: Way) {
  const key = async (name: "Tab" | "Enter", code: number) => {
    const at = { key: name, code: name, windowsVirtualKeyCode: code };
    await browser.call("Input.dispatchKeyEvent", { type: name === "Enter" ? "keyDown" : "rawKeyDown", ...at, ...(name === "Enter" ? { text: "\r" } : {}) });
    await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...at });
  };
  /** Waits until what `selector` finds stands whole and free on the screen; it is not scrolled there. */
  const whole = async (selector: string) => {
    const end = Date.now() + 15_000;
    for (;;) {
      const amiss = await browser.evaluate<string | null>(AMISS(selector));
      if (amiss === null) return;
      assert.ok(Date.now() < end, `${selector}: ${amiss}`);
      await new Promise((done) => setTimeout(done, 30));
    }
  };
  /** Presses what `selector` finds: with Tab up to it and Enter, or with a finger on its middle. */
  const press = async (selector: string) => {
    await browser.wait(`document.querySelector(${js(selector)})?.checkVisibility() === true && !document.querySelector(${js(selector)}).disabled`);
    if (way === "keyboard") {
      const isThere = () => browser.evaluate<boolean>(`document.activeElement?.matches(${js(selector)}) === true`);
      for (let left = TABS; !(await isThere()); left--) {
        assert.ok(left > 0, `Tab does not lead to ${selector}`);
        await key("Tab", 9);
      }
      await whole(selector);
      await key("Enter", 13);
      return;
    }
    await browser.evaluate(`document.querySelector(${js(selector)}).scrollIntoView({ block: "nearest" })`);
    await whole(selector);
    const { x, y, width, height } = await browser.box(selector);
    await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x + width / 2, y: y + height / 2 }] });
    await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  return {
    whole,
    press,
    /** Opens the menu of `session`'s row. */
    menu: async (session: string) => {
      await press(`[data-exo-row="${session}"] + [data-exo-row-menu]`);
      await whole("[data-exo-delete]");
      await browser.settled("[role=menu]");
    },
    /** Presses Delete in the menu that is open: the message is in sight then, without a scroll. */
    remove: async (session: string) => {
      if (way === "keyboard") {
        await browser.wait(`document.querySelector("[role=menu]")?.contains(document.activeElement) === true`);
        // The menu itself may have the focus: the arrow then goes to its first line.
        if (!(await browser.evaluate<boolean>(`document.activeElement.matches("[data-exo-delete]")`)))
          for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40 });
        await browser.wait(`document.activeElement?.matches("[data-exo-delete]") === true`);
        await key("Enter", 13);
      } else await press("[data-exo-delete]");
      await whole(`[data-exo-deleted="${session}"]`);
      await whole("[data-exo-undo]");
    },
    /** Every row of Trash, which is open, one after another: each is whole once it is scrolled to. */
    rows: async (...sessions: readonly string[]) => {
      for (const session of sessions) {
        const row = `[data-exo-in-trash="${session}"]`;
        await browser.wait(`document.querySelector(${js(row)}) !== null`);
        await browser.evaluate(`document.querySelector(${js(row)}).scrollIntoView({ block: "nearest" })`);
        await whole(row);
      }
    },
  };
}

/** All that the surface in view shows: its name, lines and values, what is said on `line`, and the words of its list of versions. */
export async function wholeSurface(window: RoamWindow, line: string) {
  const { browser } = window;
  const hands = versionsOn(browser);
  const { title } = await window.read();
  const { lines, values } = await window.written();
  const marks = `.tail [aria-label^=${js(`Comments on ${line}`)}]`;
  await browser.wait(`document.querySelector(${js(marks)})?.checkVisibility() === true`);
  await browser.click(marks);
  await browser.wait(`document.querySelector(".thread .msg") !== null`);
  const thread = await browser.evaluate<readonly string[]>(`[...document.querySelectorAll(".thread .msg")].map((one) => one.innerText)`);
  await hands.press("Versions");
  const list = `document.querySelector("[role=dialog][aria-label=Versions]")`;
  await browser.wait(`${list}?.getAttribute("aria-busy") === "false"`);
  // Its first line is the surface of now, with the time it is.
  const versions = (await browser.evaluate<string>(`${list}.innerText.replace(/\\s+/g, " ").trim()`)).replace(/^.*? Now /u, "");
  await browser.escape();
  await browser.wait(`${list} === null`);
  return { title, lines, values, thread, versions };
}
