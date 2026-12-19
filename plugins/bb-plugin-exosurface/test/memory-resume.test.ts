// conversation-memory#acceptance-compact-resume, #acceptance-archive-original and #acceptance-commit-linked at the seam
// "BB plugin follow-up through Pi compaction, restart and archive retrieval": what the model received after Pi compacted on
// its own and Exo restarted, and what search, zoom, date and read_exosurface returned to it. The conversation:
// test/memory-resume.ts. Expected values are worked by hand from it: page revisions survey 1, toast 2, toast edit 3,
// middle's answer page 4, packing list 5, tent 6.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, textOf, ASK, CLOSING, MIDDLE, PASSAGE, ROUTE, type Observed } from './memory-resume.ts';
import { turns } from './memory-native.ts';
import { MACHINE_STATE } from '../legacy/surface/src/workspace-frame.ts';

let observed: Promise<Observed> | undefined;
/** One run for the three criteria: a failed run fails each, never starts another fixture. */
const once = () => (observed ??= run());
/** Pi's compacted-history message (pi-coding-agent core/messages.ts COMPACTION_SUMMARY_PREFIX/SUFFIX) around the scripted
 *  summaries: Pi compacts as the long read's turn ends, keeping only that turn's last reply, so it splits that turn
 *  (pi-coding-agent core/compaction/compaction.ts): the person's earlier messages, then the turn's own. */
const SUMMARY = 'The conversation history before this point was compacted into the following summary:\n\n<summary>\nPI-SUMMARY: the person asked:\n'
  + '- Exosurface disposable setup initialization. User-authorized session creation onl\n'
  + `- ${ASK.survey}\n- ${ASK.toast}\n- ${ASK.edit}\n\n---\n\n**Turn Context (split turn):**\n\nPI-SUMMARY: the person asked:\n- ${ASK.read}\n</summary>`;

void test('conversation-memory#acceptance-compact-resume: after Pi compacts and Exo restarts, the follow-up carries Pi\'s summary, the recent turns in order and the current page', async () => {
  const { resumed } = await once();
  assert.equal(resumed[0]?.role, 'system');
  const users = resumed.flatMap((m, at) => m.role === 'user' ? [{ at, text: textOf(m) }] : []);
  const summary = users.filter(u => u.text.startsWith('The conversation history before this point was compacted'));
  assert.deepEqual(summary.map(u => u.text), [SUMMARY], 'Pi\'s one summary, as compaction wrote it');
  // Every earlier turn is in the summary, not in the request; the recent ones follow it whole and in order.
  const seen = turns(resumed), said = (text: string) => seen.findIndex(t => t.kind === 'user' && t.text === text);
  for (const t of [ASK.survey, ASK.toast, ASK.edit, ASK.read]) assert.equal(said(t), -1, `${t} only in the summary`);
  const calls = seen.flatMap((t, at) => t.kind === 'call' ? [{ at, arguments: t.arguments }] : []);
  const drawn = calls.find(c => c.arguments['snapshot'] === '- region "Packing list" [ref=packing_list]:\n  - heading "Packing list" [level=1] [ref=title]\n  - text [ref=line0]: Rope\n  - text [ref=line1]: Lantern' && c.arguments['baseRevision'] === 4);
  const edited = calls.find(c => c.arguments['baseRevision'] === 5);
  assert.ok(drawn && edited, 'the packing list draw and the tent edit');
  assert.deepEqual(edited.arguments['edits'], [{ page: 'packing_list', ref: 'packing_list', op: 'insertInto', lines: '- text: Tent' }]);
  const summaryAt = seen.findIndex(t => t.kind === 'user' && t.text === SUMMARY);
  const order = [summaryAt, said(ROUTE), said(ASK.middle), said(ASK.packing), drawn.at, said(ASK.tent), edited.at, said(ASK.follow)];
  assert.ok(order.every(i => i >= 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'summary, then the recent turns in order');
  // The current page: one complete snapshot of the packing list as edited, the page in view.
  const pages = users.filter(u => u.text.startsWith(MACHINE_STATE));
  assert.equal(pages.length, 1, 'one page state');
  assert.ok(pages[0]?.text.includes('EXOSURFACE revision 6. Stage: packing_list.\n- region [ref=packing_list]:\n  - heading "Packing list" [ref=title] [level=1]\n  - text [ref=line0]: Rope\n  - text [ref=line1]: Lantern\n  - text'), pages[0]?.text.slice(0, 600));
  assert.ok(pages[0]?.text.includes('Tent'));
  assert.ok(!resumed.some(m => m.role === 'toolResult' && m.toolName === 'read_exosurface' && textOf(m).includes(MIDDLE)), 'the long read is no longer in the working context');
});

void test('conversation-memory#acceptance-archive-original: in the session Pi compacted, no restart, the long read shortened in the archive is recovered whole, middle included', async () => {
  const o = await once();
  // Each original is in the archive once, after the compaction's reconcile and again after the restart's: the middle in
  // the survey draw as OptChat logged it and in the read appended whole; the toast's words in its two draws (the stale
  // attempt and the one committed), as OptChat logged each.
  assert.ok(o.answers.middle.includes('matches: 2'), `the draw and the read in full, once each: ${JSON.stringify(o.answers.middle)}`);
  assert.ok(o.answers.quote.includes('matches: 2'), `the toast's two draws, once each: ${JSON.stringify(o.answers.quote)}`);
  assert.ok(o.middleBeforeRestart, 'asked in the same session, before any restart');
  assert.ok(o.read.length > 30000 && o.read.includes(MIDDLE), 'the read ran past OptChat\'s 30,000-character archive cap');
  assert.ok(o.carriedRead.before > 0 && o.carriedRead.after === 0, `in Pi's context before compaction only: ${JSON.stringify(o.carriedRead)}`);
  const [search, ...rest] = o.tools.middle;
  assert.equal(search?.name, 'search');
  const zooms = rest.filter(t => t.name === 'zoom').map(t => t.text);
  assert.ok(zooms.length >= 2, 'read in pages');
  const [, id, day] = /^(\d+)\+1\|\[IMP (\d{4}-\d{2}-\d{2})\] echo: /.exec(zooms[0] ?? '') ?? [];
  // Each page as zoom returns it: the message's line (OptChat heads an appended original `[IMP <its day>]`), its slice of
  // the text, then where the slice lies.
  const line = `${String(id)}+1|[IMP ${String(day)}] echo: `;
  assert.ok(id !== undefined && zooms.every(z => z.startsWith(line) && /\n\[showing characters \d+-\d+ of \d+(; next page: offset \d+)?\]$/.test(z)));
  const whole = zooms.map(z => z.slice(line.length).replace(/\n\[showing characters [^\]]*\]$/, '')).join('');
  const [header = '', ...body] = whole.split('\n');
  const iso = /^\[Original · surface primary · conversation [\w-]+ · entry \w+ · (\S+) · in full; the archive held it shortened\]$/.exec(header)?.[1];
  assert.ok(iso, header);
  assert.equal(iso.slice(0, 10), day, 'headed with its original day');
  assert.equal(body.join('\n'), `read_exosurface: ${o.read}`, 'the original read in full');
  assert.equal(rest.find(t => t.name === 'date')?.text, new Date(iso).toString(), 'at its original time');
  assert.ok(o.answers.middle.includes(`characters: ${String(whole.length)}`), JSON.stringify(o.answers.middle));
});

void test('conversation-memory#acceptance-commit-linked: the toast\'s first wording is quoted exactly from its source page and version after edits, compaction and restart', async () => {
  const o = await once();
  const results = (name: string) => o.tools.quote.filter(t => t.name === name).map(t => t.text);
  const zooms = results('zoom');
  assert.ok(zooms.some(z => /^\d+\+1\|echo: update_exosurface: Surface revision 2: drew page harbour_toast\./.test(z)), 'the call\'s result names page harbour_toast at revision 2');
  assert.ok(zooms.some(z => /^\d+\+1\|tool: update_exosurface /.test(z) && z.includes(`- text [ref=line0]: ${PASSAGE}`)), 'the draw that said it');
  const [version = ''] = results('read_exosurface');
  assert.ok(version.startsWith('Page harbour_toast, version 2 (as committed then; the surface is at revision '), version.slice(0, 200));
  assert.ok(version.includes(`- text [ref=line0]: ${PASSAGE}\n`) || version.endsWith(`- text [ref=line0]: ${PASSAGE}`), 'the exact passage in that version');
  assert.ok(!version.includes(CLOSING), 'as first written, before the edit');
  assert.ok(o.answers.quote.some(l => l.startsWith('Page harbour_toast, version 2 (as committed then')), JSON.stringify(o.answers.quote));
});
