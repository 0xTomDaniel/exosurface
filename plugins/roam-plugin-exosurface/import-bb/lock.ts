// One import at a time into a Pi Roam.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SQLITE_BUSY = 5;

/**
 * This run alone on the Pi Roam whose data is in `data`, until the process ends: a second one would make surfaces twice. Held by a lock on an
 * empty file there, which the system lets go of however the process ends, so the file that stays means nothing; by SQLite, as Node has
 * no such lock of its own. Not in the temporary folder, which on macOS is another one in another login. Pi Roam's backup takes the commits
 * of its own stores and no files of this folder, so it neither carries this one nor minds it.
 */
export function alone(data: string): DatabaseSync {
  try {
    const lock = new DatabaseSync(join(data, "exosurface-import.lock"));
    lock.exec("BEGIN EXCLUSIVE");
    return lock;
  } catch (error) {
    if (error instanceof Error && "errcode" in error && error.errcode === SQLITE_BUSY) throw new Error("another import into this Pi Roam is at work: wait until it has ended", { cause: error });
    throw new Error(`this import cannot make sure that it runs alone, by a file in ${data}: ${error instanceof Error ? error.message : String(error)}`, { cause: error });
  }
}
