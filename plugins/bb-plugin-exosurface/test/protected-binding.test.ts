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
import { BOUND_V091, LABELS_V091, LOSSY_TABS, NOTE_EDIT, PARAGRAPH_EDIT, REFUSED, UNREADABLE_V091, boundRead, labelsRead, unreadableRead } from './protected-binding.ts';

const surface = (messages: readonly object[] = BOUND_V091) => validateSnapshot({ revision: 1, messages: structuredClone(messages) });
type Surface = ReturnType<typeof surface>;
/** The person types into the Traveller input, as the surface journals a canvas edit. */
const typed = (s: Surface, value: string, page = 'trip') => applyDelta(s, { baseRevision: s.revision, revision: s.revision + 1, messages: [{ version: '1.0', updateDataModel: { surfaceId: page, path: '/who', value } }] });
/** Exo's change committed as the next revision. */
const changed = (s: Surface, args: Parameters<typeof changeMessages>[1]) => applyDelta(s, { baseRevision: s.revision, revision: s.revision + 1, messages: changeMessages(s, args).messages });
const NOTE = '\n  - text [ref=note]: Bring passports.';

void test('page-messages#acceptance-read-only: Exo reads each title, text or label, the input it follows and its read-only limit; unrelated edits and write-back as read keep it live; an unreadable part reads incomplete', () => {
  const s = surface();
  assert.equal(surfaceSnapshot(s, 'trip'), boundRead('Ada', 'Three days in Lisbon.'));
  const edited = applyDelta(s, { baseRevision: 1, revision: 2, messages: changeMessages(s, { edits: [PARAGRAPH_EDIT] }).messages });
  assert.equal(surfaceSnapshot(edited, 'trip'), boundRead('Ada', 'Four days in Lisbon.'));
  assert.equal(surfaceSnapshot(typed(edited, 'Grace'), 'trip'), boundRead('Grace', 'Four days in Lisbon.'));
  // Every other value that determines a label or text (a paragraph, a checkbox, an option, a button), through an unrelated
  // edit and through the page written back exactly as read.
  const card = surface(LABELS_V091);
  assert.equal(surfaceSnapshot(card, 'card'), labelsRead('Ada'));
  const noted = changed(card, { edits: [NOTE_EDIT] });
  assert.equal(surfaceSnapshot(typed(noted, 'Grace', 'card'), 'card'), labelsRead('Grace', NOTE));
  assert.equal(surfaceSnapshot(typed(changed(card, { snapshot: labelsRead('Ada') }), 'Grace', 'card'), 'card'), labelsRead('Grace'));
  // A value the format cannot show reads as incomplete, naming the part, and is kept through an unrelated edit.
  const odd = surface(UNREADABLE_V091);
  assert.equal(surfaceSnapshot(odd, 'odd'), unreadableRead('Plain.'));
  assert.equal(surfaceSnapshot(changed(odd, { edits: [{ surface: 'odd', ref: 'u', op: 'replace', lines: '- text [ref=u]: Changed.' }] }), 'odd'), unreadableRead('Changed.'));
});

void test('page-messages#acceptance-loss-refused: a rewrite replacing a followed title, text or label by its value, or losing an unreadable part, is refused naming block and relationship; the page stays', () => {
  const s = surface(), before = JSON.stringify(s);
  assert.throws(() => changeMessages(s, { edits: [LOSSY_TABS] }), REFUSED);
  assert.throws(() => changeMessages(s, { snapshot: boundRead('Ada', 'Three days in Lisbon.').replace(' [follows=who] [readonly]', '') }), REFUSED);
  assert.equal(JSON.stringify(s), before);
  const card = surface(LABELS_V091), was = JSON.stringify(card);
  assert.throws(() => changeMessages(card, { edits: [{ surface: 'card', ref: 'greet', op: 'replace', lines: '- text [ref=greet]: Ada' }] }), /Page card: text "Ada" \(block greet\) has text that follows input who, a read-only relationship Exo cannot write\. This change would replace it with its current value, so nothing was changed\./);
  assert.throws(() => changeMessages(card, { edits: [{ surface: 'card', ref: 'ok', op: 'replace', lines: '- checkbox "Ada" [ref=ok]' }] }), /Page card: checkbox "Ada" \(block ok\) has a label that follows input who, a read-only relationship/);
  assert.throws(() => changeMessages(card, { snapshot: labelsRead('Ada').replace('[value=me] [follows=who] [readonly]', '[value=me]') }), /Page card: option "Ada" \(option 1 of block pick\) has a label that follows input who, a read-only relationship/);
  assert.throws(() => changeMessages(card, { snapshot: labelsRead('Ada').replace('[primary] [follows=who] [readonly]', '[primary]') }), /Page card: button "Ada" \(block go\) has a label that follows input who, a read-only relationship/);
  assert.equal(JSON.stringify(card), was);
  const odd = surface(UNREADABLE_V091);
  assert.throws(() => changeMessages(odd, { snapshot: unreadableRead('Plain.') }), /Page odd: block t has text the snapshot format cannot show \(\{"path":"\/a","note":1\}\), which Exo can read but not write\. This change would lose it, so nothing was changed\./);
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
