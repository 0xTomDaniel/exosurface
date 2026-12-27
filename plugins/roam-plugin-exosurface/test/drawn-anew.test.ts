// New page code is applied while a surface is open: Pi Roam takes the page down and draws the new one. A real Pi Roam and a real browser.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { openSurface } from "../demo/surface-page.ts";
import { editable } from "./applied-again.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";

void it("a person who types while the page is drawn anew types on in their line, and one who was in no line is put in none", { skip }, async () => {
  const plugins = await editable();
  try {
    const surface = await openSurface([insert("b1", plain, { "": "pack bags, then go" }), insert("b2", plain, { "": "leave" })], undefined, plugins.folder);
    try {
      const { browser } = surface;
      // In the middle of the line: a cursor at the end could be there by chance.
      await surface.putCaret("b1", 9);
      const bob = await surface.another("Bob");
      await bob.putCaret("b2");
      await bob.browser.evaluate("document.activeElement.blur()");
      await plugins.edit("page");
      const apply = { isDone: false };
      const applying = surface.page.server.apply(context).then(() => { apply.isDone = true; });
      let typed = "";
      for (let after = 0; after < 15; after += apply.isDone ? 1 : 0) {
        const letter = String.fromCharCode(97 + (typed.length % 26));
        await surface.type(letter);
        typed += letter;
        await new Promise((done) => setTimeout(done, 50));
      }
      await applying;
      await browser.wait(`document.querySelector(".exo-editor.applied")`);
      await surface.type(" END");
      await browser.wait(`document.querySelector('.b[data-id="b1"] .txt').textContent.endsWith(" END, then go")`);
      const [line] = await surface.lines();
      const words = line?.words ?? "";
      await surface.saved((blocks) => { assert.equal(blocks.get("b1")?.words[""], words); });
      // Only what was pressed while there was no line is gone, in one place.
      const kept = words.slice("pack bags".length, -" END, then go".length);
      let same = 0;
      while (same < kept.length && kept[same] === typed[same]) same++;
      assert.ok(typed.endsWith(kept.slice(same)), words);
      console.log(`letters typed: ${String(typed.length)}, pressed while the page was away: ${String(typed.length - kept.length)}`);
      assert.ok(typed.length - kept.length <= 5, words);
      await bob.browser.wait(`document.querySelector('.exo-editor.applied .b[data-id="b2"] .txt')?.contentEditable === "plaintext-only"`);
      assert.equal(await bob.browser.evaluate(`document.activeElement.closest(".b") === null`), true);
      assert.deepEqual(surface.errors(), []);
    } finally {
      await surface.close();
    }
  } finally {
    await plugins.remove();
  }
});
