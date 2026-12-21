// #371, model-routing#acceptance-compact-override at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts). One fixture per process (test/mock-bb.ts): #371's other criteria are in
// test/compaction-unlisted.test.ts and test/compaction-personal.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAL, personalLines, pointOf, run } from './compaction-point.ts';

void test('model-routing#acceptance-compact-override: after a restart, a personal point wins over the shipped one', async () => {
  // A personal point for the stand-in Opus 5.5 under its shipped one: the second message's usage passes only the personal point.
  const { stand, point } = PERSONAL, shippedPoint = pointOf(stand) ?? 0;
  assert.ok(stand.usage.under < point && point < stand.usage.over && stand.usage.over < shippedPoint, 'usage passes only the personal point');
  const runs = (await run({ stands: [stand], personal: personalLines() }))[0]?.runs ?? [];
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
