// The Pi Roam a command here brings something into: one that runs on this machine, as its owner, and this command alone.
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { asOwner } from "./as-owner.ts";
import type { Connection } from "./import.ts";
import { alone } from "./lock.ts";

/** By its name or its folder, as `pi-roam` takes them. `data`: its data directory. `end` takes back the sign-in, which was for this run alone. */
export async function runningRoam({ pi, dir }: { readonly pi: string | undefined; readonly dir: string | undefined }): Promise<{ readonly roam: Connection; readonly data: string; readonly end: () => Promise<void> }> {
  const which = pi === undefined ? ["--dir", resolve(dir ?? "")] : ["--pi", pi];
  const program = join(dirname(createRequire(import.meta.url).resolve("@earendil-works/pi-roam/tsconfig.plugin.json")), "..", "dist", "pi-roam.js");
  const piRoam = (command: string) => spawnSync(process.execPath, [program, command, ...which], { encoding: "utf8", timeout: 60_000 });
  // `start` would start one that does not run, and maybe another than was meant.
  const { status, stdout } = piRoam("status");
  if (status !== 0) throw new Error(`no Pi Roam runs there (${which.join(" ")}): start it first`);
  const data = /^ *data directory +(.+)$/m.exec(stdout)?.[1];
  if (data === undefined) throw new Error("pi-roam status names no data directory");
  const lock = alone(data);
  const me = await asOwner(piRoam("start").stdout);
  const end = async () => {
    await me.signOut();
    lock.close();
  };
  try {
    return { roam: await me.client(me.owner), data, end };
  } catch (error) {
    await end();
    throw error;
  }
}
