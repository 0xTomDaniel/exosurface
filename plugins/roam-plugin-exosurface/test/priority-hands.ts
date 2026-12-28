// A person's hands and eyes on the priorities of a surface's lines, in a real browser, for the tests and the demo.
import type { Browser } from "@earendil-works/pi-roam/v1/testing";
import { handleOn } from "./moving-hands.ts";

export const SORT = "Sort list by priority";
export const PRIORITIES = ["High", "Medium", "Low", "No priority"];

export const priorityOn = (browser: Browser) => {
  const tag = (ref: string) => `document.querySelector('.b[data-id="${ref}"] .pri')`;
  const open = `document.querySelector("[role=menu]")`;
  return {
    tag,
    /** Waits until the line's tag says this; "": it has none. */
    says: (ref: string, said: string) => browser.wait(`((tag) => (tag?.checkVisibility() ? tag.textContent : "") === ${JSON.stringify(said)})(${tag(ref)})`),
    press: async (ref: string) => {
      const at = await handleOn(browser).middle(tag(ref));
      for (const type of ["mousePressed", "mouseReleased"]) await browser.call("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
      await browser.wait(open);
    },
    tap: async (ref: string) => {
      await browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [await handleOn(browser).middle(tag(ref))] });
      await browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await browser.wait(open);
    },
    /** Enter on the tag, as someone without a mouse does. */
    key: async (ref: string) => {
      await browser.evaluate(`${tag(ref)}.focus()`);
      for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, ...(type === "keyDown" && { text: "\r" }) });
      await browser.wait(open);
    },
  };
};

/** Notes from now on the ids of the operations with a move in them that this page sends. */
export async function movesSent(browser: Browser) {
  await browser.evaluate(`(() => { const { send } = WebSocket.prototype; window.moves = []; WebSocket.prototype.send = function (data) { const said = typeof data === "string" ? data : new TextDecoder().decode(data); if (said.includes('"do":"move"')) window.moves.push(said); return send.call(this, data); }; })()`);
  return async () => {
    const sent = await browser.evaluate<readonly string[]>("window.moves");
    return sent.map((said) => {
      const id = /"id":"([\w-]{36})"/.exec(said)?.[1];
      if (id === undefined) throw new Error(`an operation without an id: ${said}`);
      return id;
    });
  };
}
