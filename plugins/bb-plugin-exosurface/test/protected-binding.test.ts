// #346 at the snapshot format reader and change (seam `Snapshot format read and change`), in both page stores: the surface's
// pages (legacy/surface/src/snapshot-format.ts, admitted by validateSnapshot/applyDelta) and the owner page store (src/pages.ts,
// whose current pages are stored in A2UI v0.9.1). Fixture and expected texts: test/protected-binding.ts, written by hand.
import { test } from 'node:test';
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { changeMessages, surfaceSnapshot } from '../legacy/surface/src/snapshot-format.ts';
import { applyDelta, validateSnapshot } from '../legacy/surface/src/workspace.ts';
import { drawPages, editPages, readPages } from '../src/pages.ts';
import { surfaceSnapshot as readStored } from '../src/snapshot-format.ts';
import { fixtureCleanup } from './fixture-cleanup.ts';
import { BOUND_V091, LOSSY_TABS, PARAGRAPH_EDIT, REFUSED, boundRead } from './protected-binding.ts';

const surface = () => validateSnapshot({ revision: 1, messages: structuredClone(BOUND_V091) });
/** The person types into the Traveller input, as the surface journals a canvas edit. */
const typed = (s: ReturnType<typeof surface>, value: string) => applyDelta(s, { baseRevision: s.revision, revision: s.revision + 1, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/who', value } }] });

void test('page-messages#acceptance-read-only: Exo reads the title, the input it follows and its read-only limit; after a paragraph edit, the input still changes the title', () => {
  const s = surface();
  assert.equal(surfaceSnapshot(s, 'trip'), boundRead('Ada', 'Three days in Lisbon.'));
  const edited = applyDelta(s, { baseRevision: 1, revision: 2, messages: changeMessages(s, { edits: [PARAGRAPH_EDIT] }).messages });
  assert.equal(surfaceSnapshot(edited, 'trip'), boundRead('Ada', 'Four days in Lisbon.'));
  assert.equal(surfaceSnapshot(typed(edited, 'Grace'), 'trip'), boundRead('Grace', 'Four days in Lisbon.'));
});

void test('page-messages#acceptance-loss-refused: a rewrite replacing the followed title by its value is refused, naming block and relationship; the page stays', () => {
  const s = surface(), before = JSON.stringify(s);
  assert.throws(() => changeMessages(s, { edits: [LOSSY_TABS] }), REFUSED);
  assert.throws(() => changeMessages(s, { snapshot: boundRead('Ada', 'Three days in Lisbon.').replace(' [follows=who] [readonly]', '') }), REFUSED);
  assert.equal(JSON.stringify(s), before);
});

const ownerStore = (t: Parameters<typeof fixtureCleanup>[0]) => {
  const state = mkdtempSync(join(tmpdir(), 'exo-protected-binding-')); fixtureCleanup(t, state);
  writeFileSync(join(state, 'current-pages.json'), JSON.stringify({ schema: 'exosurface-pages/0', revision: 1, receipts: [], snapshot: { revision: 1, messages: BOUND_V091 } }, null, 2) + '\n');
  return state;
};
const ownerRead = (state: string) => readStored(readPages(state)?.snapshot ?? { revision: 0, messages: [] }, 'trip');

void test('page-messages#acceptance-read-only: in the owner page store, Exo reads the followed title read-only; after a paragraph edit, the input still changes it', t => {
  const state = ownerStore(t);
  assert.equal(ownerRead(state), boundRead('Ada', 'Three days in Lisbon.'));
  drawPages(state, { baseRevision: 1, mutationId: 'intro', edits: [PARAGRAPH_EDIT] });
  assert.equal(ownerRead(state), boundRead('Ada', 'Four days in Lisbon.'));
  editPages(state, { baseRevision: 2, mutationId: 'typed', surfaceId: 'trip', ref: 'who', value: 'Grace' });
  assert.equal(ownerRead(state), boundRead('Grace', 'Four days in Lisbon.'));
});

void test('page-messages#acceptance-loss-refused: in the owner page store, the lossy rewrite is refused naming block and relationship; page and version unchanged', t => {
  const state = ownerStore(t), before = readFileSync(join(state, 'current-pages.json'), 'utf8');
  assert.throws(() => drawPages(state, { baseRevision: 1, mutationId: 'lossy', edits: [LOSSY_TABS] }), REFUSED);
  assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), before);
  assert.equal(readPages(state)?.revision, 1);
  assert.deepEqual(readdirSync(state).filter(f => f !== 'current-pages.json'), []);
});
