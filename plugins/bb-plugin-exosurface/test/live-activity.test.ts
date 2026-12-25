// #84: a surface's exo_block RPC carries the live activity line of spec pages-and-activity E9.
// Through the mock-BB harness (test/mock-bb.ts): server.ts RPC, host.ts and the release owner on the real Pi CLI. Fake: BB,
// OptChat, the model ("steps: <topic>", stepsTurn in test/mock-bb.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs, { rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge, stepsTurn } from './mock-bb.ts';
import { settled } from './wait.ts';
import { reapOnExit } from './reap.ts';
import { required } from './required.ts';

const f = await liveFixture();
const ownerProcess = await owner(f);
const host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
// The bridge, the owner and the Pis the owner started (pids from the fake OptChat's record), each seen gone by a wall-clock
// deadline before the fixture is removed; else the fixture stays for diagnosis.
after(async () => {
  const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
  const ended = (c: typeof ownerProcess) => c.exitCode !== null || c.signalCode !== null;
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e: any) { return e.code !== 'ESRCH'; } };
  for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
  if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
  else throw new Error(`fixture processes still running; fixture kept at ${f.root}`);
});
for (const topic of ['garden', 'cabin']) writeFileSync(join(f.vault, `${topic}.md`), `# The ${topic}\n`);

const ownerStreaming = z.object({ streaming: z.boolean() }); // of the owner's state.json
// The block also changes when it names the new message (test/unstarted-send.test.ts): the same line again.
const lines = (seen: any[]) => seen.map(b => b.activity).filter((line, i, all) => line && line !== all[i - 1]);
const ended = (block: Awaited<ReturnType<typeof f.rpc.exo_block>> | undefined) => ({ working: block?.working, said: block?.said, words: block?.words, activity: block?.activity });

void test('a send Exo answers in several steps: exo_block names each step in turn while Exo works, then reports the reply and no line', async () => {
  assert.equal((await host.start('primary')).error, undefined);
  const seen = await stepsTurn(f, 'primary', 'garden');
  assert.deepEqual(lines(seen), ['Reading your message', 'Planning the garden', 'Reading the garden note', 'Now I can answer about the garden.']);
  assert.ok(seen.filter(b => b.activity).every(b => b.working && b.words === ''), JSON.stringify(seen));
  assert.deepEqual(ended(seen.at(-1)), { working: false, said: 'steps: garden', words: 'Exo (exo-optchat): steps: garden', activity: undefined });
});

void test('a turn that ends while exo_block is reading: the line is the last step or gone, never the first step again', async t => {
  const steps = ['Reading your message', 'Planning the garden', 'Reading the garden note', 'Now I can answer about the garden.'];
  const gate = (n: number) => { writeFileSync(join(f.optchatHome, 'steps', `garden-${String(n)}`), ''); };
  const { readFileSync, openSync } = fs, ownerState = join(f.home, 'owner', 'state.json');
  // The real turn, held at its last step, ends just before exo_block reads its nth file, for every n it reads.
  for (let n = 1, reads = n; reads >= n; n++) {
    await f.rpc.exo_send({ threadId: 'primary', text: 'steps: garden' });
    for (const [i, line] of steps.entries()) {
      assert.ok(await settled(async () => (await f.rpc.exo_block({ threadId: 'primary' })).activity === line, 15000, 25), line);
      if (i < steps.length - 1) gate(i + 1);
    }
    reads = 0;
    const read = <A extends unknown[], R>(real: (...args: A) => R) => (...args: A) => {
      if (++reads === n) {
        gate(steps.length);
        for (const end = Date.now() + 15000; ownerStreaming.parse(JSON.parse(readFileSync(ownerState, 'utf8'))).streaming;) {
          assert.ok(Date.now() < end, 'the turn did not end'); Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
        }
      }
      return real(...args);
    };
    const mocks = [t.mock.method(fs, 'readFileSync', read(readFileSync)), t.mock.method(fs, 'openSync', read(openSync))]; syncBuiltinESMExports();
    const block = await f.rpc.exo_block({ threadId: 'primary' }).finally(() => { for (const m of mocks) m.mock.restore(); syncBuiltinESMExports(); });
    assert.ok([steps.at(-1), undefined].includes(block.activity), `turn ended before read ${String(n)}: ${JSON.stringify(block)}`);
    gate(steps.length); // Past the last read the turn is still held.
    assert.ok(await settled(async () => !(await f.rpc.exo_block({ threadId: 'primary' })).working, 15000, 25), 'the turn did not end');
    rmSync(join(f.optchatHome, 'steps', `garden-${String(steps.length)}`), { force: true });
  }
});

void test('exo_block as BB serves it: its output passes the contract, an input the contract refuses never reaches it', async () => {
  await assert.rejects(f.rpc.exo_block({ threadId: 'primary', limit: 500 } as any), /exo_block input invalid/);
  assert.deepEqual(ended(await f.rpc.exo_block({ threadId: 'primary' })), { working: false, said: 'steps: garden', words: 'Exo (exo-optchat): steps: garden', activity: undefined });
});

void test('two surfaces working at once: each exo_block reports its own line, never the other\'s', async () => {
  await f.rpc.thread_bind({ threadId: 'second' });
  assert.equal((await host.start('second')).error, undefined);
  const profile = required(f.piRuns().at(-1), 'a Pi run').profile;
  const [home, second] = await Promise.all([stepsTurn(f, 'primary', 'garden'), stepsTurn(f, 'second', 'cabin')]);
  assert.deepEqual(lines(home), ['Reading your message', 'Planning the garden', 'Reading the garden note', 'Now I can answer about the garden.']);
  assert.deepEqual(lines(second), ['Reading your message', 'Planning the cabin', 'Reading the cabin note', 'Now I can answer about the cabin.']);
  assert.deepEqual([ended(home.at(-1)), ended(second.at(-1))], [{ working: false, said: 'steps: garden', words: 'Exo (exo-optchat): steps: garden', activity: undefined }, { working: false, said: 'steps: cabin', words: `Exo (${profile}): steps: cabin`, activity: undefined }]);
});

void test('a note whose name already ends in "note" or "notes" is named once, not with the noun doubled', async () => {
  for (const topic of ['notes', 'week note', 'Garden-Notes']) {
    writeFileSync(join(f.vault, `${topic}.md`), `# ${topic}\n`);
    const seen = await stepsTurn(f, 'primary', topic);
    assert.equal(lines(seen)[2], `Reading the ${topic}`);
  }
});
