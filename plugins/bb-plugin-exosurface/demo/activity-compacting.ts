// #372 (spec pages-and-activity E9, acceptance-live-activity-compacting): the rendered Exo block while Pi compacts a surface's
// working context, past Exo's compaction point and past Pi's own trigger (test/activity-compacting.ts: the BB plugin, the
// owner, the real Pi CLI and an offline stand-in model). Prints the block each time it changes, then exits 0 only when the
// compacting line showed during each compaction and left after it.
import { run, USAGE } from '../test/activity-compacting.ts';

export async function activityCompacting() {
  console.log(`usage reported: ${String(USAGE.exoPoint)} (past Exo's point, 367000), then ${String(USAGE.piOwn)} (past Pi's own trigger, 983616 of a 1000000 window)`);
  const seen = await run(line => { console.log(line); });
  const exoPoint = seen.exoPoint.lines.join() === 'Reading your message,Compacting' && !seen.exoPoint.lineAfter && seen.exoPoint.after !== '';
  console.log(`past Exo's point: lines ${JSON.stringify(seen.exoPoint.lines)}; after: ${JSON.stringify(seen.exoPoint.after)}, no line: ${seen.exoPoint.lineAfter ? 'NO' : 'yes'}; ${exoPoint ? 'ok' : 'FAILED'}`);
  const lines = seen.piOwn.lines, from = lines.indexOf('Compacting');
  const piOwn = from > 0 && lines.slice(from).join() === 'Compacting,Reading the garden note' && !seen.piOwn.lineAfter && seen.piOwn.after !== '';
  console.log(`past Pi's own trigger: lines ${JSON.stringify(lines)}; after: ${JSON.stringify(seen.piOwn.after)}, no line: ${seen.piOwn.lineAfter ? 'NO' : 'yes'}; ${piOwn ? 'ok' : 'FAILED'}`);
  console.log(exoPoint && piOwn ? 'activity-compacting: ok' : 'activity-compacting: FAILED');
  if (!(exoPoint && piOwn)) throw new Error('activity-compacting failed');
}
