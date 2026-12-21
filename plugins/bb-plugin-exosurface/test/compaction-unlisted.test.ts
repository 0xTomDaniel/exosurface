// #371, model-routing#acceptance-compact-unlisted at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POINT, UNLISTED, piPoint, run } from './compaction-point.ts';

void test('model-routing#acceptance-compact-unlisted: a model with no point is named in the diagnostics and compacts at Pi\'s own point', async () => {
  // Past any shipped point (Opus's 367,000) Exo does nothing; past Pi's own (window less reserve, 983,616) Pi compacts.
  const own = piPoint(UNLISTED);
  const runs = await run({ model: UNLISTED, usage: { under: (POINT ?? 0) + 3_000, over: own + 5_000, after: 2_000 } });
  assert.equal(runs.length, 2, 'the primary surface and a new one');
  for (const r of runs) {
    assert.match(r.diagnostic ?? '', new RegExp(UNLISTED + ' has no compaction point'), r.surface);
    // Pi checks its own point as each run ends; the surface's turn is the reply and its two page corrections, each run
    // reported over the point by the stand-in, so Pi may compact more than once there. Under it: none; after: no more.
    const [under, over, after] = r.compactionsAfter;
    assert.equal(under, 0, r.surface + ': no compaction past the shipped points while under Pi\'s own');
    assert.ok((over ?? 0) >= 1 && after === over, r.surface + ': Pi compacted past its own point, then not again: ' + r.compactionsAfter.join());
    assert.ok(r.continued, r.surface);
  }
});
