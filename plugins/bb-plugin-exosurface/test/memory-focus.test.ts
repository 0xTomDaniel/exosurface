// conversation-memory#acceptance-context-focus at the seam "BB plugin follow-up through Pi to the model request": with
// several kept pages and a repeatedly edited page in view, each request of the follow-up carries one automatic page state
// holding the page in view complete and current, and no other page in full; Exo's own page operations stay in the
// conversation as Pi recorded them. The conversation: test/memory-focus.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, automatic, fullPages, pageCalls, CURRENT, EXO_EDITS, KEPT, STAGE, TYPED } from './memory-focus.ts';

void test('conversation-memory#acceptance-context-focus: a follow-up sees one complete current snapshot of the page in view and no other full page', async () => {
  const { requests, followUp } = await run();
  const follow = requests.slice(followUp);
  assert.ok(follow.length >= 1, 'the follow-up reached the model');
  assert.ok(CURRENT.length > 12000, `the page in view runs to ${String(CURRENT.length)} characters`);
  for (const r of follow) {
    const state = automatic(r.messages);
    assert.equal(state.length, 1, 'one automatic page state per request');
    const [only = ''] = state;
    assert.deepEqual(fullPages(only), [STAGE], 'only the page in view in full');
    assert.ok(only.includes(CURRENT), 'the page in view, complete and current');
    for (const earlier of TYPED.slice(0, -1)) assert.ok(!only.includes(`: ${earlier}\n`), `no stale value ${earlier}`);
    for (const k of KEPT) assert.match(only, new RegExp(`^- region "${k.title}" \\[ref=${k.ref}\\] `, 'm'), `${k.title} by name`);
    // Native page operations: every draw and edit Exo made, in the conversation as Pi recorded it.
    const edited = pageCalls(r.messages).map(c => JSON.stringify(c)).filter(c => c.includes('"edits"'));
    assert.deepEqual([...new Set(edited.flatMap(c => EXO_EDITS.filter(e => c.includes(e.line)).map(e => e.line)))], EXO_EDITS.map(e => e.line), 'both of Exo\'s edits to the page in view, in order');
  }
  // Across the whole conversation: never more than one automatic page state, never another page in full.
  for (const r of requests) { const state = automatic(r.messages); assert.ok(state.length <= 1); for (const s of state) assert.equal(fullPages(s).length, 1); }
});
