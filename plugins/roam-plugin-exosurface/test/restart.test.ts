// Pi Roam restarts under an open surface, in a real browser: what was typed meanwhile is saved.
import assert from "node:assert/strict";
import { it } from "node:test";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("what a person types while Pi Roam is away is saved once it is back, without a reload", { skip }, async () => {
  const surface = await openSurface([insert("b1", plain, { "": "pack bags" })]);
  try {
    await surface.putCaret("b1");
    await surface.typeEach(" now");
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], "pack bags now"); });
    await surface.browser.evaluate("window.sameDocument = true");
    await surface.restarted(async () => {
      await surface.typeEach(" and");
      await surface.says("b1", "pack bags now and");
    });
    await surface.typeEach(" go");
    await surface.says("b1", "pack bags now and go");
    await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], "pack bags now and go"); });
    await surface.browser.wait(`document.querySelector(".status") === null`);
    assert.equal(await surface.browser.evaluate("window.sameDocument"), true);
  } finally {
    await surface.close();
  }
});
