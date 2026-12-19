// conversation-memory acceptance-native-history, -index-scope, -trunk-shared and -local-reasoning at the seam "BB plugin
// surface turns through Pi to the model request and rendered reply": stock pinned OptChat archives while each surface's
// Pi sends its own native ordered history. The conversations: test/memory-native.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, turns, CHILD, EDIT, LONG, PARENT, RECOMMEND } from './memory-native.ts';

const o = await run();
const homeFollow = o.home.requests.slice(o.home.followUp);
const [proposal = '', correction = '', exception = '', rejected = ''] = PARENT;

void test('conversation-memory#acceptance-native-history: the long request and Exo\'s page operations reach the next request intact and in order', () => {
  assert.ok(LONG.length > 6000 && homeFollow.length >= 1);
  for (const r of homeFollow) {
    const seen = turns(r.messages);
    const said = (text: string) => seen.findIndex(t => t.kind === 'user' && t.text === text);
    const calls = seen.flatMap((t, at) => t.kind === 'call' && t.name === 'update_exosurface' ? [{ at, arguments: t.arguments }] : []);
    // The page-only answer to the long request: the garden page drawn whole, with both its lines.
    const draw = calls.find(c => typeof c.arguments['snapshot'] === 'string' && c.arguments['snapshot'].startsWith('- region "Garden plan" [ref=garden_plan]:'));
    assert.ok(draw, 'the garden page draw');
    assert.equal(draw.arguments['snapshot'], '- region "Garden plan" [ref=garden_plan]:\n  - heading "Garden plan" [level=1] [ref=title]\n  - text [ref=line0]: Beds: compost first\n  - text [ref=line1]: Path: gravel');
    // The edit that added the shed to that page.
    const edit = calls.find(c => Array.isArray(c.arguments['edits']));
    assert.ok(edit, 'the shed edit');
    assert.deepEqual(edit.arguments['edits'], [{ page: 'garden_plan', ref: 'garden_plan', op: 'insertInto', lines: '- text: Shed: north corner' }]);
    // In turn order: the long request whole, its draw, the edit request, the edit, the discussion, the follow-up.
    const order = [said(LONG), draw.at, said(EDIT), edit.at, ...PARENT.map(said), said(RECOMMEND)];
    assert.ok(order.every(i => i >= 0), JSON.stringify(order));
    assert.deepEqual([...order].sort((a, b) => a - b), order, 'in turn order');
  }
  assert.ok(o.archived.includes('End of the garden request.'), 'OptChat still archived the exchange');
});

void test('conversation-memory#acceptance-index-scope: no archive view, summary, ledger or other surface transcript is injected', () => {
  for (const r of [...o.home.requests, ...o.child.requests]) {
    const text = JSON.stringify(r.messages);
    for (const injected of ['<chat>', 'ARCHIVE-SUMMARY', 'The view:']) assert.ok(!text.includes(injected), `no ${injected}`);
  }
  for (const r of o.home.requests) for (const c of CHILD) assert.ok(!JSON.stringify(r.messages).includes(c), 'no second surface transcript on Home');
  for (const r of o.child.requests) for (const p of [LONG, ...PARENT]) assert.ok(!JSON.stringify(r.messages).includes(p.slice(0, 40)), 'no Home transcript on the second surface');
});

// The scripted model decides by rule from what its request carried (test/mock-bb.ts "decide"): the expected page is
// worked by hand from the conversation, so a correction or exception missing from the request, or ordered before the
// proposal it supersedes, renders a different page.
void test('conversation-memory#acceptance-trunk-shared: the recommendation decides on the later correction, the proposal superseded', () => {
  assert.ok(o.recommended.includes(`decision: ${correction}`), JSON.stringify(o.recommended));
  assert.ok(o.recommended.includes(`superseded: ${proposal}`), JSON.stringify(o.recommended));
  assert.ok(!o.recommended.includes(`decision: ${proposal}`));
});

void test('conversation-memory#acceptance-local-reasoning: the revised answer applies the agreed exception and keeps the rejected alternative with its reason', () => {
  assert.deepEqual(o.recommended, ['# Recommendation', `superseded: ${proposal}`, `decision: ${correction}`, `exception applied: ${exception}`, `still rejected: ${rejected}`]);
  assert.ok(rejected.includes('because the old roots block the dig'));
});
