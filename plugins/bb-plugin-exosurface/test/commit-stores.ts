// Commit stores for tests at Pages (#388): the in-memory one, and session entries read back as a restart reads them.
import { openPages, type Commit, type CommitStore } from '../legacy/surface/src/pages.ts';
import { sessionCommits } from '../legacy/surface/src/session-commits.ts';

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
/** The pages and their versions as a restart reads them from the session entries. */
export function replayHistory(branch: readonly unknown[]) {
  const { snapshot, versions } = openPages(sessionCommits({ appendEntry() { throw new Error('a replay writes nothing'); } }, () => branch)).state;
  return { current: snapshot, versions };
}
