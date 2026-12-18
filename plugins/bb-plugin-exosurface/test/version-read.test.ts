// #343 at the snapshot format reader (seam `Snapshot format read and change`): a version's identity (page ref, revision) in,
// that complete committed version as snapshot text out, over the page history replayed from session entries that mix A2UI
// 1.0 and v0.9.1 (test/version-history.ts). A restart is a fresh replay of the entries as stored. Expected texts: the pages as
// drawn, stored and edited, written out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeMessages, readVersion, snapshotToA2ui } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { GARDEN, GARDEN_AFTER_FIRST_EDIT, GARDEN_EDITS, STORED_V091, TRIP, TRIP_AT_3 } from './version-history.ts';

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
