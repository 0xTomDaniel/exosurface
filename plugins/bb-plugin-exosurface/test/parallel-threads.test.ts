// #67 (spec pages-and-activity S9, S10; owner ruling option A on #33): bound canonical threads with turns at once,
// through the live entry points: server.ts RPC, host.ts provider bridge and the release owner (legacy/primary).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { realpathSync, rmSync } from 'node:fs';
import { liveFixture, owner, bridge, ownerRequest, INSTRUCTIONS } from './mock-bb.ts';
import { settled } from './wait.ts';
import { required } from './required.ts';
import { SHIPPED } from './shipped.ts';

const f = await liveFixture();
const ownerProcess = await owner(f);
const host = bridge(f);
after(async () => {
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  const pids = f.piRuns().map(r => r.pid);
  await settled(() => !pids.some(alive), 10000, 25);
  assert.deepEqual(pids.filter(alive), [], 'every owned Pi stopped with the owner');
  rmSync(f.root, { recursive: true, force: true });
});
function alive(pid: number) { try { process.kill(pid, 0); return true; } catch { return false; } }

void test('two bound canonical threads run turns at once; each reply reaches only its own thread; neither is refused', async () => {
  const second = await f.rpc.thread_bind({ threadId: 'second' });
  assert.notEqual(second.profile, f.setup.profile, 'the bound thread has its own profile');
  assert.deepEqual(await f.rpc.thread_bind({ threadId: 'second' }), second, 'binding is idempotent');

  // Both threads start; the bound thread gets a provider identity of its own, not the primary's.
  const home = await host.start('primary'), bound = await host.start('second');
  assert.deepEqual([home.error, bound.error], [undefined, undefined], JSON.stringify([home, bound]));
  assert.ok(home.result?.providerThreadId && bound.result?.providerThreadId, 'the bridge gives each thread a provider thread');
  assert.notEqual(bound.result.providerThreadId, home.result.providerThreadId);
  host.send('primary', 'together: plan the week');
  host.send('second', 'together: book the cabin');
  await host.settled(['primary', 'second']);

  // The model answers a "together" turn only while the other thread's turn is running too.
  const one = host.turn('primary'), two = host.turn('second');
  // The fake model answers only in words: each thread's ending goes back to Exo twice, then shows (spec E11), all its own.
  assert.deepEqual(one.replies, Array.from({ length: 3 }, () => `Exo (${f.setup.profile}): together: plan the week`));
  assert.deepEqual(two.replies, Array.from({ length: 3 }, () => `Exo (${second.profile}): together: book the cabin`));
  const oneEnd = required(one.end, 'the primary turn ended'), twoEnd = required(two.end, 'the second turn ended');
  assert.deepEqual([oneEnd.status, twoEnd.status], ['completed', 'completed']);
  assert.ok(required(one.open, 'the primary turn opened').at < twoEnd.at && required(two.open, 'the second turn opened').at < oneEnd.at, 'turns overlap');
  assert.equal(host.lines.some(l => l.value.error || l.value.method === 'error'), false, JSON.stringify(host.lines));

  // S10: each thread its own Pi and session; the same instructions, model and vault. Each loads pages, on its own (#68).
  const runs = f.piRuns();
  assert.deepEqual(runs.map(r => r.profile), [f.setup.profile, second.profile]);
  const [first, other] = [required(runs[0], 'a Pi run'), required(runs[1], 'a second Pi run')];
  assert.notEqual(first.pid, other.pid);
  assert.notEqual(first.sessionFile, other.sessionFile);
  for (const r of runs) assert.deepEqual([r.instructions, r.model, realpathSync(r.cwd)], [INSTRUCTIONS, `exo-main/${SHIPPED.main.id}/${SHIPPED.main.thinking}`, f.vault]);
  assert.deepEqual(runs.map(r => r.pageExtensions), [true, true]);
});

void test('an unbound thread is refused by the bridge and by the owner, and starts no Pi', async () => {
  const before = f.piRuns().length;
  assert.match((await host.start('stranger')).error?.message ?? '', /do not start another owner thread/);
  assert.deepEqual(await ownerRequest(f, { type: 'hello', threadId: 'stranger' }), { kind: 'response', id: 'probe', ok: false, error: 'Owner request failed; native owner/state and session evidence must be checked' });
  assert.equal(f.piRuns().length, before);
});
