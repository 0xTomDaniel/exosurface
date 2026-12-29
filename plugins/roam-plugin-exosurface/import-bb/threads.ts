// What BB knows of its threads and the copy does not hold, by thread id, in a file beside the copy: names-dates.json, else names.json.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { z } from "zod";

export interface Thread {
  /** "" when it has none. */
  readonly title: string;
  /** Times as `Date.toISOString` writes them. */
  readonly created?: string;
  readonly updated?: string;
  readonly archived?: string;
}

/** BB keeps its times in milliseconds. */
const time = z.number().transform((at) => new Date(at).toISOString()).nullish();
const told = z.union([
  z.string().transform((title) => ({ title, createdAt: null, updatedAt: null, archivedAt: null })),
  z.object({ title: z.string().nullish(), createdAt: time, updatedAt: time, archivedAt: time }),
]);

export function threadsBeside(copy: string): ReadonlyMap<string, Thread> {
  const file = ["names-dates.json", "names.json"].map((name) => join(dirname(resolve(copy)), name)).find((one) => existsSync(one));
  if (file === undefined) return new Map();
  try {
    return new Map(Object.entries(z.record(told).parse(JSON.parse(readFileSync(file, "utf8")))).map(([id, { title, createdAt, updatedAt, archivedAt }]) => [id, {
      title: title?.trim() ?? "", ...(createdAt && { created: createdAt }), ...(updatedAt && { updated: updatedAt }), ...(archivedAt && { archived: archivedAt }),
    }]));
  } catch {
    // Not the error itself: it may show some of the file.
    throw new Error(`${file} is not as it should be: by thread id, a title or {title, createdAt, updatedAt, archivedAt}, times in milliseconds`);
  }
}
