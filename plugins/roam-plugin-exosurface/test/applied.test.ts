// The plugin is applied again, on a server that runs on, while a surface is open and typed in: a real Pi Roam and a real browser.
import assert from "node:assert/strict";
import { appendFile, cp, mkdir, mkdtemp, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";
import { openSurface } from "../demo/surface-page.ts";
import { insert, plain } from "./every-kind.ts";

const skip = process.env["CHROMIUM_BIN"] ? false : "no headless Chromium here (CHROMIUM_BIN)";
/** A copy of plugins/ whose files can be edited. */
async function editable() {
  const root = await mkdtemp(join(await realpath(tmpdir()), "exosurface-applied-"));
  const folder = join(root, "plugins");
  await mkdir(folder);
  for (const part of ["package.json", "node_modules", "roam-page-code", "roam-plugin-exosurface"]) await cp(join(PLUGIN_FOLDER, part), join(folder, part), { recursive: true, verbatimSymlinks: true });
  await symlink(fileURLToPath(new URL("../../../tools", import.meta.url)), join(root, "tools"));
  return {
    folder,
    /** Changes what the server runs: an Apply leaves alone what is the same after the build, as with a comment. */
    edit: () => appendFile(join(folder, "roam-plugin-exosurface/server.ts"), "\nexport const again = 1;\n"),
    remove: () => rm(root, { recursive: true, force: true }),
  };
}

void it("a person types while new server code is applied and after it: every letter is saved, and the cursor stays in the line", { skip }, async () => {
  const plugins = await editable();
  try {
    const surface = await openSurface([insert("b1", plain, { "": "pack bags " })], undefined, plugins.folder);
    try {
      const { browser } = surface;
      await surface.putCaret("b1");
      await browser.evaluate("window.sameDocument = true");
      await plugins.edit();
      let applied = false;
      const applying = surface.page.server.apply(context).then(() => { applied = true; });
      let typed = "";
      for (let after = 0; after < 30; after += applied ? 1 : 0) {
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
