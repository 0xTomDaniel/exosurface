// page-messages#acceptance-stored-current at the Page store seam (drawPages and readPages): every page message stored for both
// versions of a page Exo drew, then changed, is A2UI 1.0, valid against the published A2UI 1.0 schema (the JSON Schema files
// @a2ui/web_core publishes) and Exo's catalog; a page stored in A2UI v0.9.1 reads as 1.0 and stays exactly as stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { drawPages, readPages } from '../src/pages.ts';
import { surfaceSnapshot } from '../src/snapshot-format.ts';
import { EXO_CATALOG } from '../legacy/surface/src/exo-catalog.ts';
import { checked as isCurrent } from './current-page.ts';
import { admit } from '../legacy/surface/src/page-admission.ts';
import { fixtureCleanup } from './fixture-cleanup.ts';
import { required } from './required.ts';
import { z } from 'zod';
import { PACKING, STORED_PAGES } from './earlier-pages.ts';

const page = '- region "Plan" [ref=plan]:\n  - heading "Next steps" [ref=title] [level=2]\n  - text [ref=body]: Ship it **today**\n  - textbox "Owner" [ref=owner]: Ann\n  - button "Go" [ref=go] [action=start] [sends=owner]';
const stored = (state: string) => z.object({ snapshot: z.object({ messages: z.array(z.unknown()) }) }).parse(JSON.parse(readFileSync(join(state, 'current-pages.json'), 'utf8'))).snapshot.messages;

void test('a page Exo drew, then changed, is stored and read as A2UI 1.0 valid against the published schema and Exo\'s catalog', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-page-messages-'));fixtureCleanup(t, state);
  drawPages(state, { baseRevision: 0, mutationId: 'draw', snapshot: page });
  const first = stored(state);
  drawPages(state, { baseRevision: 1, mutationId: 'change', edits: [{ surface: 'plan', ref: 'body', op: 'replace', lines: '- text [ref=body]: Ship it **tomorrow**' }] });
  const second = stored(state);
  for (const messages of [first, second, readPages(state)?.snapshot.messages ?? []]) {
    assert.equal(messages.length, 3);
    assert.deepEqual(messages.map(m => (m as { version: unknown }).version), ['1.0', '1.0', '1.0']);
    assert.deepEqual(isCurrent(messages), ['ok', 'ok', 'ok']);
  }
  assert.equal((first[0] as { createSurface: { catalogId: string } }).createSurface.catalogId, EXO_CATALOG);
  // What Exo reads back is unchanged by the move: the same heading, words and refs.
  assert.equal(surfaceSnapshot(required(readPages(state), 'the read pages').snapshot, 'plan'), '- region [ref=plan]:\n  - heading "Next steps" [ref=title]\n  - text [ref=body]: Ship it **tomorrow**\n  - textbox "Owner" [ref=owner]: Ann\n  - button "Go" [ref=go] [action=start] [sends=owner]');
});

void test('a current page stored in A2UI v0.9.1 reads as A2UI 1.0 and its file stays as stored', t => {
  const state = mkdtempSync(join(tmpdir(), 'exo-page-messages-'));fixtureCleanup(t, state);
  const v091 = { schema: 'exosurface-pages/0', revision: 1, receipts: [], snapshot: { revision: 1, messages: [
    { version: 'v0.9.1', createSurface: { surfaceId: 'plan', catalogId: EXO_CATALOG } },
    { version: 'v0.9.1', updateComponents: { surfaceId: 'plan', components: [
      { id: 'root', component: 'Column', children: ['title', 'body', 'owner', 'go'] },
      { id: 'title', component: 'Text', text: 'Next steps', variant: 'h2' },
      { id: 'body', component: 'Text', text: 'Ship it **today**' },
      { id: 'owner', component: 'TextField', label: 'Owner', value: { path: '/owner' }, variant: 'shortText' },
      { id: 'go__label', component: 'Text', text: 'Go' },
      { id: 'go', component: 'Button', child: 'go__label', variant: 'default', action: { event: { name: 'start', context: { owner: { path: '/owner' } } } } }] } },
    { version: 'v0.9.1', updateDataModel: { surfaceId: 'plan', path: '/', value: { owner: 'Ann' } } }] } };
  const text = JSON.stringify(v091, null, 2) + '\n';writeFileSync(join(state, 'current-pages.json'), text);
  const read = required(readPages(state), 'the read pages').snapshot.messages;
  assert.deepEqual(isCurrent(read), ['ok', 'ok', 'ok']);
  assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), text);
  assert.equal(surfaceSnapshot(required(readPages(state), 'the read pages').snapshot, 'plan'), '- region [ref=plan]:\n  - heading "Next steps" [ref=title]\n  - text [ref=body]: Ship it **today**\n  - textbox "Owner" [ref=owner]: Ann\n  - button "Go" [ref=go] [action=start] [sends=owner]');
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

// The owner's page store takes the same pre-storage check, in the source and in the relocated owner build (dist copied away
// from every node_modules, as released): a page the snapshot format can write but Exo's catalog refuses (a meter with no
// label) is refused, the stored page file unchanged.
const unlabelled = '- region "Stock" [ref=stock]:\n  - meter "" [ref=left]: 3 tins';
void test('the owner page store refuses a page invalid against the published schema and Exo\'s catalog; the stored file is unchanged', async t => {
  const relocated = mkdtempSync(join(tmpdir(), 'exo-page-messages-dist-'));fixtureCleanup(t, relocated);
  cpSync(join(import.meta.dirname, '../dist'), join(relocated, 'dist'), { recursive: true });writeFileSync(join(relocated, 'package.json'), '{"type":"module"}');
  const built = z.object({ drawPages: z.function() }).parse(await import(pathToFileURL(join(relocated, 'dist/pages.js')).href)) as { drawPages: typeof drawPages };
  for (const draw of [drawPages, built.drawPages]) {
    const state = mkdtempSync(join(tmpdir(), 'exo-page-messages-'));fixtureCleanup(t, state);
    draw(state, { baseRevision: 0, mutationId: 'draw', snapshot: page });
    const before = readFileSync(join(state, 'current-pages.json'), 'utf8');
    assert.throws(() => draw(state, { baseRevision: 1, mutationId: 'bad', snapshot: unlabelled }), /not valid A2UI 1\.0 for Exo's catalog: Metric left\/label must NOT have fewer than 1 characters\. Nothing was changed\./);
    assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), before);
    assert.deepEqual(isCurrent(required(readPages(state), 'the read pages').snapshot.messages), ['ok', 'ok', 'ok']);
  }
});

// page-messages#acceptance-stored-untouched at the same seam: the owner page store's file at each of its four versions, as
// the code before A2UI 1.0 wrote it (test/earlier-pages.ts), opens as A2UI 1.0 with the page as it was at that version, and
// opening it leaves the stored file exactly as stored.
void test('page-messages#acceptance-stored-untouched: every stored v0.9.1 version opens as it was and stays exactly as stored', t => {
  const days = ['', 'Tuesday', 'Wednesday', 'Thursday'];
  for (const { revision, text } of STORED_PAGES) {
    const state = mkdtempSync(join(tmpdir(), 'exo-page-messages-'));fixtureCleanup(t, state);
    writeFileSync(join(state, 'current-pages.json'), text);
    assert.ok(text.includes('"version": "v0.9.1"') && !text.includes('"version": "1.0"'), `version ${String(revision)} is stored in v0.9.1`);
    const read = required(readPages(state), 'the read pages');
    assert.equal(read.revision, revision);
    assert.ok(isCurrent(read.snapshot.messages).every(r => r === 'ok'), JSON.stringify(isCurrent(read.snapshot.messages)));
    assert.match(surfaceSnapshot(read.snapshot, 'trip'), /textbox "Traveller" \[ref=traveller\]: Ada Lovelace/);
    if (revision > 1) assert.match(surfaceSnapshot(read.snapshot, PACKING.surface), new RegExp(`Pack on \\*\\*${days[revision - 1] ?? ''}\\*\\*\\.`));
    assert.equal(readFileSync(join(state, 'current-pages.json'), 'utf8'), text);
  }
});
