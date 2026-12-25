// #416 (spec pages-and-activity E4, E8, E9, F6): from an accepted send or press until its turn ends, the Exo block, the status line
// and the page show that Exo works on it. On the real path, looked at every 5 ms from the click (test/turn-at-once.ts); what BB may
// answer late, wrongly or not at all: test/turn-reports.test.ts.
import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { required } from './required.ts';
import { drawnSurface, faults, story } from './turn-at-once.ts';

const s = await drawnSurface();
after(() => s.end());

for (const held of [0, 1500]) void test(`pages-and-activity#acceptance-press-to-top: a press shows its label as working until its turn ends${held ? ', the first attach held 1.5 s' : ''}`, async () => {
  const act = { said: 'Book', answer: `Grace ${String(held)}` }, before = s.held;
  await s.again(held); s.type(act.answer);
  const { seen, accepted } = await s.watch(act, s.press);
  assert.deepEqual(faults(seen, { ...act, press: true, accepted }), [], story(seen).join('\n'));
  assert.equal(s.held - before, held ? 1 : 0, 'attaches held');
});

void test('pages-and-activity#acceptance-live-activity-ends: the same press again with the same answer, none of its pushes heard, shows as working until BB names its turn', async () => {
  const act = { said: 'Book', answer: 'Grace twice' }, deliver = required(s.f.realtime.deliver, 'the pushes');
  s.type(act.answer); await s.watch(act, s.press);
  const first = s.sample(), { messageId } = await s.f.rpc.exo_block({ threadId: 'primary' });
  s.f.realtime.deliver = () => { /* missed */ };
  const { seen, accepted } = await s.watch(act, s.press).finally(() => { s.f.realtime.deliver = deliver; });
  assert.deepEqual(faults(seen, { ...act, press: true, accepted }), [], story(seen).join('\n'));
  assert.deepEqual(s.sample(), first, 'reads as the turn before');
  assert.notEqual((await s.f.rpc.exo_block({ threadId: 'primary' })).messageId, messageId);
});

void test('pages-and-activity#acceptance-exo-block-latest: a send whose turn never starts ends after BB\'s limit and says so; the turn starting after all still shows', async () => {
  const text = 'hold: and the pond', before = s.sample(), deliver = required(s.f.provider.deliver, 'the provider'), { now } = Date;
  const alerts = () => [...s.view.container.querySelectorAll('main [role="alert"]')].map(a => a.textContent);
  s.f.provider.deliver = () => { /* taken, never started */ };
  s.send(text); await s.until('the message as working', () => { const { said, line, busy, page } = s.sample(); return said === text && !!line && busy && page === 'inert'; });
  const clock = mock.method(Date, 'now', () => now() + 31_000);
  try { await s.until('the message given up', () => s.sample().line === null); } finally { clock.mock.restore(); s.f.provider.deliver = deliver; }
  await s.until('the turn before', () => !!s.sample().words);
  assert.deepEqual([s.sample(), alerts()], [before, ['Exo has not started.']]);
  deliver('primary', text); await s.until('the late turn at work', () => { const { said, line, busy, page } = s.sample(); return said === text && !!line && busy && page === 'inert'; });
  assert.deepEqual(alerts(), []);
  s.f.release(s.f.setup.profile); await s.finished(text);
});

for (const held of [0, 1500]) void test(`pages-and-activity#acceptance-exo-block-latest: a send shows its message as working, nothing of the earlier turn, until its turn ends${held ? ', the first attach held 1.5 s' : ''}`, async () => {
  const text = `and the hedge, ${String(held)}`, act = { said: text, answer: text }, before = s.held;
  await s.again(held);
  const { seen, accepted } = await s.watch(act, () => { s.send(text); });
  assert.deepEqual(faults(seen, { ...act, press: false, accepted }), [], story(seen).join('\n'));
  assert.equal(s.held - before, held ? 1 : 0, 'attaches held');
});
