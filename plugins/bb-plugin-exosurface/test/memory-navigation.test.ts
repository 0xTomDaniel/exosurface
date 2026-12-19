// conversation-memory#acceptance-parent-knows-child, #acceptance-memory-navigation and #acceptance-missing-original at the
// seam "BB plugin turns through the Pi archive tools and rendered answer": the conversation is test/memory-navigation.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, AT, FIRST, SECOND, FIRST_PAGE, SECOND_PAGE, SUMMARY, type Observed } from './memory-navigation.ts';

let observed: Promise<Observed> | undefined;
/** One run for the three criteria: a failed run fails each, never starts another fixture. */
const once = () => (observed ??= run());
const instant = new Date(AT).toString();
/** The zoomed source line of an answer page: the archive entry's identity header as zoom returned it. */
const source = (lines: readonly string[]) => lines.find(l => /^\d+\+1 \w+: \[Original/.test(l)) ?? '';

void test('conversation-memory#acceptance-memory-navigation: search, zoom and date find the one session-only page-only original, before and after restart', async () => {
  const o = await once();
  for (const page of [o.answers.first, o.answers.again]) {
    assert.ok(page.some(l => l.startsWith('1 message contains') || l.includes('messages contain')), `a search result on the page: ${JSON.stringify(page)}`);
    assert.match(source(page), new RegExp(`entry so-draws#0 · page ${FIRST_PAGE} · `), 'zoom recovers the original page draw');
    assert.ok(page.some(l => l.includes(FIRST)), 'its original text');
    assert.ok(page.includes(`date: ${instant}`), 'date gives its original time');
  }
  // One original holds the phrase: the archive gained it once, however many times Exo started.
  const originals = o.archive.filter(e => e.text.startsWith('[Original ·') && e.text.includes(FIRST));
  assert.equal(originals.length, 1, 'one archived original holding the phrase');
  assert.equal(o.answers.first.find(l => l.includes('contain')), `1 message contains "${FIRST}", newest first:`, 'before restart, search finds exactly one');
});

void test('conversation-memory#acceptance-parent-knows-child: contributions recorded at the same instant resolve to distinct entries and page versions', async () => {
  const o = await once();
  const first = source(o.answers.first), second = source(o.answers.second);
  assert.match(first, new RegExp(`conversation [\\w-]+ · entry so-draws#0 · page ${FIRST_PAGE} · `));
  assert.match(second, new RegExp(`conversation [\\w-]+ · entry so-draws#1 · page ${SECOND_PAGE} · `));
  assert.ok(o.answers.second.some(l => l.includes(SECOND)) && !o.answers.second.some(l => l.includes(FIRST)), 'the second draft is its own contribution');
  assert.ok(o.answers.first.includes(`date: ${instant}`) && o.answers.second.includes(`date: ${instant}`), 'both at the same instant');
  assert.notEqual(/^(\d+)\+1 /.exec(first)?.[1], /^(\d+)\+1 /.exec(second)?.[1], 'distinct archive entries');
});

void test('conversation-memory#acceptance-missing-original: the answer names the missing original, never the summary as a quotation', async () => {
  const o = await once();
  const page = o.answers.quote;
  assert.ok(page.some(l => /^\d+\+1 note: \[Original missing · surface primary · conversation [\w-]+ · before entry k-orphan\]$/.test(l)), `the gap identified: ${JSON.stringify(page)}`);
  assert.ok(page.some(l => l.includes('cannot be quoted')), 'said to be unquotable');
  assert.ok(!page.some(l => l.trim() === SUMMARY), 'the summary is never given as the quotation');
});
