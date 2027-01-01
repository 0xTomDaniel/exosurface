// The plugins as they are, but that Exo is offered none of the surface's tools beside its scripts (../direct-tools.ts): for demo/replay, to
// see one scene with them and without. The product has no such switch.
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

const FILE = join("roam-plugin-exosurface", "direct-tools.ts");
const LIST = /(export const DIRECT = )\[[^\]]*\]/;
/** What Pi Roam builds the plugin of: its packages too, linked among themselves from `plugins/` on. */
const TAKEN = ["package.json", "node_modules", "roam-page-code", "roam-plugin-exosurface"];

/** A copy of the plugins at `folder` that is so; `remove` takes it away. */
export async function withoutDirect(folder: string): Promise<{ readonly plugins: string; remove(): Promise<void> }> {
  const plugins = await mkdtemp(join(await realpath(tmpdir()), "exosurface-no-direct-"));
  const remove = () => rm(plugins, { recursive: true, force: true });
  try {
    const filter = (path: string) => !["test", "demo"].includes(basename(path)) || path.includes("node_modules");
    for (const path of TAKEN) await cp(join(folder, path), join(plugins, path), { recursive: true, verbatimSymlinks: true, filter });
    const code = await readFile(join(plugins, FILE), "utf8");
    if (!LIST.test(code)) throw new Error(`${FILE} has no list DIRECT to empty`);
    await writeFile(join(plugins, FILE), code.replace(LIST, "$1[]"));
    return { plugins, remove };
  } catch (error) {
    await remove();
    throw error;
  }
}
