// #360 (spec conversation-memory: parent-knows-child, memory-navigation, missing-original): a surface on the pinned stock
// OptChat through dist/native-optchat.mts, with a page-only answer and a summarized discussion only its session holds
// (test/memory-navigation.ts). Prints what Exo's archive search, zoom and date returned on each rendered answer page, the
// originals the archive gained, and the gaps it records.
import { run, AT, FIRST, SECOND, FIRST_PAGE, SECOND_PAGE, SUMMARY } from '../test/memory-navigation.ts';

export async function memoryNavigation() {
  const o = await run();
  const instant = new Date(AT).toString(), show = (name: string, lines: readonly string[]) => { console.log(`${name}:`); for (const l of lines) console.log(`  ${l.length > 220 ? `${l.slice(0, 200)}... <${String(l.length)} characters>` : l}`); };
  show('answer before restart, first draft', o.answers.first);
  show('answer, second draft (same instant)', o.answers.second);
  show('answer, exact quote of the summarized discussion', o.answers.quote);
  show('answer after restart, first draft', o.answers.again);
  const source = (lines: readonly string[]) => lines.find(l => /^\d+\+1 \w+: \[Original/.test(l)) ?? '';
  const exact = [o.answers.first, o.answers.again].every(p => p.some(l => l.includes(FIRST)) && source(p).includes(`entry so-draws#0 · page ${FIRST_PAGE} · `) && p.includes(`date: ${instant}`));
  const distinct = source(o.answers.second).includes(`entry so-draws#1 · page ${SECOND_PAGE} · `) && o.answers.second.some(l => l.includes(SECOND)) && o.answers.second.includes(`date: ${instant}`) && source(o.answers.first) !== source(o.answers.second);
  const originals = o.archive.filter(e => e.text.startsWith('[Original ·'));
  const once = originals.filter(e => e.text.includes(FIRST)).length === 1;
  const isolated = originals.every(e => e.text.includes('· surface primary ·'));
  const gap = o.answers.quote.some(l => /^\d+\+1 note: \[Original missing · /.test(l)) && o.answers.quote.some(l => l.includes('cannot be quoted')) && !o.answers.quote.some(l => l.trim() === SUMMARY);
  const hits = o.answers.again.find(l => l.includes('contain')) ?? '';
  console.log(`archive originals added from the session: ${String(originals.length)}, each naming surface primary: ${isolated ? 'yes' : 'NO'}; the phrase's original archived once across restarts: ${once ? 'yes' : 'NO'}`);
  console.log(`exact original text, page version and original time (${new Date(AT).toISOString()}) before and after restart: ${exact ? 'yes' : 'NO'}`);
  console.log(`same-instant contributions resolve to distinct entries and page versions (so-draws#0 ${FIRST_PAGE}, so-draws#1 ${SECOND_PAGE}): ${distinct ? 'yes' : 'NO'}`);
  console.log(`missing original named, summary not quoted: ${gap ? 'yes' : 'NO'}`);
  console.log(`honest gap: after restart the search line reads ${JSON.stringify(hits)}: Exo's own earlier answer quoting the phrase is a newer match; the oldest, the original, is the one opened`);
  const ok = exact && distinct && once && isolated && gap;
  console.log(ok ? 'memory-navigation: ok' : 'memory-navigation: FAILED');
  if (!ok) throw new Error('memory-navigation failed');
}
