// #343 at the snapshot format reader (seam `Snapshot format read and change`): a version's identity (page ref, revision) in,
// that complete committed version as snapshot text out, in both page stores: the surface's page history replayed from session
// entries that mix A2UI 1.0 and v0.9.1, and the owner page store's committed revisions (test/version-history.ts). A restart is
// a fresh replay of the entries as stored, and a new process reading the owner store. Expected texts: the pages as drawn,
// stored and edited, written out by hand.
import { test } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { changeMessages, readVersion, snapshotToA2ui } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { clearPages, drawPages, pageVersions } from '../src/pages.ts';
import { RESET } from '../legacy/surface/src/workspace.ts';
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

// Director ruling on M9 (#343): one identity rule in both stores, a version per committed change to the page, even one that
// reads the same as the last; other pages keep theirs; an explicit clear wins, before and after a restart and a later draw.
const SAME = { surface: 'trip', ref: 'intro', op: 'replace' as const, lines: '- text [ref=intro]: Three days in **Lisbon**.' };
const TRIP_AT_1 = '- region [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - text [ref=intro]: Three days in **Lisbon**.';
const GARDEN_AT_2 = '- region [ref=garden]:\n  - heading "Garden" [ref=title]\n  - text [ref=step]: Dig the beds.';
const versionsOf = (read: () => string) => { try { return read(); } catch (e) { return e instanceof Error ? e.message : String(e); } };

void test('page-messages#acceptance-version-identity: surface store: an equal-looking committed change is a version, other pages keep theirs, a clear wins after restart and a later draw', () => {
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

void test('page-messages#acceptance-version-identity: owner store: the same rule; an oversized change is refused with state intact; a clear wins after restart and a later draw', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  drawPages(state, { baseRevision: 0, mutationId: 'trip', snapshot: TRIP });
  drawPages(state, { baseRevision: 1, mutationId: 'garden', snapshot: GARDEN });
  drawPages(state, { baseRevision: 2, mutationId: 'same', edits: [SAME] });
  assert.equal(readStored(pageVersions(state), 'trip', 1), TRIP_AT_1);
  assert.equal(readStored(pageVersions(state), 'trip', 3), TRIP_AT_1);
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'trip', 2)), 'No version 2 of page trip; its versions: 1, 3');
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'garden', 3)), 'No version 3 of page garden; its versions: 2');
  assert.equal(readStored(pageVersions(state), 'garden', 2), GARDEN_AT_2);
  // A change past the 1 MiB version limit is refused whole: nothing stored, every version reads as before.
  const files = () => [readFileSync(join(state, 'current-pages.json'), 'utf8'), ...readdirSync(join(state, 'page-versions')).sort().map(n => `${n}:${readFileSync(join(state, 'page-versions', n), 'utf8')}`)];
  const before = files();
  assert.throws(() => drawPages(state, { baseRevision: 3, mutationId: 'huge', snapshot: `- region "Big" [ref=big]:\n  - text [ref=a]: ${'x'.repeat(1100 * 1024)}` }), /exceeds 1MiB; nothing changed/);
  assert.deepEqual(files(), before);
  assert.equal(readStored(pageVersions(state), 'trip', 3), TRIP_AT_1);
  clearPages(state, { baseRevision: 3, mutationId: 'clear' });
  drawPages(state, { baseRevision: 4, mutationId: 'again', snapshot: TRIP });
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'trip', 1)), 'No version 1 of page trip; its versions: 5');
  assert.match(versionsOf(() => afterRestart(state, 'trip', 1)), /No version 1 of page trip; its versions: 5/);
  assert.match(versionsOf(() => afterRestart(state, 'garden', 2)), /No page garden in the page history/);
  assert.equal(afterRestart(state, 'trip', 5), TRIP_AT_1);
  // No pruning: every version before the clear stays stored.
  assert.deepEqual(readdirSync(join(state, 'page-versions')).sort(), ['1.json', '2.json', '3.json', '4.json']);
});

// Review note non-atomic-history-write (#343): a kept version is published whole and durably before anything replaces the
// file it keeps; a kept copy that is cut short or cannot be written refuses the change, so the only stored bytes are never
// lost; one unreadable kept file leaves every other version readable.
const cut = (path: string) => { writeFileSync(path, readFileSync(path, 'utf8').slice(0, 40)); };
void test('page-messages#acceptance-version-identity: owner store: a kept copy cut short refuses the next change, the stored v0.9.1 bytes stay', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  writeFileSync(join(state, 'current-pages.json'), OWNER_V091);
  mkdirSync(join(state, 'page-versions'), { recursive: true });
  writeFileSync(join(state, 'page-versions', '3.json'), OWNER_V091.slice(0, 40));
  assert.throws(() => drawPages(state, { baseRevision: 3, mutationId: 'intro', edits: [SAME] }), /Kept page version 3 cannot be read; nothing changed/);
  assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), OWNER_V091);
});

void test('page-messages#acceptance-version-identity: owner store: a version that cannot be kept durably refuses the change, the stored v0.9.1 bytes stay', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  writeFileSync(join(state, 'current-pages.json'), OWNER_V091);
  // A file where the page-versions folder goes: no copy can be made there, whoever runs the test.
  writeFileSync(join(state, 'page-versions'), '');
  assert.throws(() => drawPages(state, { baseRevision: 3, mutationId: 'intro', edits: [SAME] }), /Page version 3 could not be kept; nothing changed/);
  assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), OWNER_V091);
  rmSync(join(state, 'page-versions'));
  drawPages(state, { baseRevision: 3, mutationId: 'intro', edits: [SAME] });
  assert.equal(readFileSync(join(state, 'page-versions', '3.json'), 'utf8'), OWNER_V091);
  assert.deepEqual(readdirSync(join(state, 'page-versions')), ['3.json'], 'no partial or temporary file left');
});

void test('page-messages#acceptance-version-identity: owner store: one unreadable kept version leaves every other version readable', t => {
  const state = ownerStore(t);
  cut(join(state, 'page-versions', '4.json'));
  assert.equal(readStored(pageVersions(state), 'trip', 3), TRIP_AT_3);
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'trip', 4)), 'Page history revision 4 cannot be read (page-versions/4.json); nothing of it is shown');
  drawPages(state, { baseRevision: 5, mutationId: 'who', edits: [{ surface: 'trip', ref: 'who', op: 'replace', lines: '- textbox "Traveller" [ref=who]: Grace' }] });
  assert.equal(afterRestart(state, 'trip', 3), TRIP_AT_3);
  assert.equal(readFileSync(join(state, 'page-versions', '3.json'), 'utf8'), OWNER_V091);
});

// Review note (#343): the clear wins even when its own kept revision cannot be read; versions after it still read.
void test('page-messages#acceptance-version-identity: owner store: a clear whose kept revision cannot be read still hides every version before it, also after a restart', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  drawPages(state, { baseRevision: 0, mutationId: 'trip', snapshot: TRIP });
  drawPages(state, { baseRevision: 1, mutationId: 'garden', snapshot: GARDEN });
  clearPages(state, { baseRevision: 2, mutationId: 'clear' });
  drawPages(state, { baseRevision: 3, mutationId: 'again', snapshot: TRIP });
  drawPages(state, { baseRevision: 4, mutationId: 'same', edits: [SAME] });
  cut(join(state, 'page-versions', '3.json'));
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'garden', 2)), 'No page garden in the page history');
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'trip', 1)), 'No version 1 of page trip; its versions: 4, 5');
  assert.match(versionsOf(() => afterRestart(state, 'garden', 2)), /No page garden in the page history/);
  assert.match(versionsOf(() => afterRestart(state, 'trip', 1)), /No version 1 of page trip; its versions: 4, 5/);
  assert.equal(readStored(pageVersions(state), 'trip', 4), TRIP_AT_1);
  assert.equal(afterRestart(state, 'trip', 5), TRIP_AT_1);
});

// Director ruling (#343): the clear cutoff is a precondition, not recovery. With the current record of the clear gone and the
// clear's kept revision cut, every version at or before it is refused (fail closed); later versions still read.
void test('page-messages#acceptance-version-identity: owner store: with the clear record missing and the kept clear unreadable, reads before it are refused, also after a restart', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-version-read-')); fixtureCleanup(t, state);
  drawPages(state, { baseRevision: 0, mutationId: 'trip', snapshot: TRIP });
  drawPages(state, { baseRevision: 1, mutationId: 'garden', snapshot: GARDEN });
  clearPages(state, { baseRevision: 2, mutationId: 'clear' });
  drawPages(state, { baseRevision: 3, mutationId: 'again', snapshot: TRIP });
  drawPages(state, { baseRevision: 4, mutationId: 'same', edits: [SAME] });
  const current = join(state, 'current-pages.json'), { clearedAt, ...rest } = JSON.parse(readFileSync(current, 'utf8')) as { clearedAt: number };
  assert.equal(clearedAt, 3);
  writeFileSync(current, JSON.stringify(rest, null, 2) + '\n');
  cut(join(state, 'page-versions', '3.json'));
  const refused = (r: number) => `Page history revision ${String(r)} is at or before a clear whose record is missing or cannot be read; nothing of it is shown`;
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'trip', 1)), refused(1));
  assert.equal(versionsOf(() => readStored(pageVersions(state), 'garden', 2)), refused(2));
  assert.match(versionsOf(() => afterRestart(state, 'trip', 1)), new RegExp(refused(1)));
  assert.equal(readStored(pageVersions(state), 'trip', 4), TRIP_AT_1);
  assert.equal(afterRestart(state, 'trip', 5), TRIP_AT_1);
});
