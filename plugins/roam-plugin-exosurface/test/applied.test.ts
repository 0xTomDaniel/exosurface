// The plugin is applied again, on a server that runs on, while a surface is open and typed in: a real Pi Roam and a real browser.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
void it("a person types while new server code is applied and after it: every letter is saved, and the cursor stays in the line", { skip }, async () => {
  const plugins = await editable();
  try {
    const surface = await openSurface([insert("b1", plain, { "": "pack bags " })], undefined, plugins.folder);
    try {
      const { browser } = surface;
      await surface.putCaret("b1");
      await browser.evaluate("window.sameDocument = true");
      await plugins.edit("server");
      const apply = { isDone: false };
      const applying = surface.page.server.apply(context).then(() => { apply.isDone = true; });
      let typed = "";
      for (let after = 0; after < 30; after += apply.isDone ? 1 : 0) {
        const letter = String.fromCharCode(97 + (typed.length % 26));
        await surface.type(letter);
        typed += letter;
        await new Promise((done) => setTimeout(done, 50));
      }
      await applying;
      await surface.says("b1", `pack bags ${typed}`);
      await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], `pack bags ${typed}`); });
      assert.equal(await surface.caret(), `b1: pack bags ${typed}|`);
      await browser.wait(`document.querySelector(".status") === null`);
      assert.equal(await browser.evaluate("window.sameDocument"), true, "without a reload");
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  } finally {
    await plugins.remove();
  }
});
