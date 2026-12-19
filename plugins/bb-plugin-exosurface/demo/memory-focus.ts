// #353 (spec conversation-memory, acceptance-context-focus): several kept pages and a repeatedly edited page in view, then a
// follow-up (test/memory-focus.ts, through the mock BB and the real Pi CLI). What each request of the follow-up carried as
// its automatic page state, and Exo's own page operations beside it.
import { run, automatic, fullPages, pageCalls, BESIDE, CURRENT, KEPT, STAGE, TYPED } from '../test/memory-focus.ts';

export async function memoryFocus() {
  const { requests, followUp } = await run();
  let ok = requests.length > followUp && CURRENT.length > 12000;
  console.log(`requests the model received: ${String(requests.length)}; the follow-up made ${String(requests.length - followUp)}`);
  requests.forEach((r, i) => {
    const state = automatic(r.messages), full = state.map(fullPages), calls = pageCalls(r.messages).length;
    console.log(`request ${String(i)}${i >= followUp ? ' (follow-up)' : ''}: automatic page states ${String(state.length)}; pages in full ${JSON.stringify(full)}; Exo's page operations in the conversation ${String(calls)}`);
    ok &&= state.length <= 1 && full.every(p => p.length === 1);
    if (i < followUp) return;
    const [only = ''] = state;
    const current = only.includes(CURRENT), stale = TYPED.slice(0, -1).filter(t => only.includes(`: ${t}\n`)), named = [...new Set([...KEPT.map(k => k.ref), BESIDE])].filter(ref => new RegExp(`^- region "[^"\n]*" \\[ref=${ref}\\] `, 'm').test(only));
    console.log(`  page in view ${STAGE}: complete and current (${String(CURRENT.length)} characters) ${current ? 'yes' : 'NO'}; stale values ${JSON.stringify(stale)}; other pages by name ${JSON.stringify(named)}`);
    ok &&= state.length === 1 && JSON.stringify(fullPages(only)) === JSON.stringify([STAGE]) && current && !stale.length && named.length === new Set([...KEPT.map(k => k.ref), BESIDE]).size && calls >= KEPT.length + 3;
  });
  console.log(`every request: at most one automatic page state, one page in full; each follow-up request: the page in view complete and current, other pages by name: ${ok ? 'yes' : 'NO'}`);
  const last = automatic(requests.at(-1)?.messages ?? [])[0] ?? '';
  console.log(`last automatic page state, without the typed note:\n${last.replace(TYPED.at(-1) ?? '', `<${String((TYPED.at(-1) ?? '').length)} typed characters>`)}`);
  console.log(ok ? 'memory-focus: ok' : 'memory-focus: FAILED');
  if (!ok) throw new Error('memory-focus failed');
}
