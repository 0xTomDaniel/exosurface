// #408, seam `surface server RPCs`: what a send does with the page it came from where the recordings (page-changes, page-readers)
// do not look: over the page command's bound, from a page no longer there, while Exo works, when the thread send fails after
// the page was recorded, and when Pi has no page extension. Made on the code before the person's turn module. Live entry
// points: test/mock-bb.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

const page = (ref: string) => `- region "The ${ref} plan" [ref=${ref}]:\n  - heading "The ${ref} plan" [ref=title]`;
const entry = z.object({ type: z.string(), customType: z.string().optional(), data: z.unknown().optional(), message: z.object({ role: z.string(), content: z.unknown() }).optional() });
const OWNER_REFUSAL = 'Owner request failed; native owner/state and session evidence must be checked';
const BOUND_REFUSAL = 'Page command exceeds 20000 serialized UTF-16 units. Nothing was changed or sent.';

void test('pages-and-activity#acceptance-exo-block-sent-page: a send and the page it came from go in together, or are refused with nothing changed', async t => {
  const f = await liveFixture(); let ownerProcess = await owner(f), host = bridge(f);
  const until = waiter(() => host.errors()), deliver = (threadId: string, text: string) => { host.send(threadId, text); };
  f.provider.deliver = deliver;
  const stop = async () => { for (const child of [host.child, ownerProcess]) child.kill('SIGTERM'); await settled(() => [host.child, ownerProcess].every(c => c.exitCode !== null || c.signalCode !== null), 15000); };
  t.after(async () => { await stop(); rmSync(f.root, { recursive: true, force: true }); });
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), block = () => f.rpc.exo_block({ threadId: 'primary' });
  const idle = () => until('Exo idle', async () => { const s = await pages(); return s.ready && !s.streaming && !(await block()).working; });
  const start = async () => { assert.equal((await host.start('primary')).error, undefined); await idle(); };
  const send = (text: string, from?: string) => f.rpc.exo_send({ threadId: 'primary', text, ...(from === undefined ? {} : { page: from }) });
  /** Every message of the person's and every entry the page extension wrote beside, oldest first. */
  const journal = () => readFileSync(required(f.piRuns()[0], 'the Pi run').sessionFile, 'utf8').split('\n').filter(Boolean).map(l => entry.parse(JSON.parse(l)))
    .flatMap(e => e.message?.role === 'user' ? [`said ${JSON.stringify(e.message.content)}`] : e.customType === 'exosurface-press' || e.customType === 'exosurface-composition-commit' ? [`${e.customType} ${JSON.stringify(e.data)}`] : []);
  const held = async () => { const s = await pages(); return { revision: s.revision, stage: s.delivery.checkpoint?.layout?.focus, journal: journal(), sends: f.sends.length, block: await block() }; };
  const refused = async (work: () => Promise<unknown>, message: string | RegExp = /./) => { const before = await held(); await assert.rejects(work, { message }); assert.deepEqual(await held(), before); };
  const answered = async (text: string) => { await until(`the end of the turn on ${text.slice(0, 40)}`, async () => { const b = await block(); return !b.working && b.said === text; }); await idle(); };

  await start();
  for (const [baseRevision, ref] of ['plum', 'pear'].entries()) { const call = `call: ${JSON.stringify({ baseRevision, snapshot: page(ref) })}`; host.send('primary', call); await answered(call); }

  // The bound counts the whole record: with page "plum" 77 units stand around the text, with none 63.
  const long = (units: number) => 'quiet: '.padEnd(units, 'x');
  await refused(() => send(long(19924), 'plum'), BOUND_REFUSAL);
  await refused(() => send(long(19938)), BOUND_REFUSAL);
  await send(long(19923), 'plum'); await answered(long(19923));
  assert.equal((await held()).stage, 'plum');

  // Which words: test/page-changes.json.
  await refused(() => send('quiet: from nowhere', 'absent'));

  // The page is recorded, then BB fails the send: the person is told, the page stays on stage, and nothing waits.
  const before = await held();
  f.provider.deliver = () => { throw new Error('BB took no message'); };
  await assert.rejects(send('quiet: from the pear page', 'pear'), { message: 'BB took no message' });
  f.provider.deliver = deliver;
  const after = await held();
  assert.deepEqual({ revision: after.revision, stage: after.stage, block: after.block }, { revision: before.revision + 1, stage: 'pear', block: before.block });
  const added = after.journal.slice(before.journal.length);
  assert.equal(added.length, 2); assert.match(added[0] ?? '', /^exosurface-composition-commit \{"source":"canvas-promote"/);
  assert.equal(added[1], 'exosurface-press {"line":"quiet: from the pear page","page":"pear"}');
  await refused(() => send('quiet: still not waiting', 'absent'));

  // Exo without its page extension (the rollback), the pages still there: a send from a page is refused, one with none goes alone.
  const config = readFileSync(f.config, 'utf8');
  const restart = async (text: string) => { await stop(); writeFileSync(f.config, text); ownerProcess = await owner(f); host = bridge(f); await start(); };
  await restart(JSON.stringify({ ...z.record(z.string(), z.unknown()).parse(JSON.parse(config)), surfaceMain: 'off' }));
  await refused(() => send('quiet: from the plum page', 'plum'), OWNER_REFUSAL);
  const alone = await held();
  await send('quiet: from no page'); await answered('quiet: from no page');
  assert.deepEqual(journal().slice(alone.journal.length).map(l => l.startsWith('said ') && l.includes('quiet: from no page')), [true]);
  await restart(config);

  // While Exo works, the send goes to BB without its page, wherever it came from; the bound still holds. Last: this mock BB
  // drops a message sent while a turn runs, where BB queues it.
  await send('hold: quiet: think', 'pear'); await until('Exo at work', async () => (await pages()).streaming);
  const working = await held();
  await refused(() => send(long(19924), 'plum'), BOUND_REFUSAL);
  f.logs.length = 0;
  for (const from of ['plum', 'absent']) assert.deepEqual(await send(`quiet: meanwhile from ${from}`, from), { sent: true });
  const meanwhile = await held();
  assert.deepEqual({ revision: meanwhile.revision, stage: meanwhile.stage, sends: meanwhile.sends }, { revision: working.revision, stage: 'pear', sends: working.sends + 2 });
  assert.equal(f.logs.filter(l => l.startsWith('warn: Surface primary: the page of a send was not journaled: ')).length, 2);
  f.release(f.setup.profile); await until('the held turn to end', async () => !(await pages()).streaming);
  assert.deepEqual(journal().slice(working.journal.length).filter(l => !l.startsWith('said ')), []);
});
