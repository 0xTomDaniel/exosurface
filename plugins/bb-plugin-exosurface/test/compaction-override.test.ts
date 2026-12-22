// #371, model-routing#acceptance-compact-override at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts). One fixture per process (test/mock-bb.ts): #371's other criteria are in
// test/compaction-unlisted.test.ts and test/compaction-personal.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAL, run, type Personal, type SurfaceRun } from './compaction-point.ts';

let observed: Promise<SurfaceRun[]> | undefined;
/** One run for both cases: shipped, then a restart with the vendor's personal point, then one with the model's beside it. */
const once = () => (observed ??= run({ stands: [PERSONAL.stand], personal: [PERSONAL.vendor, PERSONAL.model] }).then(r => r[0]?.runs ?? []));
const compacts = (runs: SurfaceRun[], own: Personal, surfaces: string[]) => {
  const after = runs.filter(r => r.personal === own);
  assert.deepEqual(after.map(r => r.surface === 'primary' ? 'primary' : 'new'), surfaces);
  for (const r of after) {
    assert.deepEqual(r.compactionsAfter, [0, 1, 1], r.surface);
    assert.deepEqual(r.replied, [true, true, true], r.surface);
    assert.ok(r.continued, r.surface + ': the next message follows Pi\'s summary in the same history');
    assert.equal(r.diagnostic, undefined, 'a model with a point gets no diagnostics line');
  }
};

void test('model-routing#acceptance-compact-override: after a restart, a personal vendor point wins over the shipped one', async () => {
  const runs = await once(), shipped = runs.find(r => r.personal === undefined);
  assert.deepEqual(shipped?.compactionsAfter, [0, 0, 0], 'before the restart the shipped point holds: 250,000 does not compact');
  compacts(runs, PERSONAL.vendor, ['primary']);
});

void test('model-routing#acceptance-compact-override: after a restart, a personal model point wins over its vendor\'s, personal and shipped', async () => {
  // 250,000 passes the personal vendor point and does not compact; 300,000 passes the model's, under the shipped one.
  compacts(await once(), PERSONAL.model, ['primary', 'new']);
});
