// #376 (spec model-routing: acceptance-release-compact): a model Pi does not list, of a vendor with a shipped point, with no
// setting for that model (test/compaction-point.ts RELEASE), on the primary surface and a new one. Prints what Exo borrowed
// for it, its vendor's point and the compactions after each message. Exits 0 only when it compacted at the vendor's point
// and continued in the same history.
import { run, pointOf, RELEASE } from '../test/compaction-point.ts';

export async function modelReleaseCompact() {
  const { key, usage } = RELEASE;
  console.log(`${key}: no compaction setting of its own; vendor ${key.slice(0, key.indexOf('/'))}'s shipped point ${String(pointOf(RELEASE))} tokens`);
  const runs = (await run({ stands: [RELEASE] }))[0]?.runs ?? [];
  let ok = runs.length === 2;
  for (const r of runs) {
    console.log(`${r.surface}: diagnostics ${JSON.stringify(r.borrowed)}`);
    console.log(`${r.surface}: usage ${String(usage.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(usage.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}, continued after the summary: ${r.continued ? 'yes' : 'NO'}`);
    ok &&= !!r.borrowed?.startsWith('Pi does not list ') && r.compactionsAfter.join() === '0,1,1' && r.continued && r.replied.every(Boolean) && r.diagnostic === undefined;
  }
  console.log(ok ? 'model-release-compact: ok' : 'model-release-compact: FAILED');
  if (!ok) throw new Error('model-release-compact failed');
}
