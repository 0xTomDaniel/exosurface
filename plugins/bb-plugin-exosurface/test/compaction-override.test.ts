// #371, model-routing#acceptance-compact-override at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts). One fixture per process (test/mock-bb.ts): #371's other criteria are in
// test/compaction-unlisted.test.ts and test/compaction-personal.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './compaction-point.ts';

void test('model-routing#acceptance-compact-override: after a restart, a personal point wins over the shipped one', async () => {
  // Personal 200,000 for the stand-in Opus 5.5 (shipped 367,000): 250,000 passes the personal point only.
  const runs = await run({ personal: '[compaction]\n"anthropic/claude-opus-5-5" = 200000\n', usage: { under: 150_000, over: 250_000, after: 2_000 } });
  assert.deepEqual(runs.map(r => [r.surface === 'primary' ? 'primary' : 'new', r.personal]), [['primary', false], ['primary', true], ['new', true]]);
  const [shipped, ...personal] = runs;
  assert.deepEqual(shipped?.compactionsAfter, [0, 0, 0], 'before the restart the shipped point holds: 250,000 does not compact');
  for (const r of personal) {
    assert.deepEqual(r.compactionsAfter, [0, 1, 1], r.surface);
    assert.deepEqual(r.replied, [true, true, true], r.surface);
    assert.ok(r.continued, r.surface + ': the next message follows Pi\'s summary in the same history');
  }
  assert.deepEqual(runs.map(r => r.diagnostic), [undefined, undefined, undefined], 'a model with a point gets no diagnostics line');
});
