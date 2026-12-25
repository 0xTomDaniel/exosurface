// #395 (owner ruling 2026-12-24, #386): when the sidebar's list and the title read the surfaces again, and what they take from
// BB's signals. Pinned at the rendered Exo tab: app.tsx in the SDK's app test runtime (test/app-render.ts). Stand-in: BB's rpc
// and realtime. A refused rename keeping its field open: test/rename.test.ts.
import { test, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { inOrder, renderedApp } from './app-render.ts';
import { required } from './required.ts';

const { kit, app, close } = await renderedApp();
const { act, fireEvent } = kit.testing;
const panel = required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel');
afterEach(() => { kit.testing.cleanup(); });
after(close);

interface Row { threadId: string; title: string; home: boolean }
const HOME: Row = { threadId: 'primary', title: 'Home', home: true };
const row = (threadId: string, title: string): Row => ({ threadId, title, home: false });

/** The Exo tab, just opened on Home with the surfaces Second and Third listed. */
async function opened() {
  const bb = { rows: [HOME, row('second', 'Second'), row('third', 'Third')] };
  // What BB answers to the next reads of the list, used up in order, before the rows as they are.
  const next: (() => Promise<{ threads: Row[] }>)[] = [], pages: unknown[] = [];
  let reads = 0;
  const view = kit.renderSlot(panel, { subPath: '' }, { rpc: {
    canonical_setup_status: () => Promise.resolve({ stage: 'bound' }),
    thread_list: () => { reads++; return next.shift()?.() ?? Promise.resolve({ threads: [...bb.rows] }); },
    thread_new: () => { bb.rows.push(row('made', 'New surface')); return Promise.resolve({ threadId: 'made' }); },
    exo_block: () => Promise.resolve({ working: false, said: '', words: '', messageId: null }),
    workspace: (input: unknown) => { pages.push(input); return Promise.resolve({ threadId: 'primary', ready: true, streaming: false, revision: 0, composition: { configured: false, surfaceId: null, candidateCount: 0, running: false, lastRun: null }, observer: null, delivery: { epoch: 'e', checkpoint: null, updates: [], preview: null } }); },
  } }), emit = inOrder(view);
  const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); });
  const sidebar = () => required(view.container.querySelector('nav[aria-label="Surfaces"]'), 'the sidebar');
  const alerts = (within: string) => [...view.container.querySelectorAll(`${within} [role="alert"]`)].map(a => a.textContent);
  await settle();
  return {
    bb, next, settle,
    reads: () => reads,
    /** The surfaces whose page was asked for; undefined is Home. */
    asked: () => pages.map(p => (p as { threadId?: string }).threadId),
    signal: async (channel: string, payload: unknown) => { await emit(channel, payload); await settle(); },
    press: async (name: string) => { fireEvent.click(required([...sidebar().querySelectorAll('button')].find(b => b.textContent === name), `button ${name}`)); await settle(); },
    listed: () => [...sidebar().querySelectorAll('li')].map(li => li.textContent),
    title: () => view.container.querySelector('main[aria-label="Exo"] h1')?.textContent,
    alerts: () => ({ sidebar: alerts('nav[aria-label="Surfaces"]'), surface: alerts('main[aria-label="Exo"]') }),
  };
}

void test('any naming or activity signal, malformed too, makes the sidebar read the list again, once and at once', async () => {
  const t = await opened();
  assert.equal(t.reads(), 2, 'the sidebar and the title, once each');
  for (const channel of ['surface-names', 'surface-activity']) for (const payload of [{ threadId: 'third', title: 'Third' }, { threadId: 'third' }, { title: 7 }, 'junk', null, undefined]) {
    const before = t.reads(), name = `Read ${String(before)}`;
    t.bb.rows = [HOME, row('second', name)];
    await t.signal(channel, payload);
    assert.deepEqual([t.reads() - before, t.listed()], [1, ['Home', name]], `${channel} ${JSON.stringify(payload)}`);
  }
});

void test('the title takes a name from the signal itself, for its own surface only and only a string; it reads the list once per surface', async () => {
  const t = await opened();
  await t.signal('surface-names', { threadId: 'primary', title: 'Not Home' });
  assert.equal(t.title(), 'Home');
  const before = t.reads();
  await t.press('Second');
  assert.deepEqual([t.title(), t.reads() - before], ['Second', 1]);
  // The list still says Second: the sidebar shows what it reads, the title what the signal says.
  await t.signal('surface-names', { threadId: 'second', title: 'Garden plan' });
  assert.deepEqual([t.title(), t.listed()], ['Garden plan', ['Home', 'Second', 'Third']]);
  for (const payload of [{ threadId: 'third', title: 'Weekend trip' }, { threadId: 'second', title: 7 }, { threadId: 'second' }, { title: 'No surface' }, null]) {
    await t.signal('surface-names', payload);
    assert.equal(t.title(), 'Garden plan', JSON.stringify(payload));
  }
  await t.signal('surface-activity', { threadId: 'second', title: 'Not a name' });
  assert.equal(t.title(), 'Garden plan');
  assert.equal(t.reads() - before, 8, 'one for the title, one for the sidebar at each of the seven signals');
});

void test('the title\'s failed read is silent; the sidebar\'s shows why and keeps its list until the next read', async () => {
  const t = await opened(), refuse = () => Promise.reject(new Error('BB is restarting'));
  t.next.push(refuse);
  await t.press('Second');
  assert.deepEqual([t.title(), t.alerts()], ['', { sidebar: [], surface: [] }]);
  t.next.push(refuse);
  await t.signal('surface-activity', { threadId: 'second' });
  assert.deepEqual([t.listed(), t.alerts()], [['Home', 'Second', 'Third'], { sidebar: ['Error: BB is restarting'], surface: [] }]);
  await t.signal('surface-activity', { threadId: 'second' });
  assert.deepEqual(t.alerts(), { sidebar: [], surface: [] });
});

void test('New surface opens the made surface before the list is read again', async () => {
  const t = await opened();
  let answer: () => void = () => undefined;
  const gate = new Promise<void>(r => { answer = r; });
  t.next.push(async () => { await gate; return { threads: [...t.bb.rows] }; });
  await t.press('New surface');
  assert.deepEqual([t.asked().at(-1), t.title(), t.listed()], ['made', 'New surface', ['Home', 'Second', 'Third']]);
  answer(); await t.settle();
  assert.deepEqual(t.listed(), ['Home', 'Second', 'Third', 'New surface']);
});
