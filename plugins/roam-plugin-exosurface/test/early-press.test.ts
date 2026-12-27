// roam-page-turns#acceptance-press before the page has the surface: its button is there as soon as it is drawn, and the page's
// claim (own-page.tsx) may be answered later.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openEstimate, PRESS } from "../demo/estimate.ts";
import { limited } from "../demo/limits.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
/** In each page from its start: the page's claim is not sent until `claim()`. */
const HOLD_CLAIM = `{
  const { send } = WebSocket.prototype;
  const kept = [];
  let holds = true;
  WebSocket.prototype.send = function (frame) {
    if (holds && (typeof frame === "string" ? frame : new TextDecoder().decode(frame)).includes("surface-place")) kept.push([this, frame]);
    else send.call(this, frame);
  };
  window.claim = () => { holds = false; for (const [socket, frame] of kept.splice(0)) send.call(socket, frame); return true; };
  window.claims = () => kept.length;
}`;

for (const by of ["mouse", "key"] as const)
  void it(`a press by ${by} before the page has the surface is not sent and the page says so; the next one goes once`, { skip }, async () => {
    const estimate = await openEstimate();
    try {
      const { browser, server } = estimate.page;
      // As in reload.test.ts.
      browser.allowWarnings("the simple view");
      await estimate.fill("Quantity", "6");
      await estimate.fill("Unit price", "7");
      await estimate.savedAs({ quantity: "6", price: "7" });
      await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: HOLD_CLAIM });
      await limited("a page whose claim is not answered", async () => {
        await browser.reload();
        await browser.wait(`window.claims() > 0 && person.button("Work it out") !== undefined`);
      }, estimate.page);
      if (by === "mouse") await estimate.press();
      else {
        await browser.evaluate(`person.button("Work it out").focus()`);
        await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
        await browser.call("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
      }
      assert.equal(await estimate.told(), "This was not sent. Press it again.");
      assert.equal(await browser.evaluate(`person.button("Work it out").getBoundingClientRect().bottom <= document.querySelector("[role=alert]").getBoundingClientRect().top`), true, "at the foot, where it moves no line");

      await browser.evaluate("window.claim()");
      // The page has the surface once its fields can be typed in.
      await estimate.fill("Other note", "here");
      assert.deepEqual(await estimate.delivered(), [], "nothing was sent, nor is it now");
      await estimate.press();
      assert.equal(await browser.evaluate(`document.querySelector("[role=alert]")`), null, "it asks for no third press");
      await estimate.total("42");
      await estimate.rested();
      assert.equal((await estimate.delivered()).length, 1);
      assert.equal(estimate.turns().filter((words) => PRESS.test(words)).length, 1, "Exo was asked once");
      assert.deepEqual([browser.errors, server.errors], [[], []]);
    } finally {
      await estimate.close();
    }
  });
