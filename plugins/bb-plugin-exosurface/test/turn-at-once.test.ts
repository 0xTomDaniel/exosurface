// #416 (spec pages-and-activity E4, E8, E9, F6): from an accepted send or press until its turn ends, the Exo block, the status line
// and the page show that Exo works on it. On the real path, looked at every 5 ms from the click (test/turn-at-once.ts); what BB may
// answer late, wrongly or not at all: test/turn-reports.test.ts.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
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

for (const held of [0, 1500]) void test(`pages-and-activity#acceptance-exo-block-latest: a send shows its message as working, nothing of the earlier turn, until its turn ends${held ? ', the first attach held 1.5 s' : ''}`, async () => {
  const text = `and the hedge, ${String(held)}`, act = { said: text, answer: text }, before = s.held;
  await s.again(held);
  const { seen, accepted } = await s.watch(act, () => { s.send(text); });
  assert.deepEqual(faults(seen, { ...act, press: false, accepted }), [], story(seen).join('\n'));
  assert.equal(s.held - before, held ? 1 : 0, 'attaches held');
});
