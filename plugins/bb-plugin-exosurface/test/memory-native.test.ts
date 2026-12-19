// conversation-memory acceptance-native-history, -index-scope, -child-reads-parent, -trunk-shared and -local-reasoning at
// the seam "BB plugin surface turns through Pi to the model request and rendered reply": stock pinned OptChat archives
// while each surface's Pi sends its own native ordered history. The conversations: test/memory-native.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, conversation, CHILD, CONTINUE, EDIT, LONG, PARENT, RECOMMEND } from './memory-native.ts';

const o = await run();
const homeFollow = o.home.requests.slice(o.home.followUp), childFollow = o.child.requests.slice(o.child.followUp);
const ordered = (lines: readonly string[], wanted: readonly string[]) => { const at = wanted.map(w => lines.findIndex(l => l.includes(w))); return at.every(i => i >= 0) && at.every((i, n) => n === 0 || i > (at[n - 1] ?? -1)); };

void test('conversation-memory#acceptance-native-history: the long request and Exo\'s page operations reach the next request intact and in order', () => {
  assert.ok(LONG.length > 6000 && homeFollow.length >= 1);
  for (const r of homeFollow) {
    const lines = conversation(r.messages);
    assert.ok(lines.includes(`user: ${LONG}`), 'the long request, whole');
    assert.ok(ordered(lines, [`user: ${LONG}`, 'update_exosurface: {"baseRevision":0,"snapshot":"- region \\"Garden plan\\"', `user: ${EDIT}`, 'update_exosurface: {"baseRevision":0,"edits"', ...PARENT, RECOMMEND]), 'request, page draw, edit request, page edit, discussion, follow-up');
  }
  assert.ok(o.archived.includes('End of the garden request.'), 'OptChat still archived the exchange');
});

void test('conversation-memory#acceptance-index-scope: no archive view, summary, ledger or other surface transcript is injected', () => {
  for (const r of [...o.home.requests, ...o.child.requests]) {
    const text = JSON.stringify(r.messages);
    for (const injected of ['<chat>', 'ARCHIVE-SUMMARY', 'The view:']) assert.ok(!text.includes(injected), `no ${injected}`);
  }
  for (const r of o.home.requests) for (const c of CHILD) assert.ok(!JSON.stringify(r.messages).includes(c), 'no child transcript on Home');
  for (const r of o.child.requests) for (const p of [LONG, ...PARENT]) assert.ok(!JSON.stringify(r.messages).includes(p.slice(0, 40)), 'no Home transcript on the child');
});

void test('conversation-memory#acceptance-child-reads-parent: the child continues its own plan and constraint, not the parent plan', () => {
  for (const r of childFollow) assert.ok(ordered(conversation(r.messages), [...CHILD, CONTINUE]));
  assert.deepEqual(o.continued.slice(1, 3), CHILD, 'the rendered answer: the child plan and its constraint');
  for (const p of PARENT) assert.ok(!o.continued.includes(p));
});

void test('conversation-memory#acceptance-trunk-shared: the recommendation carries the later correction after the original proposal', () => {
  const [proposal = '', correction = ''] = PARENT;
  assert.ok(ordered(o.recommended, [proposal, correction]), JSON.stringify(o.recommended));
});

void test('conversation-memory#acceptance-local-reasoning: the revised answer has the agreed exception and the rejected alternative with its reason', () => {
  const [, , exception = '', rejected = ''] = PARENT;
  assert.ok(o.recommended.includes(exception) && o.recommended.includes(rejected) && rejected.includes('because'), JSON.stringify(o.recommended));
});
