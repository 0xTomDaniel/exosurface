// #371, #376 (spec model-routing: acceptance-compact-override): the stand-in Opus 5.5 (test/compaction-point.ts PERSONAL) on
// its vendor's shipped point; then, after the owner restarts with a personal [compaction] point for the vendor, on that one;
// then, after a restart with one for the model beside it, on the model's. The primary surface each time, and a new surface
// after the last. Exits 0 only when each point held: usage past it compacted once, usage under it did not.
import { run, pointOf, PERSONAL } from '../test/compaction-point.ts';

export async function compactionOverride() {
  const { stand } = PERSONAL;
  console.log(`${stand.key}: shipped vendor point ${String(pointOf(stand))} tokens; personal points in ~/.config/exo/exosurface.toml [compaction]`);
  const runs = (await run({ stands: [stand], personal: [PERSONAL.vendor, PERSONAL.model] }))[0]?.runs ?? [];
  let ok = runs.length === 4;
  for (const r of runs) {
    const usage = r.personal?.usage ?? stand.usage;
    console.log(`${r.personal ? `after restart with ${r.personal.lines.replace('\n', ' and ')}` : 'before restart, shipped point'}, ${r.surface}: usage ${String(usage.under)} -> compactions ${String(r.compactionsAfter[0])}; ${String(usage.over)} -> ${String(r.compactionsAfter[1])}; next message -> ${String(r.compactionsAfter[2])}${r.personal ? `, continued after the summary: ${r.continued ? 'yes' : 'NO'}` : ''}`);
    ok &&= r.compactionsAfter.join() === (r.personal ? '0,1,1' : '0,0,0') && (!r.personal || r.continued) && r.replied.every(Boolean) && r.diagnostic === undefined;
  }
  console.log(ok ? 'compaction-override: ok' : 'compaction-override: FAILED');
  if (!ok) throw new Error('compaction-override failed');
}
