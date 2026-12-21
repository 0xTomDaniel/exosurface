// pages-and-activity#acceptance-live-activity-compacting (#372, spec E9) at the seam "BB plugin surface turn through Pi
// compaction to the rendered Exo block": both triggers, Exo's compaction point and Pi's own (test/activity-compacting.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from './activity-compacting.ts';

const seen = await run();

void test('past Exo\'s compaction point: the line says Exo is compacting while Pi compacts as the turn ends, then is gone', () => {
  assert.deepEqual(seen.exoPoint.lines, ['Reading your message', 'Compacting'], JSON.stringify(seen.exoPoint));
  assert.equal(seen.exoPoint.lineAfter, false);
  assert.match(seen.exoPoint.after, /Reply past the point/);
});

void test('past Pi\'s own trigger mid-turn: the step, the compacting line, the step again, then no line once the turn ends', () => {
  const { lines } = seen.piOwn;
  assert.deepEqual(lines.slice(lines.indexOf('Compacting')), ['Compacting', 'Reading the garden note'], JSON.stringify(seen.piOwn));
  // Before compaction: the first step, and the read when the screen caught it before Pi began compacting.
  assert.ok(['Reading your message', 'Reading your message,Reading the garden note'].includes(lines.slice(0, lines.indexOf('Compacting')).join()), JSON.stringify(lines));
  assert.equal(seen.piOwn.lineAfter, false);
  assert.match(seen.piOwn.after, /Reply after the read/);
});
