// #343 at the snapshot format reader (seams `Snapshot format read and change`, `Page admission`): a version's identity (page ref, revision) in,
// that complete committed version as snapshot text out, from the surface's page history replayed from session entries that
// mix A2UI 1.0 and v0.9.1 (test/version-history.ts). A restart is a fresh replay of the entries as stored. Expected texts:
// the pages as drawn, stored and edited, written out by hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { changeMessages, readVersion, snapshotToA2ui } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { admit } from '../legacy/surface/src/page-admission.ts';
import { RESET } from '../legacy/surface/src/workspace.ts';
import { GARDEN, GARDEN_AFTER_FIRST_EDIT, GARDEN_EDITS, STORED_V091, TRIP, TRIP_AT_3 } from './version-history.ts';

const tool = (delta: object, cards: object[]) => ({ type: 'message', timestamp: '2026-03-01T09:00:00.000Z', message: { role: 'toolResult', toolName: 'update_exosurface', isError: false, details: { delta, cards } } });
/** Exo's change through update_exosurface, admitted, as its result is journaled, appended to the branch. */
const change = (branch: unknown[], args: Parameters<typeof changeMessages>[1], action: 'drew' | 'edited', page: string) => {
  const { current } = replayHistory(branch), revision = current?.revision ?? 0;
  branch.push(tool(admit(current, { baseRevision: revision, revision: revision + 1, messages: changeMessages(current, args).messages }).delta, [{ surface: page, action }]));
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

// Director ruling on M9 (#343): a version per committed change to the page, even one that
// reads the same as the last; other pages keep theirs; an explicit clear wins, before and after a restart and a later draw.
const SAME = { surface: 'trip', ref: 'intro', op: 'replace' as const, lines: '- text [ref=intro]: Three days in **Lisbon**.' };
const TRIP_AT_1 = '- region [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - text [ref=intro]: Three days in **Lisbon**.';
const GARDEN_AT_2 = '- region [ref=garden]:\n  - heading "Garden" [ref=title]\n  - text [ref=step]: Dig the beds.';
const versionsOf = (read: () => string) => { try { return read(); } catch (e) { return e instanceof Error ? e.message : String(e); } };

void test('page-messages#acceptance-version-identity: an equal-looking committed change is a version, other pages keep theirs, a clear wins after restart and a later draw', () => {
  const branch: unknown[] = [];
  change(branch, { snapshot: TRIP }, 'drew', 'trip');
  change(branch, { snapshot: GARDEN }, 'drew', 'garden');
  change(branch, { edits: [SAME] }, 'edited', 'trip');
  const { versions } = replayHistory(branch);
  assert.equal(readVersion(versions, 'trip', 1), TRIP_AT_1);
  assert.equal(readVersion(versions, 'trip', 3), TRIP_AT_1);
  assert.equal(versionsOf(() => readVersion(versions, 'trip', 2)), 'No version 2 of page trip; its versions: 1, 3');
  assert.equal(versionsOf(() => readVersion(versions, 'garden', 3)), 'No version 3 of page garden; its versions: 2');
  assert.equal(readVersion(versions, 'garden', 2), GARDEN_AT_2);
  // The explicit clear (the pages extension's workspace-clear entry), then Exo draws trip again; read after a restart.
  branch.push({ type: 'custom', customType: RESET, data: { workspace: { revision: 4, messages: [] } } });
  change(branch, { snapshot: TRIP }, 'drew', 'trip');
  const restarted = replayHistory(JSON.parse(JSON.stringify(branch)) as unknown[]).versions;
  assert.equal(versionsOf(() => readVersion(restarted, 'trip', 1)), 'No version 1 of page trip; its versions: 5');
  assert.equal(versionsOf(() => readVersion(restarted, 'garden', 2)), 'No page garden on the surface or in its history');
  assert.equal(readVersion(restarted, 'trip', 5), TRIP_AT_1);
});

// M11: the surface holds 40 KB. A drawing over it, and an edit that grows a page over it, are each refused whole.
void test('page-messages#acceptance-version-identity: a change the size limits cannot hold is refused whole; pages and history stay, also after a restart', () => {
  const branch: unknown[] = [], line = (ref: string) => `- text [ref=${ref}]: ${'x'.repeat(8000)}`, lines = (refs: string[]) => refs.map(r => `  ${line(r)}`).join('\n');
  change(branch, { snapshot: TRIP }, 'drew', 'trip');
  change(branch, { snapshot: `- region "Log" [ref=log]:\n${lines(['a', 'b', 'c', 'd'])}` }, 'drew', 'log');
  const stored = JSON.stringify(branch), before = replayHistory(branch);
  assert.throws(() => { change(branch, { snapshot: `- region "Big" [ref=big]:\n${lines(['a', 'b', 'c', 'd', 'e', 'f'])}` }, 'drew', 'big'); }, /exceeds/);
  assert.throws(() => { change(branch, { edits: [{ surface: 'log', ref: 'd', op: 'insertAfter', lines: `${line('e')}\n${line('f')}` }] }, 'edited', 'log'); }, /exceeds/);
  assert.equal(JSON.stringify(branch), stored);
  const restarted = replayHistory(z.array(z.unknown()).parse(JSON.parse(stored)));
  assert.deepEqual(restarted, before);
  assert.equal(restarted.current?.revision, 2);
  assert.equal(readVersion(restarted.versions, 'trip', 1), TRIP_AT_1);
  assert.equal(readVersion(restarted.versions, 'log', 2), `- region "Log" [ref=log]:\n${lines(['a', 'b', 'c', 'd'])}`);
  assert.equal(versionsOf(() => readVersion(restarted.versions, 'big', 3)), 'No page big on the surface or in its history');
  // The surface still takes the next change at the same revision.
  change(branch, { edits: [SAME] }, 'edited', 'trip');
  assert.equal(readVersion(replayHistory(branch).versions, 'trip', 3), TRIP_AT_1);
});
