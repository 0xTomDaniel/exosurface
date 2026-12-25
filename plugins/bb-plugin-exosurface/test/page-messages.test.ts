// page-messages#acceptance-stored-current at the Page admission seam (admit): every page message stored for both versions of a
// page Exo drew, then changed, is A2UI 1.0, valid against the published A2UI 1.0 schema (the JSON Schema files @a2ui/web_core
// publishes) and Exo's catalog. page-messages#acceptance-stored-untouched at the snapshot format reader (readVersion): a
// version stored in A2UI v0.9.1 reads as 1.0 and stays exactly as stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeMessages, readVersion, surfaceSnapshot } from '../legacy/surface/src/snapshot-format.ts';
import { replayHistory } from '../legacy/surface/src/canvas-history.ts';
import { EXO_CATALOG } from '../legacy/surface/src/exo-catalog.ts';
import { checked as isCurrent } from './current-page.ts';
import { admit } from '../legacy/surface/src/page-admission.ts';
import { JOURNAL, VERSIONS } from './earlier-pages.ts';

const page = '- region "Plan" [ref=plan]:\n  - heading "Next steps" [ref=title] [level=2]\n  - text [ref=body]: Ship it **today**\n  - textbox "Owner" [ref=owner]: Ann\n  - button "Go" [ref=go] [action=start] [sends=owner]';

void test('page-messages#acceptance-stored-current: a page Exo drew, then changed, is stored as A2UI 1.0 valid against the published schema and Exo\'s catalog at both versions', () => {
  const drew = admit(null, { baseRevision: 0, revision: 1, messages: changeMessages(null, { snapshot: page }).messages });
  const changed = admit(drew.next, { baseRevision: 1, revision: 2, messages: changeMessages(drew.next, { edits: [{ surface: 'plan', ref: 'body', op: 'replace', lines: '- text [ref=body]: Ship it **tomorrow**' }] }).messages });
  // The change as journaled, and the page it makes, at each version.
  for (const { delta, next } of [drew, changed]) {
    assert.ok(delta.messages.length > 0);
    assert.equal(next.messages.length, 3);
    for (const messages of [delta.messages, next.messages]) assert.deepEqual(isCurrent(messages), messages.map(() => 'ok'));
    assert.deepEqual(next.messages.map(m => m.version), ['1.0', '1.0', '1.0']);
  }
  assert.equal(drew.next.messages[0]?.createSurface?.catalogId, EXO_CATALOG);
  assert.equal(surfaceSnapshot(changed.next, 'plan'), '- region [ref=plan]:\n  - heading "Next steps" [ref=title]\n  - text [ref=body]: Ship it **tomorrow**\n  - textbox "Owner" [ref=owner]: Ann\n  - button "Go" [ref=go] [action=start] [sends=owner]');
});

// The same criterion at the Page admission seam: every shipping write (the update tools, observer commits, the owner's edits,
// presses and bring-backs) stores only what admit returns, so a change invalid against the published schema or Exo's catalog
// is refused whole before anything is stored, and a change written the v0.9.1 way is stored as A2UI 1.0.
const surfaceChange = (messages: unknown[]) => ({ baseRevision: 0, revision: 1, messages });
const exo = (components: unknown[]) => [
  { version: '1.0', createSurface: { surfaceId: 'plan', catalogId: EXO_CATALOG } },
  { version: '1.0', updateComponents: { surfaceId: 'plan', components: [{ id: 'root', component: 'Column', children: ['m'] }, ...components] } },
  { version: '1.0', updateDataModel: { surfaceId: 'plan', path: '/', value: {} } }];

void test('a change invalid against the published A2UI 1.0 schema or Exo\'s catalog is refused before it is stored; nothing changes', () => {
  const before = admit(null, surfaceChange(exo([{ id: 'm', component: 'Metric', label: 'Left', value: '3 tins' }]))).next, kept = structuredClone(before);
  const change = (components: unknown[]) => ({ baseRevision: 1, revision: 2, messages: exo(components).slice(1) });
  for (const bad of [
    [{ id: 'm', component: 'Metric', value: '3 tins' }],             // Exo's catalog: a meter needs its label
    [{ id: 'm', component: 'Metric', label: '', value: '3 tins' }],  // nor an empty one, which the snapshot format can write
    [{ id: 'm', component: 'Text', text: 'Hi', variant: 'loud' }],  // the published basic catalog: no such Text variant
    [{ id: 'm', component: 'Text', text: 'Hi', colour: 'red' }],     // no property the schema does not name
  ]) assert.throws(() => admit(before, change(bad)), /not valid A2UI 1\.0 for Exo's catalog: .+\. Nothing was changed\./, JSON.stringify(bad));
  assert.deepEqual(before, kept);
});

void test('a change written the v0.9.1 way is admitted and stored as A2UI 1.0', () => {
  const { delta, next } = admit(null, surfaceChange([
    { version: 'v0.9.1', createSurface: { surfaceId: 'plan', catalogId: EXO_CATALOG } },
    { version: 'v0.9.1', updateComponents: { surfaceId: 'plan', components: [{ id: 'root', component: 'Column', children: ['t'] }, { id: 't', component: 'Text', text: 'Plan', variant: 'h2' }] } },
    { version: 'v0.9.1', updateDataModel: { surfaceId: 'plan', path: '/', value: {} } }]));
  assert.deepEqual(isCurrent(delta.messages), ['ok', 'ok', 'ok']);
  assert.deepEqual(isCurrent(next.messages), ['ok', 'ok', 'ok']);
  assert.deepEqual(delta.messages[1], { version: '1.0', updateComponents: { surfaceId: 'plan', components: [{ id: 'root', component: 'Column', children: ['t'] }, { id: 't', component: 'Text', text: '## Plan' }] } });
});

// The surface's journal as the code before A2UI 1.0 wrote it (test/earlier-pages.ts): each of its five stored versions opens
// as A2UI 1.0 with the page as it was at that version, and opening them leaves every journal line exactly as stored.
void test('page-messages#acceptance-stored-untouched: every stored v0.9.1 version opens as it was and stays exactly as stored', () => {
  const lines = JOURNAL.trim().split('\n'), entries = lines.map(l => JSON.parse(l) as unknown);
  assert.ok(JOURNAL.includes('"version":"v0.9.1"') && !JOURNAL.includes('"version":"1.0"'), 'every version is stored in v0.9.1');
  const { versions } = replayHistory(entries);
  assert.deepEqual(versions.map(v => [v.surface, v.revision]), VERSIONS.map(v => [v.surface, v.revision]));
  for (const { surface, revision, page: asStored } of VERSIONS) assert.equal(readVersion(versions, surface, revision), asStored);
  for (const v of versions) assert.deepEqual(isCurrent(v.messages), v.messages.map(() => 'ok'), `${v.surface} ${String(v.revision)}`);
  assert.deepEqual(entries.map(e => JSON.stringify(e)), lines);
});
