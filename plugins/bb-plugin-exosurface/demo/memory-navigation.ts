// #360 (spec conversation-memory: parent-knows-child, memory-navigation, missing-original): a surface on the pinned stock
// OptChat through dist/native-optchat.mts, with a page-only answer and a summarized discussion only its session holds
// (test/memory-navigation.ts). Prints what Exo's archive search, zoom and date returned for each question, the answer page
// rendered from them, the originals the archive gained, and the gaps it records.
import { run, AT, FIRST, SECOND, FIRST_PAGE, SECOND_PAGE, SUMMARY, type Tools } from '../test/memory-navigation.ts';

export async function memoryNavigation() {
  const o = await run();
  const instant = new Date(AT).toString(), iso = new Date(AT).toISOString();
  const cut = (l: string) => l.length > 220 ? `${l.slice(0, 200)}... <${String(l.length)} characters>` : l;
  const show = (name: string, tools: Tools, page: readonly string[]) => {
    console.log(`${name}:`);
    for (const t of ['search', 'zoom', 'date'] as const) for (const l of (tools[t] ?? '(not called)').split('\n')) console.log(`  ${t}: ${cut(l)}`);
    for (const l of page) console.log(`  answer page: ${cut(l)}`);
  };
  show('before restart, the first draft', o.tools.first, o.answers.first);
  show('the second draft, recorded at the same instant', o.tools.second, o.answers.second);
  show('an exact quote of the summarized discussion', o.tools.quote, o.answers.quote);
  show('after restart, the first draft again', o.tools.again, o.answers.again);
  const header = (t: Tools) => (t.zoom ?? '').split('\n')[0] ?? '', body = (t: Tools) => (t.zoom ?? '').split('\n').slice(1).join('\n');
  const exact = [o.tools.first, o.tools.again].every(t => (t.search ?? '').startsWith(`1 message contains "${FIRST}"`) && header(t).includes(`· entry so-draws#0 · page ${FIRST_PAGE} · ${iso}]`) && body(t).endsWith(`${FIRST}"}`) && t.date === instant);
  const distinct = header(o.tools.second).includes(`· entry so-draws#1 · page ${SECOND_PAGE} · ${iso}]`) && body(o.tools.second).endsWith(`${SECOND}"}`) && o.tools.second.date === instant && header(o.tools.first) !== header(o.tools.second);
  const originals = o.archive.filter(e => e.text.startsWith('[Original ·')), isolated = originals.every(e => e.text.includes('· surface primary ·'));
  const gap = o.answers.quote.some(l => /^\d+\+1 note: \[Original missing · /.test(l)) && o.answers.quote.some(l => l.includes('cannot be quoted')) && !o.answers.quote.some(l => l.includes(SUMMARY));
  console.log(`archive originals added from the session: ${String(originals.length)}, each naming surface primary: ${isolated ? 'yes' : 'NO'}`);
  console.log(`one match, exact original text, page version and original time (${iso}) before and after restart: ${exact ? 'yes' : 'NO'}`);
  console.log(`same-instant contributions resolve to distinct entries and page versions (so-draws#0 ${FIRST_PAGE}, so-draws#1 ${SECOND_PAGE}): ${distinct ? 'yes' : 'NO'}`);
  console.log(`missing original named, summary not quoted: ${gap ? 'yes' : 'NO'}`);
  const ok = exact && distinct && isolated && gap;
  console.log(ok ? 'memory-navigation: ok' : 'memory-navigation: FAILED');
  if (!ok) throw new Error('memory-navigation failed');
}
