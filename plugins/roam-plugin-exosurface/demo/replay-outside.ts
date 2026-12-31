// What stands outside the surface in demo/replay: the made-up plugin outside-world/ with one case's files and refusals, and what was called there.
import { existsSync, readFileSync } from "node:fs";
import { cp, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod/v4";
import type { World } from "./outside-world/world.ts";

const Called = z.object({ tool: z.enum(["read", "write", "send"]), asked: z.record(z.string(), z.string()), by: z.enum(["exo", "helper"]), refused: z.string().nullable() });
/** One call to the outside: with what, by whom, and what it was refused with. */
export type Called = Readonly<z.infer<typeof Called>>;

/** `outside-world/` as a plugin folder of its own, as Pi Roam loads none that is in another's; it writes each call to `log`. */
export async function outsidePlugin(world: World, log: string) {
  const folder = await mkdtemp(join(tmpdir(), "exosurface-outside-"));
  const plugin = join(folder, "outside-world");
  await cp(join(import.meta.dirname, "outside-world"), plugin, { recursive: true });
  await writeFile(join(plugin, "world.ts"), `export const WORLD = ${JSON.stringify(world)};\nexport const LOG = ${JSON.stringify(log)};\n`);
  await writeFile(join(plugin, "plugin.json"), JSON.stringify({ name: "made-up.outside", version: "1.0.0", title: "Outside", description: "Shared files and messages.", icon: "globe" }));
  await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "outside-world", type: "module", private: true }));
  await symlink(join(import.meta.dirname, "..", "node_modules"), join(plugin, "node_modules"));
  return {
    plugin,
    calls: (): readonly Called[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((line) => line !== "").map((line) => Called.parse(JSON.parse(line))) : []),
    remove: () => rm(folder, { recursive: true, force: true }),
  };
}
