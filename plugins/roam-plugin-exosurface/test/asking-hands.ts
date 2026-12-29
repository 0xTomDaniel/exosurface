// Exo's circle and its field on a surface, in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";

export const EXO = `document.querySelector(".asking .go")`;
export const FIELD = `document.querySelector(".asking textarea")`;
export const SEND = `document.querySelector(".asking .main")`;
/** Presses Ctrl+J, which opens the field. */
export const ctrlJ = async (browser: Browser) => {
  for (const type of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "j", code: "KeyJ", windowsVirtualKeyCode: 74, modifiers: 2 });
};
