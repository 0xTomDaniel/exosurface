// A person's own work on the open surface, beside Exo's: roam-page-turns#acceptance-edit-alone, a quantity changed and left;
// #acceptance-work-alongside, a note typed while Exo's breakdown arrives above it. Read from the page in a browser, the
// session's transcript and the requests the scripted model received.
import assert from "node:assert/strict";
import { it } from "node:test";
import { PRESS, receipts } from "../demo/estimate.ts";
import { BREAKDOWN, NOTE, openTogether } from "../demo/together.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("keeps a quantity that was changed and left, and nothing of it is a message or a turn", { skip }, async () => {
  const { page, key, caretIn, brokenDown } = await openTogether();
  try {
    const said = await page.byPerson();
    await page.fill("Quantity", "6");
    await key("Tab", 9);
    assert.equal(await caretIn("Quantity"), false, "the field is left");
    await page.savedAs({ quantity: "6" });
    // Whatever leaving the field sent is with the server: the browser takes what still waits with it.
    await receipts(page);
    await page.leave();
    await page.comeBack();
    assert.equal(await page.field("Quantity"), "6");
    assert.equal(await page.byPerson(), said, "no message of the person's more");
    // Acts reach Exo in order: once a later press is answered, whatever leaving the field asked for is a turn before it.
    await page.press();
    await brokenDown();
    const [, press = "", ...more] = page.turns();
    assert.ok(PRESS.test(press) && more.length === 0, "the drawing's turn and the press's, no other");
    assert.deepEqual([page.page.browser.errors, page.page.server.errors], [[], []]);
  } finally {
    await page.close();
  }
});

void it("roam-page-turns#acceptance-return-together: keeps a note whole, and the caret in it, while Exo's breakdown arrives above it on the open page", { skip }, async () => {
  const { page, key, type, caretIn, brokenDown } = await openTogether();
  try {
    const { browser, server } = page.page;
    await browser.evaluate("void (window.sameDocument = true)");
    const answer = page.model.hold();
    await page.press();
    await page.received(2);
    await page.fill(NOTE, "at the back door");
    await key("Home", 36);
    await type("Leave ");
    answer();
    await type("the box ");
    const lines = await brokenDown();
    assert.ok(await caretIn(NOTE), "the caret is still in the note");
    // Typed where the caret is: one that jumped would put it elsewhere.
    await type("safely ");
    const note = "Leave the box safely at the back door";
    assert.equal(await page.field(NOTE), note);
    await page.savedAs({ note });
    assert.deepEqual(lines.filter((line) => BREAKDOWN.includes(line)), BREAKDOWN, "the breakdown once, in its order");
    assert.ok(lines.indexOf("Delivery: 12") < lines.indexOf(NOTE), lines.join(" | "));
    assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");
    await page.ended(2);
    await page.rested();
    assert.equal(page.turns().length, 2, "the drawing and the press: the note asked for nothing");
    assert.deepEqual([browser.errors, server.errors], [[], []]);
  } finally {
    await page.close();
  }
});
