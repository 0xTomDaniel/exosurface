// Where each surface came from, for whatever may come later of the same threads. The thread's id is in the surface's own transcript
// too (earlier-chat/), so in the backup of the person's data; the page ids, and what the copy says of itself, are here alone.
// The file is kept for good, so a run adds to it: what it says of a surface or a page known before stays.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { z } from "zod";
import own from "../package.json" with { type: "json" };
import { markOf } from "./blocks.ts";
import type { Found } from "./copy.ts";
import type { Outcome } from "./import.ts";

const Page = z.object({ id: z.string(), mark: z.string(), by: z.string().nullable() });
const Origins = z.object({
  /** The data directory of the Pi Roam they went into. */
  into: z.string(),
  surfaces: z.array(z.object({
    thread: z.string(), session: z.string().transform((id) => id as SessionId).nullable(), created: z.string().optional(), updated: z.string().optional(), sessionId: z.unknown(), epoch: z.unknown(), date: z.string(),
    /** `mark` starts the ref of every block of the page. `by`: the import that brought it; the same one over the same copy gives every block the same ref. */
    pages: z.array(Page),
  })),
});
type Origins = z.output<typeof Origins>;

/** What the file says; undefined without one. */
export function originsIn(file: string): Origins | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return Origins.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    throw new Error(`${file} is not as an import writes it: it is kept for good, so move it elsewhere first`);
  }
}

/** Another Pi's file stays as it was, under a name of its own. */
export function setAside(file: string): void {
  renameSync(file, join(dirname(file), `origins-until-${new Date().toISOString().replaceAll(":", "-")}.json`));
}

/** This import: the plugin's version, and its commit where it is in a git folder, "-dirty" after one with changes. */
function thisImport(): string {
  // Not asked for nothing: on a Mac without Apple's tools `git` opens a window that offers them.
  if (!existsSync(join(import.meta.dirname, "../../../.git"))) return own.version;
  const { status, stdout } = spawnSync("git", ["describe", "--always", "--dirty", "--abbrev=40", "--exclude=*"], { cwd: import.meta.dirname, encoding: "utf8", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } });
  return status === 0 ? `${own.version} ${stdout.trim()}` : own.version;
}

/** The file after this run: its surfaces first, then those that only `known` has. */
export function originsOf(into: string, { surfaces }: Pick<Found, "surfaces">, outcomes: readonly Outcome[], known?: Origins): string {
  const before = new Map(known?.into === into ? known.surfaces.map((one) => [one.thread, one]) : []);
  const by = thisImport();
  const now = surfaces.map(({ from, written: { sessionId, epoch, at }, thread: { created, updated } = {}, pages }, n) => {
    const { [n]: outcome } = outcomes;
    const was = before.get(from);
    before.delete(from);
    const session = outcome?.kind === "there" ? outcome.session : was?.session ?? null;
    const old = was?.session === session ? was.pages : [];
    const its = pages.map((page) => {
      const id = page.from.slice(from.length + 1);
      return old.find((one) => one.id === id) ?? { id, mark: markOf(page.from), by: session === null ? null : by };
    });
    return { thread: from, session, created, updated, sessionId, epoch, date: at, pages: [...its, ...old.filter(({ id }) => !its.some((one) => one.id === id))] };
  });
  return `${JSON.stringify({ into, surfaces: [...now, ...before.values()] }, null, 1)}\n`;
}
