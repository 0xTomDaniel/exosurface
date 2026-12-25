// #405, seam `TurnRules (openTurnRules over Pages with an in-memory CommitStore)`: what can be drawn while Exo writes a page
// call, part by part. How it reaches the person's view: test/drawing.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { openPages } from '../legacy/surface/src/pages.ts';
import { openTurnRules, type Drawing } from '../legacy/surface/src/turn-rules.ts';
import { memoryStore } from './commit-stores.ts';

const CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
/** Rules over pages at revision 1: Exo has drawn "plum". */
const opened = () => {
  const pages = openPages(memoryStore()), plum = pages.propose({ source: 'agent', baseRevision: 0, snapshot: '- region "Plum" [ref=plum]:\n  - text: Ripe' });
  assert.ok(plum.ok); pages.recorded(plum.commit);
  return openTurnRules(pages);
};
const page = (id: string) => ({ id, tool: 'update_exosurface' }), older = (id: string) => ({ id, tool: 'apply_workspace' });
/** The texts a drawing shows, null for none. */
const texts = (drawing: Drawing | null) => drawing ? pageMessages.parse(drawing.messages).flatMap(m => m.updateComponents?.components ?? []).flatMap(c => c.text ?? []) : null;
const pageMessages = z.array(z.looseObject({ updateComponents: z.looseObject({ components: z.array(z.looseObject({ text: z.string().optional() })) }).optional() }));
const FIRST = '{"baseRevision":1,"snapshot":"- region \\"Trip\\" [ref=trip]:\\n  - text: Pack\\n';

void test('rule: drawing while Exo writes: complete lines only, each once, as page messages from the revision Exo writes from', () => {
  const rules = opened();
  assert.equal(rules.drawing(page('a'), '{"baseRevision":1,"snapshot":"- region \\"Tr'), null);
  assert.equal(rules.drawing(page('a'), 'ip\\" [ref=trip]:\\'), null);
  assert.equal(rules.drawing(page('a'), 'n  - text [ref=one]: Pack\\n  - te')?.baseRevision, 1);
  assert.equal(rules.drawing(page('a'), 'xt [ref=two]: Le'), null);
  assert.deepEqual(rules.drawing(page('a'), 'ave"'), { baseRevision: 1, messages: [
    { version: '1.0', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
    { version: '1.0', updateComponents: { surfaceId: 'trip', components: [{ id: 'root', component: 'Column', children: ['trip__title', 'one', 'two'] }, { id: 'trip__title', component: 'Text', text: '## Trip' }, { id: 'one', component: 'Text', text: 'Pack' }, { id: 'two', component: 'Text', text: 'Leave' }] } },
    { version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/', value: {} } }] });
  assert.equal(rules.drawing(page('a'), '}'), null);
});

void test('rule: drawing while Exo writes: the older page tool by complete message and component, no other tool', () => {
  const rules = opened(), create = `{"version":"1.0","createSurface":{"surfaceId":"trip","catalogId":"${CATALOG}"}}`;
  assert.equal(rules.drawing(older('a'), `{"baseRevision":1,"messages":[${create}`), null);
  assert.equal(rules.drawing(older('a'), ',')?.messages.length, 1);
  assert.deepEqual(texts(rules.drawing(older('a'), '{"version":"1.0","updateComponents":{"surfaceId":"trip","components":[{"id":"root","component":"Column","children":["one"]},{"id":"one","component":"Text","text":"Pack"},{"id":"tw')), ['Pack']);
  assert.equal(rules.drawing({ id: 'b', tool: 'read_exosurface' }, FIRST), null);
});

void test('rule: drawing while Exo writes: nothing for a call made from an old revision', () => {
  const rules = opened();
  assert.equal(rules.drawing(page('a'), FIRST.replace('1', '0')), null);
  assert.equal(rules.drawing(page('a'), '  - text: Leave\\n"}'), null);
});

void test('rule: drawing while Exo writes: a part that does not check out draws nothing, so the last drawing stays, until the call checks out again', () => {
  const rules = opened();
  assert.deepEqual(texts(rules.drawing(page('a'), FIRST)), ['## Trip', 'Pack']);
  assert.equal(rules.drawing(page('a'), '  - table \\"Costs\\":\\n'), null);
  assert.deepEqual(texts(rules.drawing(page('a'), '    - row [header]: Item | Cost\\n    - row: Boat | 40\\n  - text: Leave\\n')), ['## Trip', 'Pack', 'Leave']);
  assert.equal(rules.drawing(page('a'), '  - gizmo: x\\n'), null);
  assert.equal(rules.drawing(page('a'), '  - text: After\\n"}'), null);
});

void test('rule: drawing while Exo writes: at most four calls are read until drawn(), which forgets them all', () => {
  const rules = opened();
  for (const id of ['a', 'b', 'c', 'd']) assert.ok(rules.drawing(page(id), FIRST), id);
  assert.equal(rules.drawing(page('e'), FIRST), null);
  assert.deepEqual(texts(rules.drawing(page('d'), '  - text: Leave\\n')), ['## Trip', 'Pack', 'Leave']);
  rules.drawn();
  assert.equal(rules.drawing(page('d'), '  - text: Later\\n'), null);
  assert.deepEqual(texts(rules.drawing(page('e'), FIRST)), ['## Trip', 'Pack']);
});
