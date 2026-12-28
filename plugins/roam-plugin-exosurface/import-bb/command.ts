// Brings the pages of a copy of Exosurface's state folder in BB into a Pi Roam that runs on this machine, as its owner:
//   node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]
// COPY is only read; names-dates.json beside it, if there, has the threads' titles and dates (threads.ts). It starts no Pi Roam and asks
// for the one it is to go into, so that it never lands in another. Stopped, it is run again: what is there already stays as it is.
// --count: brings nothing and asks no Pi Roam; says in numbers and kinds alone, no name and no word, what of each page would come.
// --archived: takes the threads that are archived in BB as well. origins.json, written beside the copy, says what came from where.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { MySignIns, signInOf } from "@earendil-works/pi-roam/v1/sign-in";
import { asOwner } from "./as-owner.ts";
import { pagesIn } from "./copy.ts";
import { counted, importSurfaces } from "./import.ts";
import { originsOf } from "./origins.ts";
import { report } from "./report.ts";
import { threadsBeside } from "./threads.ts";

const USAGE = "usage: node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]";

/**
 * This run alone on the Pi Roam whose data is in `data`, until the process ends: a second one would make surfaces twice. Held by a lock on a
 * file, which the system lets go of however the process ends; by SQLite, as Node has no such lock of its own.
 */
function alone(data: string): DatabaseSync {
  const lock = new DatabaseSync(join(tmpdir(), `exosurface-import-${createHash("sha256").update(data).digest("hex").slice(0, 16)}.lock`));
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
  const lock = alone(/^ *data directory +(.+)$/m.exec(stdout)?.[1] ?? which.join(" "));
  const me = await asOwner(piRoam("start").stdout);
  const roam = await me.client(me.owner);
  try {
    const outcomes = await importSurfaces(roam, found.surfaces);
    const origins = join(dirname(resolve(copy)), "origins.json");
    writeFileSync(`${origins}.part`, originsOf(found, outcomes), { mode: 0o600 });
    renameSync(`${origins}.part`, origins);
    const { lines, allThere } = report(found, outcomes, { say: "names" });
    console.log([...lines, `what came from where: ${origins}`].join("\n"));
    return allThere;
  } finally {
    // Its sign-in was for this run alone.
    const signIn = signInOf(me.token);
    if (signIn !== undefined) await roam.get(MySignIns, {}, context).then((mine) => mine.revoke({ signIn }, context)).catch(() => undefined);
    me.close();
    lock.close();
  }
}

run().then((allThere) => process.exit(allThere ? 0 : 1), (error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
