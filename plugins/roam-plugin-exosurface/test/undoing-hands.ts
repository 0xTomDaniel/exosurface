// A person's Ctrl+Z on a surface in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

const CTRL = 2;
const SHIFT = 8;
export function undoingOn(browser: Browser) {
  const press = async (modifiers: number) => {
    // The browser's own undo comes with the key too, as from a real keyboard: a page that leaves the key alone gets it.
    const commands = [modifiers & SHIFT ? "redo" : "undo"];
    const key = { key: modifiers & SHIFT ? "Z" : "z", code: "KeyZ", windowsVirtualKeyCode: 90, modifiers };
    await browser.call("Input.dispatchKeyEvent", { type: "rawKeyDown", ...key, commands });
    await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
  };
  return { undo: () => press(CTRL), redo: () => press(CTRL | SHIFT) };
}
