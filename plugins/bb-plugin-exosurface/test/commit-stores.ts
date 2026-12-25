// The commit store for tests at Pages (#388): in memory.
import type { Commit, CommitStore } from '../legacy/surface/src/pages.ts';

/** Commits kept in memory. As any store that can be written by others, it refuses one not made from its latest revision. */
export function memoryStore(held: readonly Commit[] = []): CommitStore {
  const commits = [...held];
  const latest = () => { const last = commits.at(-1); return last === undefined ? 0 : 'snapshot' in last ? last.snapshot.revision : last.delta.revision; };
  return {
    read: () => [...commits],
    append(commit) {
      if (commit.baseRevision !== latest()) return { ok: false, reason: `stale_revision ${String(latest())}` };
      commits.push(commit); return { ok: true };
    },
  };
}
