// #371 (spec model-routing: acceptance-compact-unlisted): a stand-in model whose vendor ships no point
// (test/compaction-point.ts UNLISTED), on the primary and a new surface. Prints Exo's diagnostics line for each surface (its
// feedback status, the overview RPC's feedback.statuses, where model-routing's configuration diagnostics show) and the
// compactions after each message. Exits 0 only when the line names the model and Pi compacted past its own point
// (window less its default reserve), not before. The stand-in reports the same usage for the reply and its two page
// corrections, so Pi may compact once per run past its point.
import { run, piPoint, UNLISTED } from '../test/compaction-point.ts';

export async function compactionUnlisted() {
  const model = UNLISTED.key.slice(UNLISTED.key.indexOf('/') + 1), { usage } = UNLISTED;
  console.log(`${UNLISTED.key}: no point for the model or its vendor in config/defaults.toml or personal settings; Pi alone compacts past ${String(piPoint(UNLISTED.key))} (window less its reserve)`);
  const runs = (await run({ stands: [UNLISTED] }))[0]?.runs ?? [];
  let ok = runs.length === 2;
  for (const r of runs) {
    const [under, over, after] = r.compactionsAfter;
    console.log(`${r.surface}: diagnostics ${JSON.stringify(r.diagnostic)}`);
    console.log(`${r.surface}: usage ${String(usage.under)} -> compactions ${String(under)}; ${String(usage.over)} -> ${String(over)}; next message -> ${String(after)}, continued after the summary: ${r.continued ? 'yes' : 'NO'}`);
    ok &&= !!r.diagnostic?.includes(`${model} has no compaction point`) && under === 0 && (over ?? 0) >= 1 && after === over && r.continued;
  }
  console.log(ok ? 'compaction-unlisted: ok' : 'compaction-unlisted: FAILED');
  if (!ok) throw new Error('compaction-unlisted failed');
}
