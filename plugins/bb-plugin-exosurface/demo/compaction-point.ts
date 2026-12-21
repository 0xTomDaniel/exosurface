// #370 (spec model-routing: acceptance-compact-point): a stand-in for Opus 5.5 with a 1,000,000-token window, on the primary
// surface and a new one, through the BB plugin, the owner, the real Pi CLI and an offline model (test/compaction-point.ts).
// Prints how many compactions Pi had asked for after each message, and exits 0 only when it compacted at the shipped point.
import { run, POINT, USAGE } from '../test/compaction-point.ts';

export async function compactionPoint() {
  console.log(`shipped point for anthropic/claude-opus-5-5: ${String(POINT)} tokens; Pi alone: 1,000,000 window less its reserve`);
  let ok = true;
  for (const r of await run()) {
    console.log(`${r.surface}: usage ${String(USAGE.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(USAGE.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}, continued after the summary: ${r.continued ? 'yes' : 'NO'}`);
    ok &&= r.compactionsAfter.join() === '0,1,1' && r.continued && r.replied.every(Boolean);
  }
  console.log(ok ? 'compaction-point: ok' : 'compaction-point: FAILED');
  if (!ok) throw new Error('compaction-point failed');
}
