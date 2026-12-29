// Brings the pages of a copy of Exosurface's state folder in BB into a Pi Roam that runs on this machine, as its owner:
//   node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]
// The page code is to be built first: node ../roam-page-code/build.ts (just setup-dependencies alone does not do it).
// COPY is only read; names-dates.json beside it, if there, has the threads' titles and dates (threads.ts). It starts no Pi Roam and asks
// for the one it is to go into, so that it never lands in another. Stopped, it is run again: what is there already stays as it is.
// --count: brings nothing and asks no Pi Roam; says in numbers and kinds alone, no name and no word, what of each page would come.
// --archived: takes the threads that are archived in BB as well. origins.json, written beside the copy, says what came from where.
import { renameSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pagesIn } from "./copy.ts";
import { counted, importSurfaces, whoseHome } from "./import.ts";
import { originsIn, originsOf, setAside } from "./origins.ts";
import { report } from "./report.ts";
import { runningRoam } from "./running.ts";
import { threadsBeside } from "./threads.ts";

const USAGE = "usage: node import-bb/command.ts COPY --pi NAME | --dir FOLDER | --count [--archived]";

async function run(): Promise<boolean> {
  const { positionals: [copy, ...more], values: { pi, dir, count = false, archived = false } } = parseArgs({ allowPositionals: true, options: { pi: { type: "string" }, dir: { type: "string" }, count: { type: "boolean" }, archived: { type: "boolean" } } });
  if (copy === undefined || more.length > 0 || [pi !== undefined, dir !== undefined, count].filter(Boolean).length !== 1) throw new Error(USAGE);
  const found = pagesIn(copy, threadsBeside(copy), { archived });
  if (count) {
    const { lines, allThere } = report(found, counted(found.surfaces), { say: "numbers" });
    console.log(lines.join("\n"));
    return allThere;
  }
  const { roam, data, end } = await runningRoam({ pi, dir });
  try {
    const { name, others } = await whoseHome(roam);
    console.log(`BB's Home goes into the Home of ${name === "" ? "this Pi's owner" : name}${others === 0 ? "" : `; ${String(others)} more in this Pi have an Exo of their own`}`);
    const origins = join(dirname(resolve(copy)), "origins.json");
    // Read first: one that cannot be read is not written over.
    const known = originsIn(origins);
    const outcomes = await importSurfaces(roam, found.surfaces, new Map(known?.into === data ? known.surfaces.flatMap(({ thread, session }) => (session === null ? [] : [[thread, session]])) : []));
    if (known !== undefined && known.into !== data) setAside(origins);
    writeFileSync(`${origins}.part`, originsOf(data, found, outcomes, known), { mode: 0o600 });
    renameSync(`${origins}.part`, origins);
    const { lines, allThere } = report(found, outcomes, { say: "names" });
    console.log([...lines, `what came from where: ${origins}`].join("\n"));
    return allThere;
  } finally {
    await end();
  }
}

run().then((allThere) => process.exit(allThere ? 0 : 1), (error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
