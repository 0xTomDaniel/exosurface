// Our entry in the Pi's own `pi.json`, which locks the switch that keeps Homes. Pi Roam never writes this file; we add one
// entry, in one step, and leave alone a file that is broken, closed to us or another user's.
import { randomUUID } from "node:crypto";
import { constants, linkSync, readFileSync, renameSync } from "node:fs";
import { access, lstat, open, readFile, realpath, rm, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { NotKept } from "./contract.ts";
import { withEntry } from "./entry.ts";

/** How long ago a file that is there must have last changed before we write it: an editor may be saving it. */
const STILL_MS = 600;

/** `there`: nothing was to do. `why` says more for the log. */
export type Outcome = { readonly kind: "there" | "written" | "changing" } | { readonly kind: "not"; readonly problem: NotKept; readonly why: string };

/** Puts our entry into the `pi.json` at `path`, unless it is there. */
export async function putEntry(path: string, signal: AbortSignal | undefined): Promise<Outcome> {
  try {
    const before = await bytesOf(path);
    const text = before?.toString("utf8") ?? "";
    const after = withEntry(text);
    // Bytes that are no UTF-8 would not come back as they were.
    const whole = before === undefined || Buffer.from(text).equals(before);
    if (after === undefined || !whole) return { kind: "not", problem: "broken", why: "it is no pi.json as it is" };
    if (after === text) return { kind: "there" };
    return await replaced(path, before, after, signal);
  } catch (error) {
    if (signal?.aborted === true) throw error;
    return { kind: "not", problem: isClosed(error) ? "readOnly" : "failed", why: String(error) };
  }
}

/** Puts `after` in the place of `before`, whole or not at all, and not once `signal` has ended; undefined: there was no file. */
export async function replaced(path: string, before: Buffer | undefined, after: string, signal: AbortSignal | undefined): Promise<Outcome> {
  // Behind a link the file it leads to is replaced, and the link stays.
  const target = before === undefined ? path : await realpath(path);
  const own = before === undefined ? undefined : await stat(target);
  if (own !== undefined) {
    if (own.uid !== process.getuid?.()) return { kind: "not", problem: "notOurs", why: `it belongs to user ${String(own.uid)}` };
    await access(target, constants.W_OK);
    const still = Date.now() - own.mtimeMs;
    if (still < STILL_MS) await sleep(Math.min(STILL_MS, STILL_MS - still), undefined, signal === undefined ? {} : { signal });
  }
  const written = join(dirname(target), `.${basename(target)}.${randomUUID()}`);
  try {
    const file = await open(written, "wx", 0o600);
    try {
      if (own !== undefined) {
        if ((await file.stat()).gid !== own.gid) await file.chown(own.uid, own.gid);
        await file.chmod(own.mode & 0o7777);
      }
      await file.writeFile(after);
      await file.sync();
    } finally {
      await file.close();
    }
    // Never while the server stops: Pi Roam still reads the file then, gives it to a store that has ended, and nobody catches that error.
    signal?.throwIfAborted();
    // Looked at once more and replaced with nothing between, so that a save of the owner's meanwhile is not written over.
    if (before === undefined) linkSync(written, target); // refused when a file came
    else if (!readFileSync(path).equals(before)) return { kind: "changing" };
    else renameSync(written, target);
    return { kind: "written" };
  } catch (error) {
    if (isCode(error, "EEXIST")) return { kind: "changing" };
    throw error;
  } finally {
    await rm(written, { force: true });
  }
}

/** The file's bytes; undefined when there is none. A link that leads nowhere is an error, not an absent file. */
export async function bytesOf(path: string): Promise<Buffer | undefined> {
  try {
    await lstat(path);
  } catch (error) {
    if (isCode(error, "ENOENT")) return undefined;
    throw error;
  }
  return readFile(path);
}

/** Whether a file could not be written because this user may not. */
export const isClosed = (error: unknown) => isCode(error, "EACCES", "EPERM", "EROFS");
const isCode = (error: unknown, ...codes: readonly string[]) => error instanceof Error && "code" in error && codes.includes(String(error.code));
