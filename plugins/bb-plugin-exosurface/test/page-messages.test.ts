// page-messages#acceptance-stored-current at the Page store seam (drawPages and readPages): every page message stored for both
// versions of a page Exo drew, then changed, is A2UI 1.0, valid against the published A2UI 1.0 schema (the JSON Schema files
// @a2ui/web_core publishes) and Exo's catalog; a page stored in A2UI v0.9.1 reads as 1.0 and stays exactly as stored.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { drawPages, readPages } from '../src/pages.ts';
import { surfaceSnapshot } from '../src/snapshot-format.ts';
import { EXO_CATALOG } from '../legacy/surface/src/exo-catalog.ts';
import { checked as isCurrent } from './current-page.ts';
import { fixtureCleanup } from './fixture-cleanup.ts';
import { required } from './required.ts';
import { z } from 'zod';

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
