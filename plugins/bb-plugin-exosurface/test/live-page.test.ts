// #393 (owner ruling 2026-12-24, #386): when the page in view is saved and when a press counts, at the live page over the
// screen's host seam with the in-memory host (test/memory-host.ts): no React, no BB, no owner. The same rules through BB's
// adapter and its polling: test/page-timing.test.ts.
import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { memoryHost } from './memory-host.ts';
import { required } from './required.ts';
import { LivePage } from '../legacy/surface/src/live-page.ts';
import { exoWork } from '../legacy/surface/src/exo-work.ts';
import { validateSnapshot } from '../legacy/surface/src/workspace.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const NAMES = Array.from({ length: 18 }, (_, i) => `f${String(i + 1)}`);
const page = (surfaceId: string, names: string[]) => [
  { version: '1.0', createSurface: { surfaceId, catalogId: CATALOG } },
  { version: '1.0', updateComponents: { surfaceId, components: [{ id: 'root', component: 'Column', children: names }, ...names.map(id => ({ id, component: 'TextField', label: id, value: { '@path': `/${id}` }, variant: 'shortText' }))] } },
  { version: '1.0', updateDataModel: { surfaceId, path: '/', value: Object.fromEntries(names.map(n => [n, 'as drawn'])) } },
];
const PRESS = { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: '2026-12-25T00:00:00.000Z', context: {} };

const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const wait = async (ms: number) => { mock.timers.tick(ms); await settle(); };
/** A live page open on a surface with the pages "trip" (f1 to f18) and "list" (f1). */
async function opened() {
  const memory = memoryHost('primary', validateSnapshot({ revision: 1, messages: [...page('trip', NAMES), ...page('list', ['f1'])] }));
  let accepted = 0; const told: boolean[] = [];
  const live = new LivePage(memory.host, undefined, { changed: () => { told.push(live.now.busy); }, accepted: () => { accepted++; } });
  await settle();
  const data = (id: string) => required(live.now.view.processor.getSurfaces().get(id), `page ${id}`).dataModel;
  return { memory, live, told, accepted: () => accepted, type: (id: string, name: string, value: string) => { data(id).set(`/${name}`, value); }, shown: (id: string, name: string): unknown => data(id).get(`/${name}`),
    /** Each save the host got: its revision, page and fields. */
    saves: () => memory.calls.flatMap(c => c.act === 'edit' ? [[c.revision, c.surfaceId, c.updates.map(u => u.path.slice(1))]] : []) };
}
before(() => { mock.timers.enable({ apis: ['setTimeout'] }); });
after(() => { mock.timers.reset(); });

void test('edits wait for 900 ms without a change, a delivery included, then go one page and 16 at most at a time', async () => {
  const t = await opened();
  for (const name of NAMES) t.type('trip', name, 'typed');
  t.type('list', 'f1', 'milk');
  await wait(899);
  t.memory.push();
  await wait(899);
  assert.deepEqual(t.saves(), []);
  await wait(1); await wait(900); await wait(900); await wait(900);
  assert.deepEqual(t.saves(), [[1, 'trip', NAMES.slice(0, 16)], [2, 'trip', ['f17', 'f18']], [3, 'list', ['f1']]]);
  assert.equal(t.live.now.view.drafts.edits.size, 0);
});

void test('one save at a time; an edit stays in the page until the host shows it, a refused save saying nothing and tried again', async () => {
  const t = await opened(), release = t.memory.hold();
  t.memory.refuse('stale_revision');
  t.type('trip', 'f1', 'Grace');
  await wait(900);
  t.type('trip', 'f2', 'Ada');
  await wait(5000);
  assert.deepEqual(t.saves(), [[1, 'trip', ['f1']]]);
  release(); await settle();
  assert.deepEqual([t.memory.refreshes, t.live.now.error, t.shown('trip', 'f1'), t.live.now.view.drafts.edits.size], [1, '', 'Grace', 2]);
  await wait(900);
  assert.deepEqual(t.saves()[1], [1, 'trip', ['f1', 'f2']]);
  assert.deepEqual([t.shown('trip', 'f1'), t.shown('trip', 'f2'), t.live.now.view.drafts.edits.size], ['Grace', 'Ada', 0]);
});

void test('while Exo is busy or drawing, presses are ignored and nothing is saved', async () => {
  const t = await opened(), { state } = t.memory;
  t.type('trip', 'f1', 'Grace');
  state.streaming = true; t.memory.push();
  await t.live.press(PRESS); await t.live.keep('trip'); await wait(5000);
  state.streaming = false; state.preview = { toolCallId: 'draw', baseRevision: 1, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/f2', value: 'being drawn' } }] }; t.memory.push();
  assert.equal(t.live.now.busy, true);
  await t.live.press(PRESS); await wait(5000);
  assert.deepEqual(t.memory.calls, []);
  state.preview = null; t.memory.push();
  assert.equal(t.live.now.busy, false);
  await wait(900);
  assert.deepEqual(t.saves(), [[1, 'trip', ['f1']]]);
});

void test('one press at a time on the revision shown; a refusal is told in the host\'s words until the next act', async () => {
  const t = await opened(), release = t.memory.hold();
  t.memory.refuse('Exo is not here');
  const first = t.live.press(PRESS);
  assert.equal(t.live.now.busy, true);
  await t.live.press(PRESS);
  release(); await first;
  assert.deepEqual([t.memory.calls.length, t.live.now.error, t.live.now.busy, t.accepted()], [1, 'Error: Exo is not here', false, 0]);
  await t.live.press(PRESS);
  assert.deepEqual([t.memory.calls[1], t.live.now.error, t.accepted()], [{ act: 'press', revision: 1, action: PRESS }, '', 1]);
  t.memory.ends(''); await settle();
  await t.live.keep('list'); await settle();
  assert.deepEqual([t.memory.refreshes, t.live.now.view.committed?.kept], [2, ['list']], 'the page asked for as the press\'s turn ended, and after Keep');
});

void test('a failure to follow is told until the next state; once closed nothing is saved or heard', async () => {
  const t = await opened();
  t.memory.fail('stream lost');
  assert.equal(t.live.now.error, 'stream lost');
  t.memory.push();
  assert.equal(t.live.now.error, '');
  t.type('trip', 'f1', 'Grace');
  const release = t.memory.hold(), pressed = t.live.press(PRESS);
  t.live.close();
  release(); await pressed;
  await wait(5000);
  assert.deepEqual([t.memory.calls.map(c => c.act), t.memory.followed], [['press'], 0]);
});

// #416 (pages-and-activity#acceptance-press-to-top): an accepted press carries the working state itself, until its turn ends. What the
// Exo block says of it meanwhile: test/turn-reports.test.ts.

void test('pages-and-activity#acceptance-press-to-top: an accepted press keeps the page busy until the turn it started ends', async () => {
  const t = await opened(); t.memory.waits = true;
  t.memory.starts('hello'); t.memory.ends('Hello Ada.');
  await t.live.press(PRESS); await settle();
  assert.equal(t.live.now.busy, true, 'before the turn starts');
  t.memory.push(); t.memory.does({});
  assert.equal(t.live.now.busy, true, 'the host still shows the earlier turn');
  t.memory.starts('book');
  assert.equal(t.live.now.busy, true);
  t.memory.ends('Booked.'); await settle();
  assert.equal(t.live.now.busy, false);
});

void test('pages-and-activity#acceptance-live-activity-ends: when what Exo did just before the press is told only after the press\'s turn has ended, the page takes the next press at once', async () => {
  const t = await opened(), release = t.memory.late();
  await t.live.press(PRESS); t.memory.ends('Booked.'); await settle();
  assert.equal(t.live.now.busy, true, 'whose turn has ended is not known yet');
  release(); await settle();
  assert.equal(t.live.now.busy, false);
});

void test('pages-and-activity#acceptance-live-activity-ends: a message with the words of the page\'s earlier turn, sent before the press before it started, keeps the page busy past the press\'s end, until its own', async () => {
  const t = await opened(); t.memory.waits = true;
  t.memory.starts('hello'); t.memory.ends('Hello Ada.');
  await t.live.press(PRESS); await settle();
  // As the input sends it (exo-turn.tsx).
  await exoWork(t.memory.host, 'primary').take('hello', async () => { await t.memory.host.send('primary', 'hello'); return true; }, true); await settle();
  // The press's turn changes another page only: this page's latest turn is still the old "hello".
  t.memory.does({ working: true, words: '', messageId: 'press' }); await settle();
  t.memory.does({ working: false, words: 'Hello Ada.' }); await settle();
  assert.equal(t.live.now.busy, true, 'the press has ended, the message has not started');
  t.memory.starts('hello'); t.memory.ends('Hello again.'); await settle();
  assert.equal(t.live.now.busy, false);
});

void test('pages-and-activity#acceptance-press-to-top: each host update tells the screen once, with the new state; a turn told idle for 30 s without the press\'s own ends it, a newer turn still makes the page busy', async () => {
  const t = await opened(), { live: screen, told } = t; t.memory.waits = true; told.length = 0;
  t.memory.state.streaming = true; t.memory.push();
  assert.deepEqual(told.splice(0), [true], 'the pages say Exo works');
  t.memory.state.streaming = false; t.memory.push();
  assert.deepEqual(told.splice(0), [false]);
  await screen.press(PRESS); t.memory.starts('book'); t.memory.ends('Booked.'); await settle(); told.length = 0;
  t.memory.starts('hello');
  assert.deepEqual(told.splice(0), [true], 'the turn told');
  t.memory.does({ activity: 'Planning the trip' });
  assert.deepEqual(told.splice(0), [], 'the page reads the same while Exo works on');
  t.memory.ends('Hello Ada.');
  assert.deepEqual(told.splice(0), [false]);
  await screen.press(PRESS); await settle();
  await wait(29999);
  assert.equal(screen.now.busy, true);
  await wait(1);
  assert.equal(screen.now.busy, false);
  t.memory.starts('book');
  assert.equal(screen.now.busy, true);
});
