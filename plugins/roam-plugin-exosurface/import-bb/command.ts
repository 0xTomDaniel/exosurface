// Brings the pages of a copy of Exosurface's state folder in BB into a Pi Roam that runs on this machine, as its owner:
//   node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]
// COPY is only read; names-dates.json beside it, if there, has the threads' titles and dates (threads.ts). It starts no Pi Roam and asks
// for the one it is to go into, so that it never lands in another. Stopped, it is run again: what is there already stays as it is.
// --count: brings nothing and asks no Pi Roam; says in numbers and kinds alone, no name and no word, what of each page would come.
// --archived: takes the threads that are archived in BB as well. origins.json, written beside the copy, says what came from where.
import { spawnSync } from "node:child_process";
import { renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { asOwner } from "./as-owner.ts";
import { pagesIn } from "./copy.ts";
import { counted, importSurfaces, whoseHome } from "./import.ts";
import { originsIn, originsOf } from "./origins.ts";
import { report } from "./report.ts";
import { threadsBeside } from "./threads.ts";

const USAGE = "usage: node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]";

/**
 * This run alone on the Pi Roam whose data is in `data`, until the process ends: a second one would make surfaces twice. Held by a lock on an
 * empty file there, which the system lets go of however the process ends, so the file that stays means nothing; by SQLite, as Node has
 * no such lock of its own. Not in the temporary folder, which on macOS is another one in another login.
 */
function alone(data: string): DatabaseSync {
  const lock = new DatabaseSync(join(data, "exosurface-import.lock"));
  try {
    lock.exec("BEGIN EXCLUSIVE");
  } catch {
    throw new Error("another import into this Pi Roam is at work: wait until it has ended");
  }
  return lock;
}

async function run(): Promise<boolean> {
  const { positionals: [copy, ...more], values: { pi, dir, count = false, archived = false } } = parseArgs({ allowPositionals: true, options: { pi: { type: "string" }, dir: { type: "string" }, count: { type: "boolean" }, archived: { type: "boolean" } } });
  if (copy === undefined || more.length > 0 || [pi !== undefined, dir !== undefined, count].filter(Boolean).length !== 1) throw new Error(USAGE);
  const which = pi === undefined ? ["--dir", resolve(dir ?? "")] : ["--pi", pi];
  const program = join(dirname(createRequire(import.meta.url).resolve("@earendil-works/pi-roam/tsconfig.plugin.json")), "..", "dist", "pi-roam.js");
  const piRoam = (command: string) => spawnSync(process.execPath, [program, command, ...which], { encoding: "utf8", timeout: 60_000 });

  const found = pagesIn(copy, threadsBeside(copy), { archived });
  if (count) {
    const { lines, allThere } = report(found, counted(found.surfaces), { say: "numbers" });
    console.log(lines.join("\n"));
    return allThere;
  }
  // `start` would start one that does not run, and maybe another than was meant.
  const { status, stdout } = piRoam("status");
  if (status !== 0) throw new Error(`no Pi Roam runs there (${which.join(" ")}): start it first`);
  const data = /^ *data directory +(.+)$/m.exec(stdout)?.[1];
  if (data === undefined) throw new Error("pi-roam status names no data directory");
  const lock = alone(data);
  const me = await asOwner(piRoam("start").stdout);
  try {
    const roam = await me.client(me.owner);
    const { name, others } = await whoseHome(roam);
    console.log(`BB's Home goes into the Home of ${name === "" ? "this Pi's owner" : name}${others === 0 ? "" : `; ${String(others)} more in this Pi have an Exo of their own`}`);
    const origins = join(dirname(resolve(copy)), "origins.json");
    // Read first: one that cannot be read is not written over.
    const known = originsIn(origins);
    const outcomes = await importSurfaces(roam, found.surfaces);
    // Another Pi's stays as it was, under a name of its own.
    if (known !== undefined && known.into !== data) renameSync(origins, join(dirname(origins), `origins-until-${new Date().toISOString().replaceAll(":", "-")}.json`));
    writeFileSync(`${origins}.part`, originsOf(data, found, outcomes, known), { mode: 0o600 });
    renameSync(`${origins}.part`, origins);
    const { lines, allThere } = report(found, outcomes, { say: "names" });
    console.log([...lines, `what came from where: ${origins}`].join("\n"));
    return allThere;
  } finally {
    // Its sign-in was for this run alone.
    await me.signOut();
    lock.close();
  }
}

run().then((allThere) => process.exit(allThere ? 0 : 1), (error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
