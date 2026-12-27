// The plugin applied again with other code, for the tests: a copy of plugins/ whose files can be changed.
import assert from "node:assert/strict";
import { appendFile, cp, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PLUGIN_FOLDER } from "../demo/plugin-folder.ts";

/** `edit` changes what the server runs, or what the page draws: an Apply leaves alone what is the same after the build, as with a comment or what nobody uses. */
export async function editable() {
  const root = await mkdtemp(join(await realpath(tmpdir()), "exosurface-applied-"));
  const folder = join(root, "plugins");
  await mkdir(folder);
  for (const part of ["package.json", "node_modules", "roam-page-code", "roam-plugin-exosurface"]) await cp(join(PLUGIN_FOLDER, part), join(folder, part), { recursive: true, verbatimSymlinks: true });
  await symlink(fileURLToPath(new URL("../../../tools", import.meta.url)), join(root, "tools"));
  return {
    folder,
    edit: async (what: "server" | "page") => {
      if (what === "server") {
        await appendFile(join(folder, "roam-plugin-exosurface/server.ts"), "\nexport const again = 1;\n");
        return;
      }
      const view = join(folder, "roam-plugin-exosurface/surface-view.tsx"), code = await readFile(view, "utf8");
      const drawn = '<div className="exo-editor">';
      assert.ok(code.includes(drawn));
      await writeFile(view, code.replace(drawn, '<div className="exo-editor applied">'));
    },
    remove: () => rm(root, { recursive: true, force: true }),
  };
}
