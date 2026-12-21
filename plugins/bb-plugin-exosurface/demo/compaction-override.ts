// #371 (spec model-routing: acceptance-compact-override): the stand-in Opus 5.5 (test/compaction-point.ts PERSONAL) on its
// shipped point, then, after the owner restarts with a personal [compaction] point in the personal settings, on that point:
// the primary surface before the restart, the primary and a new surface after it. Exits 0 only when, at the same usage under
// the shipped point and past the personal one, the surface compacted only after the restart.
import { run, pointOf, PERSONAL, personalLines } from '../test/compaction-point.ts';

export async function compactionOverride() {
  const { stand, point } = PERSONAL, { usage } = stand;
  console.log(`${stand.key}: shipped point ${String(pointOf(stand))} tokens; personal point ${String(point)} (~/.config/exo/exosurface.toml [compaction])`);
  const runs = (await run({ stands: [stand], personal: personalLines() }))[0]?.runs ?? [];
  let ok = runs.map(r => r.personal).join() === 'false,true,true';
  for (const r of runs) {
    console.log(`${r.personal ? 'after restart with personal point' : 'before restart, shipped point'}, ${r.surface}: usage ${String(usage.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(usage.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}${r.personal ? `, continued after the summary: ${r.continued ? 'yes' : 'NO'}` : ''}`);
    ok &&= r.compactionsAfter.join() === (r.personal ? '0,1,1' : '0,0,0') && (!r.personal || r.continued) && r.replied.every(Boolean) && r.diagnostic === undefined;
  }
  console.log(ok ? 'compaction-override: ok' : 'compaction-override: FAILED');
  if (!ok) throw new Error('compaction-override failed');
}
