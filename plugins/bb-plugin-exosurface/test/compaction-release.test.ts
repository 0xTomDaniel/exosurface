// #376, model-routing#acceptance-release-compact at the seam "BB plugin surface turns through Pi compaction with a stand-in
// model" (test/compaction-point.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { RELEASE, run } from './compaction-point.ts';

void test('model-routing#acceptance-release-compact: a model Pi does not list compacts at its vendor\'s shipped point and keeps its history', async () => {
  const runs = (await run({ stands: [RELEASE] }))[0]?.runs ?? [];
  assert.equal(runs.length, 2, 'the primary surface and a new one');
  for (const r of runs) {
    assert.match(r.borrowed ?? '', /^Pi does not list claude-opus-5-6 /, r.surface);
    assert.equal(r.extensions.length, 1, r.surface + ': its Pi loads the compaction point extension once, by path'); assert.ok(existsSync(r.extensions[0] ?? ''), r.extensions[0]);
    // Under the vendor's point and past 111,616: none. Past the vendor's, far under Pi's own: one. Then no more.
    assert.deepEqual(r.compactionsAfter, [0, 1, 1], r.surface);
    assert.deepEqual(r.replied, [true, true, true], r.surface);
    assert.ok(r.continued, r.surface + ': the next message follows Pi\'s summary in the same history');
    assert.equal(r.diagnostic, undefined, r.surface + ': a model with its vendor\'s point gets no diagnostics line');
  }
});
