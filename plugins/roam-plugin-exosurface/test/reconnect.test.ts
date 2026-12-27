// A page whose connection breaks and comes back is the page it was, on Pi Roam's offline test server and in its browser: the
// person goes on typing in the same field, at the same place, and what they typed as it broke is saved.
import assert from "node:assert/strict";
import { it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { openEstimate } from "../demo/estimate.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
const NOTE = "Other note";

void it("rule: a page whose connection breaks on a letter keeps its field, focus and caret, saves the letter once and takes the next one", { skip }, async (t) => {
  const estimate = await openEstimate();
  try {
    const { browser } = estimate.page;
    const field = `person.field(${JSON.stringify(NOTE)})`;
    /** What is saved of the note, once it is `words` or 15 s have gone. */
    const saved = async (words: string) => {
      const now = async () => (await estimate.saved()).find(({ ref }) => ref === "note")?.words["value"];
      for (let left = 150; left > 0 && (await now()) !== words; left--) await sleep(100);
      return now();
    };
    const type = (text: string) => browser.call("Input.insertText", { text });
    await estimate.fill(NOTE, "eave it at the door");
    assert.equal(await saved("eave it at the door"), "eave it at the door");
    for (const event of ["rawKeyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type: event, key: "Home", code: "Home", windowsVirtualKeyCode: 36 });
    // It breaks in the letter's own event, so the letter cannot have left the page.
    await browser.evaluate(`void ((window.before = ${field}).addEventListener("input", () => window.reconnect(), { once: true }))`);
    await type("L");
    const kept = await saved("Leave it at the door");
    const after = {
      saved: kept,
      shown: (await estimate.field(NOTE)).trim(),
      field: await browser.evaluate<boolean>(`${field} === window.before`),
      caret: await browser.evaluate<boolean>(`(() => {
        let one = document.activeElement;
        while (one?.shadowRoot?.activeElement) one = one.shadowRoot.activeElement;
        return one !== null && one === ${field};
      })()`),
    };
    t.diagnostic(JSON.stringify(after));
    assert.deepEqual(after, { saved: "Leave it at the door", shown: "Leave it at the door", field: true, caret: true });
    await type("-");
    assert.equal(await saved("L-eave it at the door"), "L-eave it at the door");
  } finally {
    await estimate.close();
  }
});
