// conversation-memory#acceptance-parent-knows-child, #acceptance-memory-navigation and #acceptance-missing-original at the
// seam "BB plugin turns through the Pi archive tools and rendered answer": what search, zoom and date returned to the model,
// and the answer page rendered from them. The conversation: test/memory-navigation.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run, AT, FIRST, SECOND, FIRST_PAGE, SECOND_PAGE, SUMMARY, type Observed } from './memory-navigation.ts';

let observed: Promise<Observed> | undefined;
/** One run for the three criteria: a failed run fails each, never starts another fixture. */
const once = () => (observed ??= run());
const instant = new Date(AT).toString();
/** The session-only page draws as Pi recorded them, the way OptChat archives a tool call (worked by hand from the fixture). */
const draw = (text: string) => `update_exosurface {"baseRevision":0,"snapshot":"- region \\"Trip\\" [ref=trip]:\\n  - text [ref=plan]: ${text}"}`;
/** The zoomed source line of an answer page: the archive entry's identity header as zoom returned it. */
const source = (lines: readonly string[]) => lines.find(l => /^\d+\+1 \[IMP \d{4}-\d{2}-\d{2}\] \w+: \[Original/.test(l)) ?? '';

void test('conversation-memory#acceptance-memory-navigation: search, zoom and date find the one session-only page-only original, before and after restart', async () => {
  const o = await once();
  for (const [when, tools] of [['before restart', o.tools.first], ['after restart', o.tools.again]] as const) {
    assert.match(tools.search ?? '', new RegExp(`^1 message contains "${FIRST}", newest first:\n\\d+ · `), `${when}: search finds exactly one matching contribution`);
    const [header = '', ...rest] = (tools.zoom ?? '').split('\n');
    assert.match(header, new RegExp(`^\\d+\\+1\\|\\[IMP ${new Date(AT).toISOString().slice(0, 10)}\\] tool: \\[Original · surface primary · conversation [\\w-]+ · entry so-draws#0 · page ${FIRST_PAGE} · ${new Date(AT).toISOString()}\\]$`), `${when}: zoom names the original`);
    assert.equal(rest.join('\n'), draw(FIRST), `${when}: zoom recovers the original text in full`);
    assert.equal(tools.date, instant, `${when}: date gives its original time`);
  }
  for (const page of [o.answers.first, o.answers.again]) {
    assert.ok(page.includes('matches: 1') && page.includes(`date: ${instant}`), `the answer reports where and when: ${JSON.stringify(page)}`);
    assert.match(source(page), new RegExp(`entry so-draws#0 · page ${FIRST_PAGE} · `));
  }
});

void test('conversation-memory#acceptance-parent-knows-child: contributions recorded at the same instant resolve to distinct entries and page versions', async () => {
  const o = await once();
  const first = (o.tools.first.zoom ?? '').split('\n'), second = (o.tools.second.zoom ?? '').split('\n');
  assert.match(first[0] ?? '', new RegExp(`· entry so-draws#0 · page ${FIRST_PAGE} · `));
  assert.match(second[0] ?? '', new RegExp(`· entry so-draws#1 · page ${SECOND_PAGE} · `));
  assert.equal(second.slice(1).join('\n'), draw(SECOND), 'the second draft is its own contribution');
  assert.ok(o.tools.first.date === instant && o.tools.second.date === instant, 'both at the same instant');
  assert.notEqual(/^(\d+)\+1/.exec(first[0] ?? '')?.[1], /^(\d+)\+1/.exec(second[0] ?? '')?.[1], 'distinct archive entries');
  assert.match(source(o.answers.second), new RegExp(`entry so-draws#1 · page ${SECOND_PAGE} · `), 'the rendered answer cites the second');
});

void test('conversation-memory#acceptance-missing-original: the answer names the missing original, never the summary as a quotation', async () => {
  const o = await once();
  const page = o.answers.quote;
  assert.ok(page.some(l => /^\d+\+1 \[IMP \d{4}-\d{2}-\d{2}\] note: \[Original missing · surface primary · conversation [\w-]+ · before entry k-orphan\]$/.test(l)), `the gap identified: ${JSON.stringify(page)}`);
  assert.ok(page.some(l => l.includes('cannot be quoted')), 'said to be unquotable');
  assert.ok(!page.some(l => l.includes(SUMMARY)), 'the summary is never given as the quotation');
});
