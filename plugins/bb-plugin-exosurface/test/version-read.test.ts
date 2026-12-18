// #343 at the snapshot format reader (seam `Snapshot format read and change`): a version's identity (page ref, revision) in,
// that complete committed version as snapshot text out, in both page stores: the surface's page history replayed from session
// entries that mix A2UI 1.0 and v0.9.1, and the owner page store's committed revisions (test/version-history.ts). A restart is
// a fresh replay of the entries as stored, and a new process reading the owner store. Expected texts: the pages as drawn,
// stored and edited, written out by hand.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { changeMessages, readVersion, snapshotToA2ui } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { drawPages, pageVersions } from '../src/pages.ts';
import { readVersion as readStored } from '../src/snapshot-format.ts';
import { fixtureCleanup } from './fixture-cleanup.ts';
import { GARDEN, GARDEN_AFTER_FIRST_EDIT, GARDEN_EDITS, OWNER_V091, STORED_V091, TRIP, TRIP_AT_3 } from './version-history.ts';

const tool = (delta: object, cards: object[]) => ({ type: 'message', timestamp: '2026-03-01T09:00:00.000Z', message: { role: 'toolResult', toolName: 'update_exosurface', isError: false, details: { delta, cards } } });
/** Exo's change through update_exosurface, as its result is journaled, appended to the branch. */
const change = (branch: unknown[], args: Parameters<typeof changeMessages>[1], action: 'drew' | 'edited', page: string) => {
  const { current } = replayHistory(branch), revision = current?.revision ?? 0;
  branch.push(tool({ baseRevision: revision, revision: revision + 1, messages: changeMessages(current, args).messages }, [{ surface: page, action }]));
};
const history = () => {
  const branch: unknown[] = [tool({ baseRevision: 0, revision: 1, messages: snapshotToA2ui(TRIP) }, [{ surface: 'trip', action: 'drew' }]), ...structuredClone(STORED_V091)];
  change(branch, { edits: [{ surface: 'trip', ref: 'intro', op: 'replace', lines: '- text [ref=intro]: Four days in **Lisbon** and **Porto**.' }] }, 'edited', 'trip');
  change(branch, { edits: [{ surface: 'trip', ref: 'budget', op: 'remove' }] }, 'edited', 'trip');
  return branch;
};

void test('page-messages#acceptance-read-earlier-version: an earlier version stored in A2UI v0.9.1 reads complete, values intact, none of the later edits', () => {
  const { versions } = replayHistory(history());
  assert.equal(readVersion(versions, 'trip', 3), TRIP_AT_3);
});

void test('page-messages#acceptance-read-edited-version: the version the first edit made reads as the complete page, not the edit', () => {
  const branch: unknown[] = [];
  change(branch, { snapshot: GARDEN }, 'drew', 'garden');
  for (const e of GARDEN_EDITS) change(branch, { edits: [{ surface: e.page, ref: e.ref, op: e.op, lines: e.lines }] }, 'edited', 'garden');
  assert.equal(readVersion(replayHistory(branch).versions, 'garden', 2), GARDEN_AFTER_FIRST_EDIT);
});

void test('page-messages#acceptance-version-identity: a v0.9.1 version read by its identity, edited again, reads the same after a restart', () => {
  const branch = history(), first = readVersion(replayHistory(branch).versions, 'trip', 3);
  change(branch, { edits: [{ surface: 'trip', ref: 'who', op: 'replace', lines: '- textbox "Traveller" [ref=who]: Grace' }] }, 'edited', 'trip');
  // The restart: the session entries as stored on disk, replayed by a fresh reader.
  const restarted = replayHistory(JSON.parse(JSON.stringify(branch)) as unknown[]);
  assert.equal(readVersion(restarted.versions, 'trip', 3), first);
  assert.equal(first, TRIP_AT_3);
});

// The owner page store (src/pages.ts): current pages stored in A2UI v0.9.1 at revision 3, then Exo's edits through drawPages.
const ownerStore = (t: Parameters<typeof fixtureCleanup>[0]) => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  writeFileSync(join(state, 'current-pages.json'), OWNER_V091);
  drawPages(state, { baseRevision: 3, mutationId: 'intro', edits: [{ surface: 'trip', ref: 'intro', op: 'replace', lines: '- text [ref=intro]: Four days in **Lisbon** and **Porto**.' }] });
  drawPages(state, { baseRevision: 4, mutationId: 'budget', edits: [{ surface: 'trip', ref: 'budget', op: 'remove' }] });
  return state;
};
/** The owner store read by a new process, as after a restart: what Exo receives of that version. */
const afterRestart = (state: string, page: string, revision: number) => execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--input-type=module', '-e',
  `const {pageVersions}=await import(${JSON.stringify(new URL('../src/pages.ts', import.meta.url).href)});const {readVersion}=await import(${JSON.stringify(new URL('../src/snapshot-format.ts', import.meta.url).href)});process.stdout.write(readVersion(pageVersions(${JSON.stringify(state)}),${JSON.stringify(page)},${String(revision)}));`], { encoding: 'utf8' });

void test('page-messages#acceptance-read-earlier-version: in the owner page store, an earlier v0.9.1 version reads complete and stays stored as it was, its unrelated page included', t => {
  const state = ownerStore(t);
  assert.equal(readStored(pageVersions(state), 'trip', 3), TRIP_AT_3);
  assert.equal(readStored(pageVersions(state), 'notes', 3), '- region "Notes" [ref=notes]:\n  - text [ref=n]: Pack light.');
  assert.equal(readFileSync(join(state, 'page-versions', '3.json'), 'utf8'), OWNER_V091);
});

void test('page-messages#acceptance-read-edited-version: in the owner page store, the version the first edit made reads as the complete page', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  drawPages(state, { baseRevision: 0, mutationId: 'draw', snapshot: GARDEN });
  GARDEN_EDITS.forEach((e, i) => drawPages(state, { baseRevision: i + 1, mutationId: `edit${String(i)}`, edits: [{ surface: e.page, ref: e.ref, op: e.op, lines: e.lines }] }));
  assert.equal(readStored(pageVersions(state), 'garden', 2), GARDEN_AFTER_FIRST_EDIT);
});

void test('page-messages#acceptance-version-identity: in the owner page store, a v0.9.1 version read by its identity, edited again, reads the same after a restart', t => {
  const state = ownerStore(t), first = readStored(pageVersions(state), 'trip', 3);
  drawPages(state, { baseRevision: 5, mutationId: 'who', edits: [{ surface: 'trip', ref: 'who', op: 'replace', lines: '- textbox "Traveller" [ref=who]: Grace' }] });
  assert.equal(afterRestart(state, 'trip', 3), first);
  assert.equal(first, TRIP_AT_3);
  assert.equal(readFileSync(join(state, 'page-versions', '3.json'), 'utf8'), OWNER_V091);
});
