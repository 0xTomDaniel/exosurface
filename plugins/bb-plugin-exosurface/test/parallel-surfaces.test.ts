// #70 (spec pages-and-activity S6, S9, F5): Exo works on several surfaces at once and never switches the surface in view.
// The app (app.tsx) is rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run on server.ts, a send
// goes through the mock BB to host.ts and the release owner on the real Pi CLI (test/mock-bb.ts). Fake: BB's host, OptChat,
// the model ("hold:" answers only once the test releases it; "together" answers only while another surface's turn runs too, else "ALONE").
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { exoReply, inOrder, renderedApp } from './app-render.ts';

const f = await liveFixture();
const ownerProcess = await owner(f);
const host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
const started = await host.start('primary');
assert.equal(started.error, undefined, JSON.stringify(started));
assert.ok(started.result?.providerThreadId, 'the bridge gives Home a provider thread');
const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
// The plugin's page streams run as in BB; what they publish reaches the rendered app's realtime subscriptions.
const published: { channel: string; threadId: string | null; at: number }[] = [];
const emit = inOrder(view);
f.realtime.deliver = (channel, payload) => { published.push({ channel, threadId: (payload as any)?.threadId ?? null, at: inView.length }); void emit(channel, payload); };
const stopStreams = f.streams();
// The surface in view, as the sidebar marks it, sampled every 20 ms for the whole file.
const inView: string[] = [];
const sampler = setInterval(() => { inView.push(current().join('|')); }, 20);
after(async () => {
  clearInterval(sampler); stopStreams(); view.unmount(); close();
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  await new Promise(r => setTimeout(r, 1000));
  rmSync(f.root, { recursive: true, force: true });
});

const nav = () => view.container.querySelector<HTMLElement>('nav[aria-label="Surfaces"]'), sidebar = () => required(nav(), 'the sidebar');
const current = () => [...(nav()?.querySelectorAll('button[aria-current="page"]') ?? [])].map(b => b.textContent ?? '');
const open = (title: string) => fireEvent.click(required([...sidebar().querySelectorAll('li button')].find(b => b.textContent === title), "Expected [...sidebar().querySelectorAll('li button')].find(b => b.textConten... to be non-null"));
// Exo's words in the surface's Exo block (since #79 the block opens with the person's message as a bubble above them).
const block = () => exoReply(view.container);
const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
const pageText = () => view.container.textContent;
const until = waiter(() => `in view: ${current()}; page: ${pageText()}`);
async function send(text: string) {
  await until('the input to take a message', () => !!input() && !required(input(), "Expected input() to be non-null").disabled);
  fireEvent.change(required(input(), "Expected input() to be non-null"), { target: { value: text } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
}
const ended = (threadId: string, reply: string) => host.turn(threadId).replies.includes(reply) && !!host.turn(threadId).end;
let surface = '', profile = '';

void test('send on Home, open another surface before Exo finishes, Home\'s turn ends: the other surface stays in view', async t => {
  await until('Home in view', () => current().join() === 'Home');
  t.after(() => { f.release(f.setup.profile); }); // however this test ends, Exo's held turn does too
  await send('hold: plan the week');
  await until('Home\'s block to say Exo is working', () => block()?.textContent === 'Reading your message');
  fireEvent.click(required([...sidebar().querySelectorAll('button')].find(b => b.textContent === 'New surface'), "Expected [...sidebar().querySelectorAll('button')].find(b => b.textContent =... to be non-null"));
  await until('the new surface in view', () => current().join() === 'New surface');
  const opened = inView.length;
  surface = (await f.rpc.thread_list(null)).threads[1].threadId;
  assert.equal((await host.start(surface, [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }])).error, undefined);
  profile = required(f.piRuns().at(-1), 'a Pi run').profile;
  assert.equal(host.turn('primary').end, undefined, 'Home\'s turn was still running when the other surface opened');
  f.release(f.setup.profile); // Home's turn may end now, with the other surface in view
  await until('Home\'s turn to end', () => ended('primary', 'Exo (exo-optchat): hold: plan the week'));
  // Home's block has caught up with its finished turn (its owner state and journal), then one more full poll of the page.
  await settled(async () => !(await f.rpc.exo_block({ threadId: 'primary' })).working, 10000);
  const caughtUp = await f.rpc.exo_block({ threadId: 'primary' });
  assert.deepEqual([caughtUp.working, caughtUp.said, caughtUp.words, caughtUp.activity], [false, 'hold: plan the week', 'Exo (exo-optchat): hold: plan the week', undefined]);
  await new Promise(r => setTimeout(r, 5500));
  assert.deepEqual([...new Set(inView.slice(opened))], ['New surface']);
  // Home's turn reached the app over realtime while the other surface was in view.
  assert.ok(published.some(p => p.channel === 'surface-main' && p.threadId === 'primary' && p.at >= opened), JSON.stringify(published));
  // The surface in view shows its own (empty) Exo block, never Home's reply.
  await until('the new surface\'s empty block', () => block()?.textContent === '');
  assert.equal(pageText().includes('plan the week'), false);
});

void test('send on a surface, open Home before Exo finishes, send on Home: each Exo block holds its own reply', async () => {
  await send('together: book the cabin');
  await until('the surface\'s block to say Exo is working', () => block()?.textContent === 'Reading your message');
  open('Home');
  await until('Home in view', () => current().join() === 'Home');
  const home = inView.length;
  // Per-surface working status: Home shows its own last reply, not the other surface's busy state.
  await until('Home\'s own block', () => block()?.textContent === 'Exo (exo-optchat): hold: plan the week');
  const statuses = Object.fromEntries((await f.rpc.overview(null)).threads.map((t: any) => [t.id, t.status]));
  assert.deepEqual([statuses["primary"], statuses[surface]], ['idle', 'running']);
  // S9: Home's send is never refused, queued or gated by the other surface's turn.
  assert.equal(required(input(), "Expected input() to be non-null").disabled, false);
  assert.equal(host.turn(surface).end, undefined, 'the surface\'s turn was still running when Home sent');
  await send('together: plan the week');
  // The model answers a "together" turn only while the other surface's turn runs too: both replies prove the overlap.
  await until('Home\'s reply in its block', () => block()?.textContent === 'Exo (exo-optchat): together: plan the week');
  await until('the surface\'s turn to end', () => ended(surface, `Exo (${profile}): together: book the cabin`));
  await new Promise(r => setTimeout(r, 1000));
  assert.deepEqual([...new Set(inView.slice(home))], ['Home']);
  assert.ok(published.some(p => p.channel === 'surface-thread' && p.threadId === surface && p.at >= home), JSON.stringify(published));
  // After its first turn the surface has its name from the namer (#82, spec N7): the fixture's model answers it.
  const named = f.model.state.reply;
  await until('the surface named', () => [...sidebar().querySelectorAll('li button')].some(b => b.textContent === named));
  open(named);
  await until('the surface in view', () => current().join() === named);
  await until('the surface\'s reply in its block', () => block()?.textContent === `Exo (${profile}): together: book the cabin`);
  assert.equal(pageText().includes('plan the week'), false);
  open('Home');
  await until('Home\'s reply in its block', () => block()?.textContent === 'Exo (exo-optchat): together: plan the week');
  assert.equal(pageText().includes('book the cabin'), false);
});
