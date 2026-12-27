// roam-page-turns#acceptance-denied: with the surface open in a browser, Pi Roam takes the right to change it, first from the
// person, then from Exo as the session's agent. Read from the open page, the saved surface and the requests the model received.
import assert from "node:assert/strict";
import { it } from "node:test";
import { notTheOwner, openEstimate, PRESS, pressLater } from "../demo/estimate.ts";
import { wordsOf } from "../demo/scripted-model.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("refuses a press of someone whose right went while the page was open, and then a change of Exo's; nothing is saved", { skip }, async () => {
  const estimate = await openEstimate("light", undefined, notTheOwner);
  try {
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.savedAs({ quantity: "6", price: "7" });
    const before = await estimate.saved();
    const presses = () => estimate.turns().filter((words) => PRESS.test(words)).length;

    await estimate.role("person", "viewer");
    await estimate.press();
    assert.equal(await estimate.told(), "You do not have the right to do this on this surface. Nothing was changed.");
    assert.deepEqual(await estimate.saved(), before, "a viewer still reads the surface, unchanged");

    await estimate.role("person", "editor");
    await estimate.role("exo", "viewer");
    await estimate.press();
    await estimate.ended(2);
    const answer = wordsOf(estimate.model.requests.at(-1)?.messages.at(-1) ?? { role: "none" });
    assert.match(answer, /You do not have the right to do this on this surface\. Nothing was changed\./, "Exo reads why");
    assert.deepEqual(await estimate.saved(), before, "Exo changed nothing");
    assert.equal(await estimate.shown(), "none yet");

    await estimate.role("exo", "editor");
    await pressLater(estimate, "8", "476"); // 68 at 7 each: behind any turn the refused press could have started.
    assert.equal(presses(), 99, "the refused press started no turn");
    assert.deepEqual(estimate.page.browser.errors, []);
    assert.deepEqual(estimate.page.server.errors, []);
  } finally {
    await estimate.close();
  }
});
