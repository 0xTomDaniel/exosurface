// #416 (spec pages-and-activity E4, E8, E9, F6): what the Exo tab shows of an accepted send or press for what BB may answer meanwhile:
// late, of the turn before, of a turn too short to be seen, refused, of a turn that never starts or starts late. At the rendered Exo
// tab: app.tsx in the SDK's app test runtime (test/app-render.ts) on a mocked clock. Stand-in: BB's rpc and realtime. The same on the real path: test/turn-at-once.test.ts.
import { test, after, afterEach, mock } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { inOrder, renderedApp } from './app-render.ts';
import { required } from './required.ts';
import { delivery } from '../legacy/surface/src/delivery.ts';
import { validateSnapshot } from '../legacy/surface/src/workspace.ts';

const { kit, app, close } = await renderedApp();
const { act, fireEvent } = kit.testing;
const panel = required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel');
const card = required(app.messageDirectives.find(d => d.id === 'exo-surface'), 'the surface card');
mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.parse('2026-12-25T10:00:00Z') });
afterEach(() => { kit.testing.cleanup(); });
after(() => { mock.timers.reset(); close(); });

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const trip = (label = 'Book', revision = 1) => validateSnapshot({ revision, messages: [
  { version: '1.0', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
  { version: '1.0', updateComponents: { surfaceId: 'trip', components: [{ id: 'root', component: 'Column', children: ['book'] }, { id: 'label', component: 'Text', text: label }, { id: 'book', component: 'Button', child: 'label', action: { event: { name: 'book', context: {} } } }] } },
  { version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/', value: {} } }] });
interface Turn { working: boolean; said: string; words: string; activity?: string; messageId: string | null }
const HELLO: Turn = { working: false, said: 'hello', words: 'Hello Ada.', messageId: 'm1' };
type Answer = () => unknown;
/** An answer BB makes when asked, but gives only when released. */
function held(answer: Answer) {
  let release: () => void = () => undefined; const gate = new Promise<void>(r => { release = r; });
  return { answer: async () => { const made = answer(); await gate; return made; }, release: () => { release(); } };
}
const refuse = (reason: string): Answer => () => { throw new Error(reason); };

/** The Exo tab, open on Home with the page "trip" (Book) in view; Exo has answered "hello". */
async function opened(first: Turn = HELLO) {
  const bb = { turn: first, streaming: false, second: { working: false, said: 'other', words: 'Other words.', messageId: 'x1' } as Turn };
  // What BB answers next, per method, used up in order, before the usual.
  const next: Record<string, Answer[]> = {};
  const threadOf = (input: unknown) => z.object({ threadId: z.string().optional() }).loose().parse(input).threadId ?? 'primary';
  const page = (threadId: string) => ({ threadId, ready: true, streaming: threadId === 'primary' && bb.streaming, revision: 1, composition: { configured: false, surfaceId: null, candidateCount: 0, running: false, lastRun: null }, observer: null,
    delivery: JSON.parse(JSON.stringify(delivery({ epoch: threadId, workspace: trip(), updates: [] }, null, null))) as unknown });
  const usual: Record<string, (input: unknown) => unknown> = {
    canonical_setup_status: () => ({ stage: 'bound' }),
    thread_list: () => ({ threads: [{ threadId: 'primary', title: 'Home', home: true }, { threadId: 'second', title: 'Second', home: false }] }),
    exo_block: input => threadOf(input) === 'primary' ? bb.turn : bb.second,
    exo_send: () => ({ sent: true }), action: () => ({ accepted: true }), pending: () => null,
    surfaceAt: () => ({ surface: 'trip', revision: 0, title: 'Trip', at: '2026-12-25T09:00:00Z', action: 'drew', current: false, onStage: false, panel: 'surface', snapshot: trip('Book again') }),
    workspace: input => page(threadOf(input)),
  };
  const rpc = Object.fromEntries(Object.entries(usual).map(([method, answer]) => [method, async (input: unknown) => await (next[method]?.shift() ?? answer)(input)]));
  const view = kit.renderSlot(panel, { subPath: '' }, { rpc }), emit = inOrder(view);
  const settle = () => act(async () => { for (let i = 0; i < 8; i++) await new Promise(r => setImmediate(r)); });
  const wait = async (ms: number) => { for (let left = ms; left > 0; left -= 500) { await act(async () => { mock.timers.tick(Math.min(500, left)); await Promise.resolve(); }); await settle(); } };
  const main = () => required(view.container.querySelector('main[aria-label="Exo"]'), 'the surface in view');
  const click = async (within: Element, selector: string, name: string) => { fireEvent.click(required([...within.querySelectorAll(selector)].find(b => b.textContent.trim() === name), name)); await settle(); };
  await settle();
  return {
    bb, next, settle, wait,
    push: async () => { await emit('surface-main', page('primary')); await settle(); },
    press: (name = 'Book') => click(main(), 'section[data-surface="trip"] button', name),
    send: async (text: string) => { fireEvent.change(view.getByRole('textbox', { name: 'Message' }), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); await settle(); },
    open: (title: string) => click(view.container, 'nav[aria-label="Surfaces"] li button', title),
    /** Opens the page's earlier version from its card in the chat. */
    earlier: async () => {
      const chat = kit.renderSlot(card, { attributes: { surface: 'trip', revision: '0', action: 'drew' }, source: '', message: { id: 'card', threadId: 'primary', turnId: null, projectId: null }, openWorkspaceFile: null }, { rpc });
      await settle(); await click(chat.container, 'button', required(chat.container.querySelector('button')?.textContent.trim(), 'the card')); chat.unmount();
    },
    typed: () => view.container.querySelector('textarea')?.value,
    alerts: () => [...main().querySelectorAll('[role="alert"]')].map(a => a.textContent),
    /** The screen in one line: the bubble, then "working" when every part says so, "done" with the words when none does, else what each says. */
    shows: () => {
      const block = required(main().querySelector('section[aria-label="Exo"]'), 'the Exo block'), line = block.querySelector('[role="status"]')?.textContent, said = block.querySelector('[data-exo-said]')?.textContent ?? '';
      const words = main().querySelector('[data-exo-remark]')?.textContent ?? '', busy = main().querySelector('p.exo-status')?.getAttribute('data-busy') === 'true';
      const inert = [main().querySelector('section[data-surface="trip"]'), main().querySelector('nav.exo-shelf')].flatMap(e => e ? [!!e.closest('[inert]')] : []);
      if (line && !words && busy && inert.every(Boolean)) return `${said}: working, ${line}`;
      if (!line && !busy && !inert.some(Boolean)) return `${said}: done, ${words}`;
      return `${said}: MIXED line ${String(line)}, words ${words}, busy ${String(busy)}, inert ${inert.join()}`;
    },
  };
}
const BEFORE = 'hello: done, Hello Ada.', FIRST = 'Reading your message', LOST = ['Exo has not started.'];

void test('pages-and-activity#acceptance-press-to-top: an answer BB made before the press, or of a turn already over by then, neither ends nor replaces it', async () => {
  const t = await opened(), late = held(() => HELLO);
  // The poll is on its way when the person presses; since the last answer, a turn begun elsewhere has come and gone (m2).
  t.next['exo_block'] = [late.answer]; await t.wait(4000);
  t.bb.turn = { working: false, said: 'from the chat', words: 'Chat words.', messageId: 'm2' };
  await t.press();
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  late.release(); await t.settle();
  assert.equal(t.shows(), `Book: working, ${FIRST}`, 'the late answer');
  await t.wait(8000); await t.push();
  assert.equal(t.shows(), `Book: working, ${FIRST}`, 'the turn before it, told again');
  t.bb.turn = { working: true, said: 'Book', words: '', activity: 'Planning the trip', messageId: 'm3' }; await t.wait(4000);
  assert.equal(t.shows(), 'Book: working, Planning the trip');
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm3' }; await t.wait(1000);
  assert.equal(t.shows(), 'Book: done, Booked.');
});

void test('pages-and-activity#acceptance-live-activity-ends: a turn too short for BB\'s answers to show it working ends the state with its result, also when it reads the same as the turn before', async () => {
  const t = await opened();
  await t.press(); await t.wait(1000);
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm2' }; await t.wait(4000);
  assert.equal(t.shows(), 'Book: done, Booked.');
  // The same button with the same answer, and nothing pushed: only the message's id tells the turns apart.
  await t.press(); await t.wait(4000);
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  t.bb.turn = { ...t.bb.turn, messageId: 'm3' }; await t.wait(4000);
  assert.equal(t.shows(), 'Book: done, Booked.');
  // The pages told of it: Exo at work and done again between two answers on the turn. Never a look back at the turn before.
  await t.send('and Sunday'); t.bb.streaming = true; await t.push();
  assert.equal(t.shows(), `and Sunday: working, ${FIRST}`);
  t.bb.streaming = false; t.bb.turn = { working: false, said: 'and Sunday', words: 'Sunday too.', messageId: 'm4' }; await t.push();
  assert.equal(t.shows(), 'and Sunday: done, Sunday too.');
});

void test('pages-and-activity#acceptance-live-activity-ends: the question asked just before an act, answered only after the act\'s turn ended or not at all, neither gives the act up nor keeps it', async () => {
  const t = await opened(), late = held(() => HELLO);
  t.next['exo_block'] = [late.answer]; t.next['exo_send'] = [() => { t.bb.turn = { ...HELLO, working: true, said: 'and Sunday', words: '' }; return { sent: true }; }];
  await t.send('and Sunday');
  t.bb.turn = { working: false, said: 'and Sunday', words: 'Sunday too.', messageId: 'm2' }; await t.wait(1000);
  assert.deepEqual([t.shows(), t.alerts()], [`and Sunday: working, ${FIRST}`, []]);
  late.release(); await t.settle();
  assert.equal(t.shows(), 'and Sunday: done, Sunday too.');
  t.next['exo_block'] = [refuse('BB is restarting')];
  await t.press(); await t.wait(1000);
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm3' }; await t.wait(4000);
  assert.deepEqual([t.shows(), t.alerts()], ['Book: done, Booked.', []]);
});

void test('pages-and-activity#acceptance-press-to-top: the first press on a fresh Home, whose latest message is the set-up one, waits for its own turn', async () => {
  const fresh: Turn = { working: false, said: '', words: '', messageId: 'set-up' }, t = await opened(fresh);
  assert.equal(t.shows(), ': done, ');
  await t.press(); await t.wait(5000);
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm1' }; await t.wait(4000);
  assert.equal(t.shows(), 'Book: done, Booked.');
});

void test('pages-and-activity#acceptance-press-to-top: a refused press leaves the screen as it was, with the reason; so does a refused send, the message kept in the input', async () => {
  const t = await opened();
  t.next['action'] = [refuse('Page action already pending or stale')]; t.next['exo_send'] = [refuse('Exo is not here')];
  await t.press();
  assert.deepEqual([t.shows(), t.alerts()], [BEFORE, ['Error: Page action already pending or stale']]);
  await t.send('plan the week');
  assert.deepEqual([t.shows(), t.typed(), t.alerts().at(-1)], [BEFORE, 'plan the week', 'Error: Exo is not here']);
});

void test('pages-and-activity#acceptance-press-to-top: a press whose turn never starts ends after 30 s of Exo idle, compacting not counted, and says so; a later start still shows', async () => {
  const t = await opened();
  await t.press(); await t.wait(20000);
  t.bb.turn = { ...HELLO, working: true, activity: 'Compacting' }; await t.wait(24000);
  assert.equal(t.shows(), 'Book: working, Compacting');
  t.bb.turn = HELLO; await t.wait(5000);
  assert.equal(t.shows(), `Book: working, ${FIRST}`, 'about 25 s idle');
  await t.wait(10000);
  assert.deepEqual([t.shows(), t.alerts()], [BEFORE, LOST]);
  // BB may still hold the press as pending when the screen has given it up: the next one is refused, and no new state starts.
  t.next['action'] = [refuse('Page action already pending or stale')]; await t.press();
  assert.deepEqual([t.shows(), new Set(t.alerts())], [BEFORE, new Set(['Error: Page action already pending or stale', ...LOST])]);
  t.bb.turn = { working: true, said: 'Book', words: '', activity: 'Planning the trip', messageId: 'm2' }; await t.wait(4000);
  assert.deepEqual([t.shows(), t.alerts()], ['Book: working, Planning the trip', []]);
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm2' }; await t.wait(1000);
  assert.equal(t.shows(), 'Book: done, Booked.');
});

void test('pages-and-activity#acceptance-exo-block-latest: a send BB says waits no longer, its turn not started, ends then and says so; a later start still shows', async () => {
  const t = await opened(), waits: Turn = { working: true, said: 'plan the week', words: '', activity: FIRST, messageId: 'm1' };
  t.next['exo_send'] = [() => { t.bb.turn = waits; return { sent: true }; }];
  await t.send('plan the week'); await t.wait(29000);
  assert.equal(t.shows(), `plan the week: working, ${FIRST}`);
  t.bb.turn = HELLO; await t.wait(1000);
  assert.deepEqual([t.shows(), t.alerts()], [BEFORE, LOST]);
  t.bb.turn = { ...waits, messageId: 'm2' }; await t.wait(4000);
  assert.deepEqual([t.shows(), t.alerts()], [`plan the week: working, ${FIRST}`, []]);
});

void test('pages-and-activity#acceptance-exo-block-latest: another surface never shows the act, and coming back shows it as before; a newer act takes over, the older one\'s end not its own', async () => {
  const t = await opened();
  await t.press(); await t.open('Second');
  assert.equal(t.shows(), 'other: done, Other words.');
  await t.wait(60000); await t.open('Home');
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  // BB says the message waits, also while it works on the press, and no longer once that turn has ended.
  const waits: Turn = { working: true, said: 'and Sunday', words: '', messageId: 'm1' };
  t.next['exo_send'] = [() => { t.bb.turn = waits; return { sent: true }; }];
  await t.send('and Sunday');
  assert.equal(t.shows(), `and Sunday: working, ${FIRST}`);
  t.bb.turn = { ...waits, messageId: 'm2' }; await t.wait(4000);
  t.bb.turn = { working: false, said: 'Book', words: 'Booked.', messageId: 'm2' }; await t.wait(4000);
  assert.equal(t.shows(), `and Sunday: working, ${FIRST}`, 'the press has ended, the message has not started');
  t.bb.turn = { working: false, said: 'and Sunday', words: 'Sunday too.', messageId: 'm3' }; await t.wait(4000);
  assert.equal(t.shows(), 'and Sunday: done, Sunday too.');
});

// What the page server said of these on the real path: the press's end with the words of the page's turn before it.
for (const pressStarts of [true, false]) void test(`pages-and-activity#acceptance-exo-block-latest: a message sent before the press before it started is working until its own turn ends, the press ${pressStarts ? 'told with older words' : 'never started'}`, async () => {
  const t = await opened(), waits: Turn = { working: true, said: 'and Sunday', words: '', messageId: 'm1' };
  await t.press(); t.next['exo_send'] = [() => { t.bb.turn = waits; return { sent: true }; }]; await t.send('and Sunday'); await t.wait(1000);
  if (pressStarts) for (const turn of [{ ...waits, messageId: 'm2' }, { ...HELLO, messageId: 'm2' }]) {
    t.bb.turn = turn; await t.wait(5000);
    assert.deepEqual([t.shows(), t.alerts()], [`and Sunday: working, ${FIRST}`, []]);
  }
  t.bb.turn = { ...waits, messageId: 'm3' }; await t.wait(4000);
  assert.equal(t.shows(), `and Sunday: working, ${FIRST}`);
  t.bb.turn = { working: false, said: 'and Sunday', words: 'Sunday too.', messageId: 'm3' }; await t.wait(1000);
  assert.deepEqual([t.shows(), t.alerts()], ['and Sunday: done, Sunday too.', []]);
});

void test('pages-and-activity#acceptance-press-to-top: a press given up after coming back to its surface frees the page as the block says so', async () => {
  const t = await opened();
  await t.press(); await t.open('Second');
  // Compacting as the person comes back, so that the 30 s end between two answers on the pages.
  t.bb.turn = { ...HELLO, working: true }; await t.open('Home'); t.bb.turn = HELLO;
  assert.equal(t.shows(), `Book: working, ${FIRST}`);
  for (let ms = 0; ms < 40000 && !t.alerts().length; ms += 500) await t.wait(500);
  assert.deepEqual([t.shows(), t.alerts()], [BEFORE, LOST]);
});

void test('pages-and-activity#acceptance-press-to-top: a press on an earlier version of the page shows as working in the same way; refused, the version stays with the reason', async () => {
  const t = await opened();
  await t.earlier();
  t.next['action'] = [refuse('Unknown bring-back version')];
  await t.press('Book again');
  assert.deepEqual([t.shows(), t.alerts()], [BEFORE, ['Error: Unknown bring-back version']]);
  await t.press('Book again');
  assert.equal(t.shows(), `Book again: working, ${FIRST}`);
  await t.wait(5000);
  assert.equal(t.shows(), `Book again: working, ${FIRST}`);
  t.bb.turn = { working: false, said: 'Book again', words: 'Back and booked.', messageId: 'm2' }; await t.wait(4000);
  assert.equal(t.shows(), 'Book again: done, Back and booked.');
});
