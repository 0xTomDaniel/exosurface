// #414, seam `surface server RPCs`: a button pressed again once the turn of the press before is over: answered, failed, stopped,
// lost with its owner, or never started; refused until then. The rule: legacy/surface/src/persons-turn.ts, and when a turn is
// over: legacy/primary/src/turn-host.ts. Live entry points: test/mock-bb.ts; what BB does with a press it took is the test's
// (`deliver`), and time passes by the clock this process reads, never by waiting.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const line = (who: string) => `▸ Trip plan · Book — Who: “${who}”`;

void test('page-messages#acceptance-earlier-page-press: a press goes in again once the turn before is over, however it ended, and is refused until then', async t => {
  const f = await liveFixture(); let ownerProcess = await owner(f), host = bridge(f);
  const until = waiter(() => host.errors()), gone = async (...children: ChildProcess[]) => { for (const child of children) child.kill('SIGTERM'); assert.ok(await settled(() => children.every(c => c.exitCode !== null || c.signalCode !== null), 15000)); };
  t.after(async () => { await gone(host.child, ownerProcess); rmSync(f.root, { recursive: true, force: true }); });
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [line('Fay')]: 'fail: no', [line('Sol')]: 'hold: think' }));
  let asked: number | undefined;
  const deliver = (threadId: string, text: string) => { asked = host.send(threadId, text); };
  /** BB takes the press and starts it only when the test does. */
  const heldByBb = () => { f.provider.deliver = () => { /* taken */ }; };
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null });
  const over = async () => { const sent = asked; assert.ok(sent !== undefined); await until('the end of the turn', async () => host.ended(sent) && !(await pages()).streaming); };
  const press = async (who: string, id: string = randomUUID()) => f.rpc.action({ threadId: 'primary', revision: (await pages()).revision, actionId: id, metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
    event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who } } } });
  const refused = async (who: string, message = 'Page action already pending or stale') => { const sends = f.sends.length; await assert.rejects(press(who), { message }); assert.equal(f.sends.length, sends); };
  /** The press goes in, and Exo answers it. */
  const answered = async (who: string, id?: string) => { f.provider.deliver = deliver; const sends = f.sends.length; assert.deepEqual(await press(who, id), { accepted: true }); assert.equal(f.sends.length, sends + 1); await over(); };

  assert.equal((await host.start('primary')).error, undefined);
  deliver('primary', `call: ${JSON.stringify({ baseRevision: 0, snapshot: TRIP })}`); await over();

  // Answered; the same act delivered again starts nothing, though its turn is over.
  const id = randomUUID(); await answered('Ada', id);
  const { length } = f.sends; assert.deepEqual(await press('Ada', id), { accepted: true }); assert.equal(f.sends.length, length);
  // Taken and slow to start: refused with the same value and a new one, then at work, then not.
  heldByBb(); await press('Grace');
  await refused('Grace'); await refused('Hedy');
  deliver('primary', line('Grace')); await over();
  // Failed.
  await answered('Fay');
  // Stopped while Exo worked on it.
  f.provider.deliver = deliver; await press('Sol'); await until('Exo at work', async () => (await pages()).streaming);
  await refused('Sol', 'Idle Exo with pages required');
  await host.interrupt('primary'); await until('the stop', async () => !(await pages()).streaming);
  await answered('Ada');

  // The owner restarted before the turn started.
  heldByBb(); await press('Ada'); await refused('Ada');
  await gone(ownerProcess, host.child); ownerProcess = await owner(f); host = bridge(f); assert.equal((await host.start('primary')).error, undefined);
  await answered('Ada');
  // BB restarted: it holds no press any more.
  heldByBb(); await press('Ada'); await refused('Ada');
  await f.restart(); await answered('Ada');
  // Never started, and nothing says why.
  heldByBb(); await press('Ada'); await refused('Ada');
  const { now } = Date, clock = t.mock.method(Date, 'now', () => now() + 31000);
  f.provider.deliver = deliver; assert.deepEqual(await press('Ada'), { accepted: true }); clock.mock.restore(); await over();
});
