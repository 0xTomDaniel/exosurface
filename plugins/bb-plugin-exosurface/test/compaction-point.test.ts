// model-routing#acceptance-compact-point at the seam "BB plugin surface turns through Pi compaction with a stand-in model",
// and model-routing#compact-agents for the main runtime: the primary surface and a new bound surface (test/compaction-point.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './compaction-point.ts';

void test('model-routing#acceptance-compact-point: a surface compacts once its usage passes the shipped point, not at the window, and continues', async () => {
  const runs = await run();
  assert.deepEqual(runs.map(r => r.surface).length, 2, 'the primary surface and a new one');
  for (const r of runs) {
    // Under the point: no compaction. Over it (370,000 of a 1,000,000 window): exactly one. Continuing: still one.
    assert.deepEqual(r.compactionsAfter, [0, 1, 1], r.surface);
    assert.deepEqual(r.replied, [true, true, true], r.surface);
    assert.ok(r.continued, r.surface + ': the next message follows Pi\'s summary in the same history');
  }
});
