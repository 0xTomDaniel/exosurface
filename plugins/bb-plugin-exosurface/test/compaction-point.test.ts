// model-routing#acceptance-compact-point at the seam "BB plugin surface turns through Pi compaction with a stand-in model",
// and model-routing#compact-agents for the main runtime: the primary surface and a new bound surface (test/compaction-point.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { run, STAND_INS } from './compaction-point.ts';

let observed: ReturnType<typeof run> | undefined;
/** One run for every stand-in: a failed run fails each, never starts another fixture. */
const once = () => (observed ??= run());

for (const stand of STAND_INS) {
  void test(`model-routing#acceptance-compact-point: ${stand.key} behind a named ${stand.api} provider compacts once its usage passes its vendor's shipped point, not at the window, and continues`, async () => {
    const runs = (await once()).find(r => r.stand === stand)?.runs ?? [];
    assert.equal(runs.length, 2, 'the primary surface and a new one');
    for (const r of runs) {
      assert.equal(r.extensions.length, 1, r.surface + ': its Pi loads the compaction point extension once, by path'); assert.ok(existsSync(r.extensions[0] ?? ''), r.extensions[0]);
      // Under the point: no compaction. Over it, still under where Pi alone would compact: exactly one. Continuing: still one.
      assert.deepEqual(r.compactionsAfter, [0, 1, 1], r.surface);
      assert.deepEqual(r.replied, [true, true, true], r.surface);
      assert.ok(r.continued, r.surface + ': the next message follows Pi\'s summary in the same history');
    }
  });
}
