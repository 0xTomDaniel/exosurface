// #371 (spec model-routing: acceptance-compact-unlisted): a stand-in model the [compaction] table does not name
// (test/compaction-point.ts UNLISTED, 1,000,000-token window), on the primary and a new surface. Prints Exo's diagnostics
// line for each surface (its feedback status, the overview RPC's feedback.statuses, where model-routing's configuration
// diagnostics show) and the compactions after each message. Exits 0 only when the line names the model and Pi compacted
// at its own point (window less its default reserve), not before.
import { run, POINT, UNLISTED, piPoint } from '../test/compaction-point.ts';

export async function compactionUnlisted() {
  const own = piPoint(UNLISTED), usage = { under: (POINT ?? 0) + 3_000, over: own + 5_000, after: 2_000 };
  console.log(`${UNLISTED}: no point in config/defaults.toml or personal settings; Pi alone compacts past ${String(own)} (window less its reserve)`);
  let ok = true;
  for (const r of await run({ model: UNLISTED, usage })) {
    const [under, over, after] = r.compactionsAfter;
    console.log(`${r.surface}: diagnostics ${JSON.stringify(r.diagnostic)}`);
    console.log(`${r.surface}: usage ${String(usage.under)} -> compactions ${String(under)}; ${String(usage.over)} -> ${String(over)}; next message -> ${String(after)}, continued after the summary: ${r.continued ? 'yes' : 'NO'}`);
    ok &&= !!r.diagnostic?.includes(`${UNLISTED} has no compaction point`) && under === 0 && (over ?? 0) >= 1 && after === over && r.continued;
  }
  console.log(ok ? 'compaction-unlisted: ok' : 'compaction-unlisted: FAILED');
  if (!ok) throw new Error('compaction-unlisted failed');
}
