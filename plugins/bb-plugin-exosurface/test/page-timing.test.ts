// #393 (owner ruling 2026-12-24, #386): when the Exo tab asks BB for the page in view, what it does with BB's pushes, and when it
// saves and sends. Pinned at the rendered Exo tab: app.tsx in the SDK's app test runtime (test/app-render.ts) on a mocked
// setTimeout. Stand-in: BB's rpc and realtime, answering the page state each test sets, a delivery made for the cursor asked.
import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { inOrder, renderedApp } from './app-render.ts';
import { required } from './required.ts';
import { delivery, type Delivery } from '../legacy/surface/src/delivery.ts';
import { applyDelta, validateSnapshot, type Delta, type Snapshot } from '../legacy/surface/src/workspace.ts';
import { z } from 'zod';

const { kit, app, close, browser } = await renderedApp();
const { act, fireEvent } = kit.testing;
const panel = required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel');
mock.timers.enable({ apis: ['setTimeout'] });

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
/** "Trip" has a Who field, 17 numbered fields and a Book button sending Who; "List" has an Item field. Trip is in view. */
const FIELDS = Array.from({ length: 17 }, (_, i) => `f${String(i + 1)}`);
const field = (id: string) => ({ id, component: 'TextField', label: id, value: { '@path': `/${id}` }, variant: 'shortText' });
const page = (surfaceId: string, fields: string[], more: object[] = []) => [
  { version: '1.0', createSurface: { surfaceId, catalogId: CATALOG } },
  { version: '1.0', updateComponents: { surfaceId, components: [{ id: 'root', component: 'Column', children: [...fields, ...(more.length ? ['book'] : [])] }, ...fields.map(field), ...more] } },
  { version: '1.0', updateDataModel: { surfaceId, path: '/', value: Object.fromEntries(fields.map(f => [f, 'as drawn'])) } },
];
const BOOK = [{ id: 'label', component: 'Text', text: 'Book' }, { id: 'book', component: 'Button', child: 'label', action: { event: { name: 'book', context: { who: { '@path': '/who' } } } } }];
const drawn = (revision = 1) => validateSnapshot({ revision, messages: [...page('list', ['item']), ...page('trip', ['who', ...FIELDS], BOOK)], layout: { focus: 'trip' } });
const PREVIEW = { toolCallId: 'draw-1', baseRevision: 1, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/who', value: 'being drawn' } }] };

interface State { threadId: string | null; ready: boolean; streaming: boolean; epoch: string; workspace: Snapshot | null; updates: Delta[]; preview: Delivery['preview'] }
type Answer = (input: unknown) => unknown;
const cursorAsked = z.object({ epoch: z.string(), revision: z.number() }).nullable();
const asked = z.object({ threadId: z.string().optional(), cursor: cursorAsked }).loose();

/** The Exo tab, just opened, with the clock at 0. `calls` holds each call BB got and when. */
async function opened(start: Partial<State> = {}) {
  const now: State = { threadId: 'primary', ready: true, streaming: false, epoch: 'one', workspace: drawn(), updates: [], preview: null, ...start };
  const envelope = (cursor: z.infer<typeof cursorAsked>, state = now) => ({ threadId: state.threadId, ready: state.ready, streaming: state.streaming, revision: state.workspace?.revision ?? 0, composition: { configured: false, surfaceId: null, candidateCount: 0, running: false, lastRun: null }, observer: null,
    // As the wire carries it: no undefined fields.
    delivery: JSON.parse(JSON.stringify(delivery({ epoch: state.epoch, workspace: state.workspace, updates: state.updates }, cursor, state.preview))) as Delivery });
  let at = 0;
  const calls: { method: string; at: number; input: unknown }[] = [];
  // What BB answers next, per method: one test's answers, used up in order, before the usual ones.
  const next: Record<string, Answer[]> = {};
  const usual: Record<string, Answer> = {
    canonical_setup_status: () => ({ stage: 'bound' }),
    thread_list: () => ({ threads: [{ threadId: 'primary', title: 'Home', home: true }, { threadId: 'second', title: 'Second', home: false }] }),
    exo_block: () => ({ working: false, said: '', words: '', messageId: null }),
    exo_send: () => ({ accepted: true }),
    pending: () => null,
    workspace: input => { const { threadId, cursor } = asked.parse(input); return { ...envelope(cursor), ...(threadId ? { threadId } : {}) }; },
    edit: () => ({ revision: now.workspace?.revision ?? 0 }),
    action: () => ({ accepted: true }),
  };
  const rpc = Object.fromEntries(Object.entries(usual).map(([method, answer]) => [method, async (input: unknown) => { calls.push({ method, at, input }); return await (next[method]?.shift() ?? answer)(input); }]));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
  browser.scrolls.length = 0;
  const view = kit.renderSlot(panel, { subPath: '' }, { rpc }), emit = inOrder(view);
  // Lets answers arrive and the screen draw, the clock standing still.
  const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); });
  const wait = async (ms: number) => { for (const end = at + ms; at < end;) { const step = Math.min(50, end - at); at += step; await act(async () => { mock.timers.tick(step); await Promise.resolve(); }); await settle(); } };
  const main = () => required(view.container.querySelector<HTMLElement>('main[aria-label="Exo"]'), 'the surface in view');
  const pageOf = (id: string) => required(main().querySelector<HTMLElement>(`section[data-surface="${id}"]`), `page ${id}`);
  const fieldOf = (id: string, name: string) => required([...pageOf(id).querySelectorAll<HTMLInputElement>('input')][id === 'list' ? 0 : ['who', ...FIELDS].indexOf(name)], `field ${name}`);
  await settle();
  return {
    now, envelope, next, settle, wait, view,
    calls: (method: string) => calls.filter(c => c.method === method),
    /** When the page was asked for, in ms since the tab opened. */
    asks: () => calls.filter(c => c.method === 'workspace').map(c => c.at),
    push: async (payload: unknown, channel = 'surface-main') => { await emit(channel, payload); await settle(); },
    type: async (id: string, name: string, value: string) => { fireEvent.input(fieldOf(id, name), { target: { value } }); await settle(); },
    typed: (id: string, name: string) => fieldOf(id, name).value,
    press: async (name: string) => { fireEvent.click(required([...main().querySelectorAll('button')].find(b => b.textContent.trim() === name), `button ${name}`)); await settle(); },
    open: async (title: string) => { fireEvent.click(required([...view.container.querySelectorAll('nav[aria-label="Surfaces"] li button')].find(b => b.textContent === title), `surface ${title}`)); await settle(); },
    send: async (text: string) => { fireEvent.change(view.getByRole('textbox', { name: 'Message' }), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); await settle(); },
    alerts: () => [...main().querySelectorAll('[role="alert"]')].map(a => a.textContent),
    busy: () => main().querySelector('p.exo-status')?.getAttribute('data-busy') === 'true',
    saving: () => main().textContent.includes('Saving your changes…'),
  };
}
/** An answer BB made when asked but gives only when released. */
function held(answer: Answer) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => { release = r; });
  return { answer: async (input: unknown) => { const made = answer(input); await gate; return made; }, release: () => { release(); } };
}
const refuse = (reason: string): Answer => () => { throw new Error(reason); };
/** Trip's Who field saved as `value`, as the next page state. */
const saved = (from: Snapshot, value: string) => applyDelta(from, { baseRevision: from.revision, revision: from.revision + 1, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/who', value } }] });
const editInput = z.object({ threadId: z.string(), revision: z.number(), surfaceId: z.string(), keep: z.boolean().optional(), updates: z.array(z.object({ path: z.string(), value: z.unknown() })) });
const edits = (t: { calls(method: string): { at: number; input: unknown }[] }) => t.calls('edit').map(c => ({ at: c.at, ...editInput.parse(c.input) }));

afterEach(() => { kit.testing.cleanup(); });
after(() => { mock.timers.reset(); close(); });

void test('the page is asked for on opening, then every 5 s in view and every 10 s hidden', async () => {
  const t = await opened();
  await t.wait(10000);
  assert.deepEqual(t.asks(), [0, 5000, 10000]);
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  await t.wait(25000); // the wait already running keeps its 5 s; the ones after it are 10 s
  assert.deepEqual(t.asks(), [0, 5000, 10000, 15000, 25000, 35000]);
  assert.deepEqual(asked.parse(t.calls('workspace')[1]?.input).cursor, { epoch: 'one', revision: 1 });
});

void test('a send asks at once and restarts the 5 s; asked for while an answer is awaited, the page is asked for again right after it', async () => {
  const t = await opened();
  await t.wait(2000);
  await t.send('hello');
  assert.deepEqual(t.asks(), [0, 2000]);
  const slow = held(() => t.envelope(null)); t.next['workspace'] = [slow.answer];
  await t.wait(5000);
  assert.deepEqual(t.asks(), [0, 2000, 7000]);
  await t.send('again');
  await t.wait(1000);
  assert.deepEqual(t.asks(), [0, 2000, 7000], 'one question at a time');
  slow.release(); await t.settle(); await t.wait(50);
  assert.deepEqual(t.asks(), [0, 2000, 7000, 8050]);
  await t.wait(5000);
  assert.deepEqual(t.asks(), [0, 2000, 7000, 8050, 13050]);
});

void test('a pushed state beats an older answer still on its way', async () => {
  const t = await opened(), slow = held(() => t.envelope(null));
  t.next['workspace'] = [slow.answer];
  await t.wait(5000);
  t.now.streaming = true;
  await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  assert.equal(t.busy(), true);
  slow.release(); await t.settle();
  assert.equal(t.busy(), true, 'the older answer said idle');
  t.now.streaming = false;
  await t.wait(5000);
  assert.equal(t.busy(), false, 'the next answer counts');
});

void test('a refused push shows its error and asks again at once; a refused answer shows its error and waits for the next turn', async () => {
  const t = await opened();
  await t.wait(1000);
  t.now.epoch = 'two';
  const slow = held(input => t.envelope(asked.parse(input).cursor)); t.next['workspace'] = [slow.answer];
  await t.push({ ...t.envelope(null), delivery: { epoch: 'two', updates: [], preview: null } });
  assert.deepEqual(t.alerts(), ['Error: Workspace epoch changed; checkpoint required']);
  assert.deepEqual(t.asks(), [0, 1000]);
  slow.release(); await t.settle();
  assert.deepEqual(t.alerts(), []);
  t.next['workspace'] = [() => ({ ...t.envelope(null), delivery: { epoch: 'three', updates: [], preview: null } }), refuse('BB is restarting')];
  await t.wait(5000);
  assert.deepEqual(t.alerts(), ['Error: Workspace epoch changed; checkpoint required']);
  assert.deepEqual(t.asks(), [0, 1000, 6000]);
  await t.wait(5000);
  assert.deepEqual(t.alerts(), ['Error: BB is restarting']);
  await t.wait(5000);
  assert.deepEqual(t.alerts(), []);
  assert.deepEqual(t.asks(), [0, 1000, 6000, 11000, 16000]);
});

void test('pushes and stream errors count for the surface in view only', async () => {
  const t = await opened();
  await t.push({ message: 'Home stream failed' }, 'surface-main-error');
  assert.deepEqual(t.alerts(), ['Home stream failed']);
  await t.open('Second');
  assert.equal(asked.parse(t.calls('workspace').at(-1)?.input).threadId, 'second');
  assert.deepEqual(t.alerts(), []);
  t.now.streaming = true;
  await t.push(t.envelope(null));
  await t.push({ ...t.envelope(null), threadId: 'third' }, 'surface-thread');
  await t.push({ threadId: 'third', message: 'not here' }, 'surface-thread-error');
  assert.deepEqual([t.busy(), t.alerts()], [false, []]);
  await t.push({ ...t.envelope(null), threadId: 'second' }, 'surface-thread');
  await t.push({ threadId: 'second' }, 'surface-thread-error');
  assert.deepEqual([t.busy(), t.alerts()], [true, ['Workspace stream failed']]);
});

void test('edits are saved after 900 ms with no change to the page, a delivery included, and kept until the page shows them', async () => {
  const t = await opened();
  await t.type('trip', 'who', 'Gra');
  await t.wait(800);
  await t.type('trip', 'who', 'Grace');
  await t.wait(800);
  await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  await t.wait(850);
  assert.deepEqual(edits(t), []);
  const slow = held(() => ({ revision: 2 })); t.next['edit'] = [slow.answer];
  await t.wait(50);
  assert.deepEqual(edits(t), [{ at: 2500, threadId: 'primary', revision: 1, surfaceId: 'trip', updates: [{ path: '/who', value: 'Grace' }] }]);
  assert.deepEqual(t.asks(), [0]);
  // One save at a time: an edit made meanwhile waits for it.
  await t.type('trip', 'f1', 'one');
  await t.wait(1500);
  assert.equal(edits(t).length, 1);
  t.now.workspace = saved(drawn(), 'Grace');
  const answer = held(() => t.envelope(null)); t.next['workspace'] = [answer.answer];
  slow.release(); await t.settle();
  assert.deepEqual(t.asks(), [0, 4000], 'a save asks for the page at once');
  assert.equal(t.typed('trip', 'who'), 'Grace');
  assert.equal(t.saving(), true);
  answer.release(); await t.settle();
  await t.wait(850);
  assert.equal(edits(t).length, 1);
  await t.wait(50);
  assert.deepEqual(edits(t)[1], { at: 4900, threadId: 'primary', revision: 2, surfaceId: 'trip', updates: [{ path: '/f1', value: 'one' }] });
});

void test('a save carries one page\'s edits, 16 at most; the rest follow', async () => {
  const t = await opened();
  for (const name of FIELDS) await t.type('trip', name, `${name} typed`);
  await t.type('list', 'item', 'milk');
  const from = required(t.now.workspace, 'the page');
  // The page takes what each save carries, as the owner does.
  const take: Answer = input => {
    const edit = editInput.parse(input), was = required(t.now.workspace, 'the page');
    t.now.workspace = applyDelta(was, { baseRevision: was.revision, revision: was.revision + 1, messages: edit.updates.map(u => ({ version: '1.0', updateDataModel: { surfaceId: edit.surfaceId, ...u } })) });
    return { revision: was.revision + 1 };
  };
  t.next['edit'] = [take, take, take];
  await t.wait(4000);
  assert.equal(from.revision, 1);
  assert.deepEqual(edits(t).map(e => [e.at, e.revision, e.surfaceId, e.updates.map(u => u.path)]), [
    [900, 1, 'trip', FIELDS.slice(0, 16).map(f => `/${f}`)],
    [1800, 2, 'trip', ['/f17']],
    [2700, 3, 'list', ['/item']],
  ]);
  assert.equal(t.saving(), false);
});

void test('a refused save says nothing, keeps the edit and is tried again; nothing is saved while Exo is busy', async () => {
  const t = await opened();
  const answer = held(() => t.envelope({ epoch: 'one', revision: 1 }));
  t.next['edit'] = [refuse('stale_revision')]; t.next['workspace'] = [answer.answer];
  await t.type('trip', 'who', 'Grace');
  await t.wait(900);
  assert.deepEqual([edits(t).length, t.alerts(), t.typed('trip', 'who'), t.saving()], [1, [], 'Grace', true]);
  assert.deepEqual(t.asks(), [0, 900]);
  answer.release(); await t.settle();
  t.now.streaming = true;
  await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  await t.wait(3000);
  assert.equal(edits(t).length, 1);
  t.now.streaming = false;
  await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  await t.wait(900);
  assert.deepEqual(edits(t).map(e => e.at), [900, 4800]);
});

void test('presses are ignored while Exo is busy, drawing or taking a press; an accepted one scrolls to the top, a refused one says why', async () => {
  const t = await opened();
  t.now.streaming = true; await t.push(t.envelope(null));
  await t.press('Book');
  t.now.streaming = false; t.now.preview = PREVIEW; await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  assert.equal(t.busy(), true);
  await t.press('Book');
  assert.equal(t.calls('action').length, 0);
  t.now.preview = null; await t.push(t.envelope({ epoch: 'one', revision: 1 }));
  const slow = held(() => null);
  t.next['action'] = [async input => { await slow.answer(input); throw new Error('Page action already pending or stale'); }];
  await t.press('Book');
  assert.equal(t.busy(), true);
  await t.press('Book');
  assert.equal(t.calls('action').length, 1, 'one press at a time');
  slow.release(); await t.settle();
  assert.deepEqual([t.busy(), t.alerts(), browser.scrolls.length], [false, ['Error: Page action already pending or stale'], 0]);
  await t.press('Book');
  assert.deepEqual([t.busy(), t.alerts(), browser.scrolls], [true, [], [{ top: 0, behavior: 'smooth' }]], 'busy until the turn it starts ends');
  const sent = z.object({ threadId: z.string(), revision: z.number(), event: z.object({ version: z.string(), action: z.object({ name: z.string(), surfaceId: z.string(), context: z.unknown() }) }), metadata: z.unknown() }).parse(t.calls('action')[1]?.input);
  assert.deepEqual(sent, { threadId: 'primary', revision: 1, event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', context: { who: 'as drawn' } } },
    metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG, 'urn:exosurface:catalog:exo-visual:v1'] } } } });
});

void test('Keep saves the page as kept and asks for the page at once; refused, it says why', async () => {
  const t = await opened();
  await t.wait(1000);
  await t.press('Keep');
  assert.deepEqual(edits(t), [{ at: 1000, threadId: 'primary', revision: 1, surfaceId: 'trip', updates: [], keep: true }]);
  assert.deepEqual(t.asks(), [0, 1000]);
  t.next['edit'] = [refuse('stale_revision')];
  await t.press('Keep');
  assert.deepEqual([t.asks(), t.alerts(), t.busy()], [[0, 1000], ['Error: stale_revision'], false]);
});
