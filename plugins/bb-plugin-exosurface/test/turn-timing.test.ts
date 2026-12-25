// #394 (owner ruling 2026-12-24, #386): when the Exo tab asks BB what Exo is doing, and what the Exo block and the input show
// around a send. Pinned at the rendered Exo tab: app.tsx in the SDK's app test runtime (test/app-render.ts) on a mocked
// setTimeout. Stand-in: BB's rpc, answering what each test sets. The page's own timing: test/page-timing.test.ts.
import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { renderedApp } from './app-render.ts';
import { required } from './required.ts';
import { delivery } from '../legacy/surface/src/delivery.ts';
import { validateSnapshot, type Snapshot } from '../legacy/surface/src/workspace.ts';

const { kit, app, close } = await renderedApp();
const { act, fireEvent } = kit.testing;
const panel = required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel');
mock.timers.enable({ apis: ['setTimeout'] });

const page = (surfaceId: string, title: string) => [
  { version: '1.0', createSurface: { surfaceId, catalogId: 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json' } },
  { version: '1.0', updateComponents: { surfaceId, components: [{ id: 'root', component: 'Text', text: `# ${title}` }] } },
  { version: '1.0', updateDataModel: { surfaceId, path: '/', value: {} } },
];
/** Pages "List" and "Trip", Trip in view. */
const DRAWN = validateSnapshot({ revision: 1, messages: [...page('list', 'List'), ...page('trip', 'Trip')], layout: { focus: 'trip' } });
const said = (text: string) => ({ working: false, said: text, words: '', messageId: text });
const works = (text: string, activity: string) => ({ working: true, said: text, words: '', activity, messageId: text });

type Answer = () => unknown;
/** The Exo tab, just opened on Home, with the clock at 0. `next`: BB's next answers, used up in order; then `usual`. */
async function opened(workspace: Snapshot | null = DRAWN) {
  let at = 0;
  const calls: { method: string; at: number; input: unknown }[] = [];
  const next: { block: Answer[]; send: Answer[] } = { block: [], send: [] };
  const called = (method: string, input: unknown) => { calls.push({ method, at, input }); };
  const rpc = {
    canonical_setup_status: () => Promise.resolve({ stage: 'bound' }),
    thread_list: () => Promise.resolve({ threads: [{ threadId: 'primary', title: 'Home', home: true }, { threadId: 'second', title: 'Second', home: false }] }),
    pending: () => Promise.resolve(null),
    workspace: (input: unknown) => Promise.resolve({ threadId: (input as { threadId?: string }).threadId ?? 'primary', ready: true, streaming: false, revision: workspace?.revision ?? 0,
      delivery: JSON.parse(JSON.stringify(delivery({ epoch: 'one', workspace, updates: [] }, null, null))) as unknown }),
    exo_block: async (input: unknown) => { called('exo_block', input); return await (next.block.shift() ?? (() => said('before')))(); },
    exo_send: async (input: unknown) => { called('exo_send', input); return await (next.send.shift() ?? (() => ({ sent: true })))(); },
  };
  const view = kit.renderSlot(panel, { subPath: '' }, { rpc });
  // Lets answers arrive and the screen draw, the clock standing still.
  const settle = () => act(async () => { for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r)); });
  const wait = async (ms: number) => { for (const end = at + ms; at < end;) { const step = Math.min(50, end - at); at += step; await act(async () => { mock.timers.tick(step); await Promise.resolve(); }); await settle(); } };
  const click = async (selector: string, name: string) => { fireEvent.click(required([...view.container.querySelectorAll(selector)].find(b => b.textContent.trim() === name), name)); await settle(); };
  const block = () => required(view.container.querySelector('section[aria-label="Exo"]'), 'the Exo block');
  const input = () => required(view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea'), 'the input');
  const text = (root: Element | null, selector: string) => root?.querySelector(selector)?.textContent ?? null;
  await settle();
  return {
    next, settle, wait,
    /** When BB was asked what Exo is doing, in ms since the tab opened. */
    asks: () => calls.filter(c => c.method === 'exo_block').map(c => c.at),
    inputs: (method: string) => calls.filter(c => c.method === method).map(c => c.input),
    send: async (message: string) => { fireEvent.change(input(), { target: { value: message } }); await click('form[aria-label="Message Exo"] button', 'Send'); },
    pick: (title: string) => click('nav[aria-label="Earlier in this conversation"] button', title),
    open: (title: string) => click('nav[aria-label="Surfaces"] li button', title),
    typed: () => input().value,
    /** The block's bubble, its one line of what Exo is doing, and its error. */
    block: () => [text(block(), '[data-exo-said]'), text(block(), '[role="status"]'), text(block(), '[role="alert"]')],
    refusal: () => text(input().form, '[role="alert"]'),
  };
}
/** Each send first asks BB once for the turn before it: a turn already over by then is not the send's (#416). */
const turnBefore: Answer = () => said('before');
/** An answer BB gives only when released. */
function held(answer: Answer) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>(r => { release = r; });
  return { answer: async () => { await gate; return answer(); }, release: () => { release(); } };
}
const refuse = (reason: string): Answer => () => { throw new Error(reason); };

afterEach(() => { kit.testing.cleanup(); });
after(() => { mock.timers.reset(); close(); });

void test('BB is asked again 1 s after an answer that Exo works and 4 s after any other; a failed one shows why and keeps the last pace', async () => {
  const t = await opened();
  assert.deepEqual([t.asks(), t.block()], [[0], ['before', null, null]]);
  t.next.block = [() => works('plan', 'Reading the plan'), refuse('BB is restarting'), () => works('plan', 'Drawing'), () => said('plan'), refuse('BB is away')];
  await t.wait(4000);
  assert.deepEqual([t.asks(), t.block()], [[0, 4000], ['plan', 'Reading the plan', null]]);
  await t.wait(1000);
  assert.deepEqual([t.asks(), t.block()], [[0, 4000, 5000], ['plan', 'Reading the plan', 'Error: BB is restarting']]);
  await t.wait(1000);
  assert.deepEqual([t.asks(), t.block()], [[0, 4000, 5000, 6000], ['plan', 'Drawing', null]]);
  await t.wait(1000);
  assert.deepEqual(t.block(), ['plan', null, null]);
  await t.wait(8000);
  assert.deepEqual(t.asks(), [0, 4000, 5000, 6000, 7000, 11000, 15000]);
});

void test('a send, once accepted, empties the input, shows the message with the first step and asks BB at once, then every 1 s even when that answer fails', async () => {
  const t = await opened(), taken = held(() => ({ sent: true })), answer = held(refuse('BB is restarting'));
  await t.wait(2000);
  t.next.send = [taken.answer]; t.next.block = [turnBefore, answer.answer, () => works('hello', 'Drawing')];
  await t.send('hello');
  assert.deepEqual([t.typed(), t.block(), t.asks()], ['hello', ['before', null, null], [0, 2000]], 'nothing changes before BB accepts');
  taken.release(); await t.settle();
  assert.deepEqual([t.typed(), t.block(), t.asks()], ['', ['hello', 'Reading your message', null], [0, 2000, 2000]]);
  answer.release(); await t.settle();
  assert.deepEqual(t.block(), ['hello', 'Reading your message', 'Error: BB is restarting']);
  await t.wait(950);
  assert.deepEqual(t.asks(), [0, 2000, 2000]);
  await t.wait(50);
  assert.deepEqual([t.asks(), t.block()], [[0, 2000, 2000, 3000], ['hello', 'Drawing', null]]);
});

void test('a refused send keeps the text, says why, and changes nothing in the block', async () => {
  const t = await opened();
  await t.wait(2000);
  t.next.send = [refuse('Exo is not here')];
  await t.send('hello');
  assert.deepEqual([t.typed(), t.refusal(), t.block(), t.asks()], ['hello', 'Error: Exo is not here', ['before', null, null], [0, 2000]]);
  await t.wait(2000);
  assert.deepEqual(t.asks(), [0, 2000, 4000], 'the clock was left alone');
  await t.send('hello');
  assert.deepEqual([t.typed(), t.refusal()], ['', null]);
});

void test('another page or surface in view empties the block until BB answers for it; an answer for the one left is dropped', async () => {
  const t = await opened(), trip = held(() => said('on trip')), list = held(() => works('on list', 'Drawing')), second = held(() => said('on second'));
  t.next.block = [trip.answer, list.answer, second.answer];
  await t.wait(4000);
  await t.pick('List');
  assert.deepEqual([t.block(), t.asks()], [[null, null, null], [0, 4000, 4000]]);
  trip.release(); await t.settle();
  assert.deepEqual(t.block(), [null, null, null]);
  list.release(); await t.settle();
  assert.deepEqual(t.block(), ['on list', 'Drawing', null]);
  await t.open('Second');
  assert.deepEqual(t.block(), [null, null, null]);
  second.release(); await t.settle();
  assert.deepEqual(t.block(), ['on second', null, null]);
  await t.wait(4000);
  assert.deepEqual(t.asks(), [0, 4000, 4000, 4000, 8000], 'nothing more is asked about the ones left');
  assert.deepEqual(t.inputs('exo_block'), [{ threadId: 'primary', page: 'trip' }, { threadId: 'primary', page: 'trip' }, { threadId: 'primary', page: 'list' }, { threadId: 'second', page: 'trip' }, { threadId: 'second', page: 'trip' }]);
});

void test('an answer on its way when the person sends is from before the send: it is dropped when it arrives', async () => {
  const t = await opened(), older = held(() => said('before'));
  t.next.block = [older.answer, turnBefore, () => works('hello', 'Drawing')];
  await t.wait(4000);
  await t.send('hello');
  assert.deepEqual([t.asks(), t.block()], [[0, 4000, 4000, 4000], ['hello', 'Drawing', null]]);
  older.release(); await t.settle();
  assert.deepEqual(t.block(), ['hello', 'Drawing', null]);
  await t.wait(5000);
  assert.deepEqual(t.asks(), [0, 4000, 4000, 4000, 5000, 9000], 'the newer answer\'s 1 s still counts, then one question at a time');
});

void test('the page in view is named to BB with each question and send, and left out when there is none', async () => {
  const drawn = await opened();
  await drawn.send('hello');
  assert.deepEqual([drawn.inputs('exo_block')[0], drawn.inputs('exo_send')], [{ threadId: 'primary', page: 'trip' }, [{ threadId: 'primary', text: 'hello', page: 'trip' }]]);
  kit.testing.cleanup();
  const empty = await opened(null);
  await empty.send('hello');
  assert.deepEqual([empty.inputs('exo_block')[0], empty.inputs('exo_send')], [{ threadId: 'primary' }, [{ threadId: 'primary', text: 'hello' }]]);
});
