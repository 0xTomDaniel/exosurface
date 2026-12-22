// #371, model-routing#acceptance-compact-unlisted at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UNLISTED, run } from './compaction-point.ts';

void test('model-routing#acceptance-compact-unlisted: a model whose vendor ships no point is named in the diagnostics and compacts at Pi\'s own point', async () => {
  // Past every shipped point Exo does nothing for this model; past Pi's own (window less its reserve) Pi compacts.
  const runs = (await run({ stands: [UNLISTED] }))[0]?.runs ?? [];
  assert.equal(runs.length, 2, 'the primary surface and a new one');
  for (const r of runs) {
    assert.match(r.diagnostic ?? '', new RegExp(UNLISTED.key.slice(UNLISTED.key.indexOf('/') + 1) + ' has no compaction point'), r.surface);
    // Pi checks its own point as each run ends; the surface's turn is the reply and its two page corrections, each run
    // reported over the point by the stand-in, so Pi may compact more than once there. Under it: none; after: no more.
    const [under, over, after] = r.compactionsAfter;
    assert.equal(under, 0, r.surface + ': no compaction past the shipped points while under Pi\'s own');
    assert.ok((over ?? 0) >= 1 && after === over, r.surface + ': Pi compacted past its own point, then not again: ' + r.compactionsAfter.join());
    assert.ok(r.continued, r.surface);
  }
});
