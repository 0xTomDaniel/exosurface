// roam-page-turns#acceptance-press: one press is one turn of Exo's in the surface's session, by the person signed in, with the
// button's action and only the values it offers. Read from the requests the model received, and Exo's answer from the open page.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Estimate, openEstimate, PRESS, pressLater } from "../demo/estimate.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("starts one turn of Exo's from one press, and the open page shows the new estimate", { skip }, async () => {
  const estimate: Estimate = await openEstimate();
  try {
    const { browser, server, as } = estimate.page;
    await browser.evaluate("void (window.sameDocument = true)");
    await estimate.fill("Quantity", "6");
    await estimate.fill("Unit price", "7");
    await estimate.fill("Other note", "not for this button");
    await estimate.press();
    await estimate.ended(2);

    const pressed = estimate.turns().filter((words) => PRESS.test(words));
    const [words = ""] = pressed;
    assert.match(words, new RegExp(`<sender kind="person" person="${as.person}"`));
    assert.deepEqual(JSON.parse(PRESS.exec(words)?.[1] ?? "null"), {
      button: "go", label: "Work it out", action: "work_out", values: { quantity: "6", price: "7" },
    });
    const everything = JSON.stringify(estimate.model.requests);
    assert.ok(!everything.includes("not for this button"), "the third field is not sent");

    await estimate.total("42");
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");

    const saved = Object.fromEntries((await estimate.saved()).map(({ ref, words: kept }) => [ref, kept]));
    assert.deepEqual([saved["quantity"]?.["value"], saved["price"]?.["value"], saved["total"]?.[""]], ["6", "7", "Total: 42"], "as saved");

    await pressLater(estimate, "8", "476"); // 68 at 7 each.
    assert.equal(estimate.turns().length, 99, "the drawing's turn, the press's and the later press's, no other");

    assert.deepEqual(browser.errors, []);
    assert.deepEqual(server.errors, []);
  } finally {
    await estimate.close();
  }
});
