// #361 (spec conversation-memory: compact-resume, archive-original, commit-linked): a surface on the pinned stock OptChat
// through dist/native-optchat.mts that Pi compacts on its own, then Exo restarts (test/memory-resume.ts). Prints the request
// the follow-up sent after restart, the long read recovered from the archive and the toast's first wording with its source
// page and version, as the tools returned them, and the answer pages rendered from them.
import { run, textOf, ASK, CLOSING, MIDDLE, PASSAGE, ROUTE } from '../test/memory-resume.ts';
import { MACHINE_STATE } from '../legacy/surface/src/workspace-frame.ts';

export async function memoryResume() {
  const o = await run();
  const cut = (l: string) => l.length > 160 ? `${l.slice(0, 140)}... <${String(l.length)} characters>` : l;
  console.log('the follow-up after restart, as the model received it:');
  for (const m of o.resumed) {
    const text = m.role === 'assistant' ? m.content.map(p => p.type === 'text' ? p.text : p.type === 'toolCall' ? `${p.name} ${JSON.stringify(p.arguments)}` : '').join(' ') : textOf(m);
    console.log(`  ${m.role}: ${cut(text.replace(/\n/g, ' / '))}`);
  }
  const users = o.resumed.flatMap(m => m.role === 'user' ? [textOf(m)] : []);
  const summary = users.filter(t => t.startsWith('The conversation history before this point was compacted'));
  const at = (text: string) => users.indexOf(text), page = users.filter(t => t.startsWith(MACHINE_STATE));
  const resumed = summary.length === 1 && [ASK.survey, ASK.toast, ASK.edit, ASK.read].every(t => at(t) < 0 && (summary[0] ?? '').includes(`- ${t}`))
    && at(summary[0] ?? '') < at(ROUTE) && at(ROUTE) < at(ASK.packing) && at(ASK.packing) < at(ASK.tent) && at(ASK.tent) < at(ASK.follow)
    && page.length === 1 && (page[0] ?? '').includes('Stage: packing_list.') && (page[0] ?? '').includes('Tent') && !o.resumed.some(m => m.role === 'toolResult' && m.toolName === 'read_exosurface' && textOf(m).includes(MIDDLE));
  console.log(`Pi's one summary, then the recent turns in order, then one current page (packing list with the tent): ${resumed ? 'yes' : 'NO'}`);

  console.log('recovering the middle of the long read, in the session Pi compacted (no restart):');
  for (const t of o.tools.middle) console.log(`  ${t.name}: ${cut(t.text.split('\n')[0] ?? '')}${t.name === 'zoom' ? ` | ${t.text.split('\n').at(-1) ?? ''}` : ''}`);
  for (const l of o.answers.middle) console.log(`  answer page: ${cut(l)}`);
  const pages = o.tools.middle.filter(t => t.name === 'zoom').map(t => t.text), line = /^\d+\+1\|\[IMP \d{4}-\d{2}-\d{2}\] echo: /.exec(pages[0] ?? '')?.[0] ?? '';
  const whole = pages.map(z => z.slice(line.length).replace(/\n\[showing characters [^\]]*\]$/, '')).join('');
  const full = whole.split('\n')[0]?.endsWith('· in full; the archive held it shortened]') === true && whole.slice(whole.indexOf('\n') + 1) === `read_exosurface: ${o.read}`;
  console.log(`the read (${String(o.read.length)} characters, over OptChat's 30,000 cap) recovered whole from ${String(pages.length)} zoom pages, middle included: ${full && whole.includes(MIDDLE) ? 'yes' : 'NO'}`);
  console.log(`in Pi's working context before compaction only (requests carrying it before/after compaction: ${String(o.carriedRead.before)}/${String(o.carriedRead.after)}): ${o.carriedRead.before > 0 && o.carriedRead.after === 0 ? 'yes' : 'NO'}`);

  console.log("quoting the toast's first wording:");
  for (const t of o.tools.quote) console.log(`  ${t.name}: ${cut(t.text.replace(/\n/g, ' / '))}`);
  for (const l of o.answers.quote) console.log(`  answer page: ${cut(l)}`);
  const version = o.tools.quote.find(t => t.name === 'read_exosurface')?.text ?? '';
  const sourced = version.startsWith('Page harbour_toast, version 2 (as committed then') && version.includes(`- text [ref=line0]: ${PASSAGE}`) && !version.includes(CLOSING)
    && o.answers.quote.some(l => l.startsWith('Page harbour_toast, version 2'));
  console.log(`exact passage "${PASSAGE}" from page harbour_toast version 2, before the edit: ${sourced ? 'yes' : 'NO'}`);
  const ok = resumed && full && sourced && o.carriedRead.after === 0 && o.middleBeforeRestart;
  console.log(ok ? 'memory-resume: ok' : 'memory-resume: FAILED');
  if (!ok) throw new Error('memory-resume failed');
}
