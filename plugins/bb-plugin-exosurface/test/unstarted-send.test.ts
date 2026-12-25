// #418, seam `surface server RPCs`: the id of the person's latest message, and a send whose turn never starts, starts late or
// waits behind another turn. The rule: legacy/primary/src/turn-host.ts. Live entry points: test/mock-bb.ts; what BB does with a
// message it took is the test's (`deliver`), and time passes by the clock this process reads, never by waiting.
import { test, after, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';

const f = await liveFixture(); let ownerProcess = await owner(f), host = bridge(f);
const until = waiter(() => host.errors()), deliver = (threadId: string, text: string) => { host.send(threadId, text); };
const gone = async (...children: ChildProcess[]) => { for (const child of children) child.kill('SIGTERM'); assert.ok(await settled(() => children.every(c => c.exitCode !== null || c.signalCode !== null), 15000)); };
after(async () => { await gone(host.child, ownerProcess); rmSync(f.root, { recursive: true, force: true }); });

const page = (ref: string) => `- region "The ${ref} plan" [ref=${ref}]:\n  - heading "The ${ref} plan" [ref=title]`;
const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), block = (from?: string) => f.rpc.exo_block({ threadId: 'primary', ...(from === undefined ? {} : { page: from }) });
const send = (text: string, from?: string) => f.rpc.exo_send({ threadId: 'primary', text, ...(from === undefined ? {} : { page: from }) });
const streaming = async () => (await pages()).streaming, stage = async () => (await pages()).delivery.checkpoint?.layout?.focus;
const shown = async () => { const { working, said } = await block(); return { working, said }; };
const answered = async (text: string) => { await until(`the answer to ${text}`, async () => { const b = await block(); return !b.working && b.said === text && !(await streaming()); }); };
const start = async () => { f.provider.deliver = deliver; assert.equal((await host.start('primary')).error, undefined); };
/** BB takes messages and starts none of them, until the test does. */
const heldByBb = () => { f.provider.deliver = () => { /* taken */ }; };

void test('pages-and-activity#acceptance-exo-block-latest: the block names the person\'s latest message by its id, new for a turn that reads the same, one for every page', async () => {
  await start();
  await f.rpc.thread_bind({ threadId: 'second' });
  assert.equal((await f.rpc.exo_block({ threadId: 'second' })).messageId, null);
  for (const [baseRevision, ref] of ['plum', 'pear'].entries()) { const call = `call: ${JSON.stringify({ baseRevision, snapshot: page(ref) })}`; await send(call); await answered(call); }
  await send('are they ripe?'); await answered('are they ripe?');
  const first = await block();
  assert.ok(first.messageId);
  heldByBb(); await send('are they ripe?');
  assert.deepEqual([(await block()).working, (await block()).messageId], [true, first.messageId]);
  deliver('primary', 'are they ripe?'); await until('the second turn', async () => (await block()).messageId !== first.messageId); await answered('are they ripe?');
  const second = await block();
  assert.deepEqual({ ...second, messageId: first.messageId }, first);
  assert.notEqual(second.messageId, first.messageId);
  assert.deepEqual([(await block('plum')).messageId, (await block('pear')).messageId], [second.messageId, second.messageId]);
});

void test('pages-and-activity#acceptance-live-activity-ends: a send whose turn never starts stops showing as working, and the next one goes in with its page', async t => {
  const { now } = Date;
  /** What `work` does with the clock `seconds` on (back, when negative). */
  const at = async <T>(seconds: number, work: () => Promise<T>, on: TestContext = t) => { const clock = on.mock.method(Date, 'now', () => now() + seconds * 1000); try { return await work(); } finally { clock.mock.restore(); } };
  /** With nothing waiting: a send from a page no longer there is refused, one from the page not on stage puts it there and shows its answer. */
  const next = async (text: string) => { const from = await stage() === 'plum' ? 'pear' : 'plum'; f.provider.deliver = deliver; await assert.rejects(send(text, 'absent'), { message: 'The initiating page must be brought back before sending' }); await send(text, from); assert.equal(await stage(), from); await answered(text); assert.equal((await block(from)).said, text); };
  /** A held turn of Exo's, in the journal. */
  const working = async (text: string) => { const { messageId } = await block(); await send(text); await until('Exo at work', async () => await streaming() && (await block()).messageId !== messageId); };
  const release = async () => { f.release(f.setup.profile); await until('the held turn to end', async () => !(await streaming())); rmSync(join(f.optchatHome, 'release', f.setup.profile)); };

  // The owner refuses the message: BB handed it over while another turn ran.
  await start(); await working('hold: quiet: think');
  await send('quiet: refused');
  await release(); await until('the refused send to stop waiting', async () => !(await block()).working, 5000);
  await next('quiet: after the refused one');

  // The owner goes away before the turn starts.
  heldByBb(); await send('quiet: lost');
  assert.deepEqual(await shown(), { working: true, said: 'quiet: lost' });
  await gone(ownerProcess);
  assert.deepEqual(await shown(), { working: false, said: 'quiet: after the refused one' });
  await gone(host.child); ownerProcess = await owner(f); host = bridge(f); await start();
  await next('quiet: after the restart');

  // Nothing says why: the last resort (LAST_RESORT_MS, legacy/primary/src/turn-host.ts) ends the wait. Then it starts after all.
  heldByBb(); await send('hold: quiet: late');
  assert.deepEqual(await at(29, shown), { working: true, said: 'hold: quiet: late' });
  assert.deepEqual(await at(31, shown), { working: false, said: 'quiet: after the restart' });
  await next('quiet: after the late one');
  deliver('primary', 'hold: quiet: late'); await until('the late turn at work', async () => { const b = await shown(); return b.working && b.said === 'hold: quiet: late'; });
  await release(); await answered('hold: quiet: late');

  // Sent 40 s ago and queued by BB while Exo worked on an earlier message until now.
  await at(-40, () => working('hold: quiet: long'));
  heldByBb(); await at(-40, () => send('quiet: queued'));
  await release();
  assert.deepEqual(await shown(), { working: true, said: 'quiet: queued' });
  deliver('primary', 'quiet: queued'); await answered('quiet: queued');
});
