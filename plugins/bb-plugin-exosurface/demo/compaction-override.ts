// #371 (spec model-routing: acceptance-compact-override): the stand-in Opus 5.5 (test/compaction-point.ts) on its shipped
// point, then, after the owner restarts with a personal [compaction] point in the personal settings, on that point: the
// primary surface before the restart, the primary and a new surface after it. Exits 0 only when, at the same usage under
// the shipped point and past the personal one, the surface compacted only after the restart.
import { run, POINT } from '../test/compaction-point.ts';

const PERSONAL = 200_000, USAGE = { under: 150_000, over: 250_000, after: 2_000 } as const;

export async function compactionOverride() {
  console.log(`anthropic/claude-opus-5-5: shipped point ${String(POINT)} tokens; personal point ${String(PERSONAL)} (~/.config/exo/exosurface.toml [compaction])`);
  let ok = true;
  const runs = await run({ personal: `[compaction]\n"anthropic/claude-opus-5-5" = ${String(PERSONAL)}\n`, usage: USAGE });
  for (const r of runs) {
    console.log(`${r.personal ? 'after restart with personal point' : 'before restart, shipped point'}, ${r.surface}: usage ${String(USAGE.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(USAGE.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}${r.personal ? `, continued after the summary: ${r.continued ? 'yes' : 'NO'}` : ''}`);
    ok &&= r.compactionsAfter.join() === (r.personal ? '0,1,1' : '0,0,0') && (!r.personal || r.continued) && r.replied.every(Boolean) && r.diagnostic === undefined;
  }
  ok &&= runs.map(r => r.personal).join() === 'false,true,true';
  console.log(ok ? 'compaction-override: ok' : 'compaction-override: FAILED');
  if (!ok) throw new Error('compaction-override failed');
}
