// #370 (spec model-routing: acceptance-compact-point): stand-in models with a catalog window above their vendor's shipped point, on the
// primary surface and a new one, through the BB plugin, the owner, the real Pi CLI and an offline model (test/compaction-point.ts).
// Prints how many compactions Pi had asked for after each message, and exits 0 only when it compacted at the shipped point.
import { run, pointOf } from '../test/compaction-point.ts';

export async function compactionPoint() {
  let ok = true;
  for (const { stand, runs } of await run()) {
    console.log(`${stand.key} behind a named ${stand.api} provider: its vendor's shipped point ${String(pointOf(stand))} tokens`);
    for (const r of runs) {
      console.log(`  ${r.surface}: usage ${String(stand.usage.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(stand.usage.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}, continued after the summary: ${r.continued ? 'yes' : 'NO'}`);
      ok &&= r.compactionsAfter.join() === '0,1,1' && r.continued && r.replied.every(Boolean);
    }
  }
  console.log(ok ? 'compaction-point: ok' : 'compaction-point: FAILED');
  if (!ok) throw new Error('compaction-point failed');
}
