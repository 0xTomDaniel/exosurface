// #405, seam `TurnRules (openTurnRules over Pages with an in-memory CommitStore)`: what can be drawn while Exo writes a page
// call, part by part. How it reaches the person's view: test/drawing.test.ts.
// #407, same seam: when Exo's ending goes back. How the Pi hook carries it out: test/closing-remark.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import type { PageCall } from '../legacy/surface/src/exo-pages.ts';
import { openPages, type Change } from '../legacy/surface/src/pages.ts';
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

/** An activity on the page "plum": Exo's kept page calls, and what comes of an ending with these words. */
const activity = () => {
  const pages = openPages(memoryStore()), rules = openTurnRules(pages);
  const keeps = (change: Change) => {
    const decision = pages.propose(change);
    assert.ok(decision.ok, JSON.stringify(decision)); rules.saved(decision.commit);
    assert.equal(pages.state.revision, decision.state.revision);
  };
  const saves = (call: Omit<PageCall, 'source' | 'baseRevision'>) => { keeps({ source: 'agent', baseRevision: pages.state.revision, ...call }); };
  // Only the older page tool can change the stage alone.
  const stages = (focus: string) => { const { revision } = pages.state; keeps({ source: 'agent', delta: { baseRevision: revision, revision: revision + 1, messages: [], layout: { focus } } }); };
  const ends = (words: string) => { const ending = rules.ending(words); return ending.stands ? { stands: true, missed: ending.missed } : ending.because; };
  saves({ snapshot: PLUM }); rules.settled();
  return { rules, saves, stages, ends };
};
const PLUM = '- region "Plum" [ref=plum]:\n  - text [ref=taste]: Ripe', FIG = '- region "Fig" [ref=fig]:\n  - text: Green';
const STANDS = { stands: true, missed: undefined }, MISSED = { stands: true, missed: 2 };

void test('pages-and-activity#acceptance-reply-through-page: words alone go back twice, then stand as a miss of 2; the next activity starts fresh', () => {
  const { rules, ends } = activity();
  assert.deepEqual(rules.ending('Ripe now.'), { stands: false, because: 'words-only', say: 'Your words were not shown: the person sees only the page. Answer through update_exosurface, or end with no words if nothing needs showing.' });
  assert.equal(ends('Still ripe.'), 'words-only');
  assert.deepEqual(ends('Ripe, I said.'), MISSED);
  rules.settled();
  assert.equal(ends('Ripe now.'), 'words-only');
});

void test('pages-and-activity#acceptance-reply-through-page: an ending with no words stands, and a withdrawal or a change of stage alone is no answer on the page', () => {
  const { rules, saves, stages, ends } = activity();
  assert.deepEqual(ends(''), STANDS);
  assert.deepEqual(ends(' \n'), STANDS);
  saves({ snapshot: FIG }); rules.settled();
  stages('plum');
  assert.equal(ends('Look at the plum.'), 'words-only');
  saves({ delete: ['fig'] });
  assert.equal(ends('The fig is gone.'), 'words-only');
  assert.deepEqual(ends('Gone.'), MISSED);
});

void test('pages-and-activity#acceptance-closing-remark: words after a drawn or an edited page go back once, then stand; the next activity starts fresh', () => {
  const { rules, saves, ends } = activity();
  saves({ snapshot: FIG });
  assert.deepEqual(rules.ending('The fig is green.'), { stands: false, because: 'page-changed', say: 'You changed the page and ended with words, which show under the page title as your remark. If the page already says them, end now with no words. Otherwise end with only what the page cannot show.' });
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
  rules.settled();
  saves({ edits: [{ surface: 'plum', ref: 'taste', op: 'replace', lines: '- text: Sweet' }] });
  assert.equal(ends('The plum is sweet.'), 'page-changed');
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
});

void test('pages-and-activity#acceptance-closing-remark: another model run in the same activity does not start it fresh', () => {
  const { rules, saves, ends } = activity();
  assert.equal(ends('Green.'), 'words-only');
  // Sent back, Exo runs again and answers on the page; the page's own send-back is still to come, once.
  rules.drawing(page('a'), '{"baseRevision":1,'); rules.drawn(); saves({ snapshot: FIG });
  assert.equal(ends('The fig is green.'), 'page-changed');
  rules.drawing(page('b'), '{"baseRevision":2,'); rules.drawn(); saves({ delete: ['fig'] });
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
});
