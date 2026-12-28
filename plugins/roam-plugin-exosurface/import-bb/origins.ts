// Where each surface came from, for whatever may come later of the same threads. The thread's id is in the surface's own transcript
// too (earlier-chat/), so in the backup of the person's data; the page ids, and what the copy says of itself, are here alone.
import { spawnSync } from "node:child_process";
import own from "../package.json" with { type: "json" };
import { markOf } from "./blocks.ts";
import type { Found } from "./copy.ts";
import type { Outcome } from "./import.ts";

/** The import that ran: the same one over the same copy gives every block the same ref. `commit`: null where the plugin is in no git folder; "-dirty" after one with changes. */
function by(): { readonly version: string; readonly commit: string | null } {
  const { status, stdout } = spawnSync("git", ["describe", "--always", "--dirty", "--abbrev=40", "--exclude=*"], { cwd: import.meta.dirname, encoding: "utf8" });
  return { version: own.version, commit: status === 0 ? stdout.trim() : null };
}

export const originsOf = ({ surfaces }: Pick<Found, "surfaces">, outcomes: readonly Outcome[]): string =>
  `${JSON.stringify({ by: by(), surfaces: surfaces.map(({ from, written: { sessionId, epoch, at }, thread: { created, updated } = {}, pages }, n) => {
    const { [n]: one } = outcomes;
    return {
      surface: n + 1, session: one !== undefined && "session" in one ? one.session : null, thread: from, created, updated, sessionId, epoch, date: at,
      // A mark is a hash of thread and page: every block of the page has it in its ref.
      pages: pages.map((page) => ({ id: page.from.slice(from.length + 1), mark: markOf(page.from) })),
    };
  }) }, null, 1)}\n`;
