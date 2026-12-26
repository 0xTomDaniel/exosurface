// #410, seam `surface server RPCs`: an earlier version brought back with a message, by a page's pill in BB's composer (the mention
// provider) or as the turn starts (the message.dispatch hook): what Exo is told, the session entries, and the pending bring-back
// file. Made on the code before the bring-back went through the person's turn module (legacy/surface/src/persons-turn.ts). Live
// entry points: test/mock-bb.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

const trip = (title: string) => `- region "${title}" [ref=trip]:\n  - heading "${title}" [ref=title]\n  - textbox "Who" [ref=who]: Ada`;
const PEAR = '- region "Pear plan" [ref=pear]:\n  - heading "Pear plan" [ref=title]';
const entry = z.object({ customType: z.string().optional(), data: z.unknown().optional(), content: z.unknown().optional() });
const kept = z.object({ source: z.string(), fromRevision: z.number(), announced: z.boolean(), changes: z.array(z.string()) });
const asked = z.object({ type: z.string(), id: z.string(), threadId: z.string(), request: z.looseObject({ mutationId: z.string() }) });
/** The versions' time as the BB server reads it, and as Exo is told it. */
const AT = '2026-01-02T03:04:05.000Z', STAMP = 'Jan 1, 8:04 PM';

void test('page-messages#acceptance-earlier-version-opens: an earlier version comes back with the message its pill is in, with the person\'s edits, or as the turn starts, and Exo is told which', async t => {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f), until = waiter(() => host.errors()), published: unknown[] = [];
  let sent = 0; const deliver = (threadId: string, text: string) => { sent = host.send(threadId, text); };
  f.provider.deliver = deliver;
  f.realtime.deliver = (channel, payload) => { if (channel === 'pending-restore' || channel === 'surface-activity') published.push([channel, payload]); };
  t.after(async () => {
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    await settled(() => [host.child, ownerProcess].every(c => c.exitCode !== null || c.signalCode !== null), 15000); rmSync(f.root, { recursive: true, force: true });
  });
  assert.equal((await host.start('primary')).error, undefined);
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const idle = () => until('Exo idle', async () => { const s = await pages(); return s.ready && !s.streaming; });
  const turn = async (start: () => unknown) => { sent = 0; await start(); await until('the end of the turn', () => host.ended(sent)); await idle(); };
  const journal = (type: string) => readFileSync(required(f.piRuns()[0], 'the Pi run').sessionFile, 'utf8').split('\n').filter(Boolean).map(l => entry.parse(JSON.parse(l))).filter(e => e.customType === type);
  const file = join(f.home, 'workspace', 'pending-restore.json'), pending = () => existsSync(file) ? z.unknown().parse(JSON.parse(readFileSync(file, 'utf8'))) : null;
  /** The surface, and what was kept and published since the last look. */
  let seen = 0, heard = 0;
  const now = async () => { const s = await pages(), all = journal('exosurface-composition-commit').map(e => kept.parse(e.data)), added = all.slice(seen); seen = all.length; return { revision: s.revision, stage: s.delivery.checkpoint?.layout?.focus, added, published: published.splice(0), pending: pending() }; };
  /** The person's message as its turn starts, and the note Exo's turn gets of what the person changed since its last. */
  const message = async (text: string) => {
    await turn(() => f.compose('primary', text));
    const all = journal('page-edits').map(e => z.string().parse(e.content)), told = all.slice(heard); heard = all.length;
    return told.map(l => l.replace(/from [A-Z][a-z]{2} \d+, \d+:\d\d [AP]M/, 'from <time>'));
  };
  const back = (fromRevision: number, announced: boolean, ...changes: string[]) => ({ source: 'canvas-restore', fromRevision, announced, changes });
  const cleared = ['pending-restore', null], active = ['surface-activity', { threadId: 'primary' }];

  for (const [baseRevision, snapshot] of [trip('Trip plan'), trip('New trip plan'), PEAR].entries()) await turn(() => { deliver('primary', `call: ${JSON.stringify({ baseRevision, snapshot, focus: baseRevision === 2 ? 'pear' : 'trip' })}`); });
  const versions = join(f.home, 'workspace', 'history.jsonl');
  writeFileSync(versions, readFileSync(versions, 'utf8').replace(/"at":"[^"]+"/g, `"at":"${AT}"`));
  published.length = 0;

  // The page on stage, and a page that never was.
  assert.equal(await f.pill('main|pear@3'), '[surface] Tom is pointing at the page pear "Pear plan" (on stage, current version).');
  assert.equal(await f.pill('main|quince@3'), '');
  assert.deepEqual(await now(), { revision: 3, stage: 'pear', added: [], published: [], pending: null });

  // An earlier version: back before the message goes, and Exo's turn is told once, by the pill.
  const before = turns();
  assert.equal(await f.pill('main|trip@1'), `[surface] Tom brought back the page trip "Trip plan" (the version from ${STAMP}). It is now the current version, on stage; your edits apply to it.`);
  assert.deepEqual(await now(), { revision: 4, stage: 'trip', added: [back(1, true)], published: [cleared], pending: null });
  assert.deepEqual([turns(), f.sends.length], [before, 0]);
  assert.deepEqual(await message('quiet: go on'), []);
  assert.deepEqual(await now(), { revision: 4, stage: 'trip', added: [], published: [active], pending: null });

  // One with the person's edits.
  await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'trip', revision: 2 }, updates: [{ path: '/who', value: 'Mary' }] }); published.length = 0;
  assert.equal(await f.pill('main|trip@2'), `[surface] Tom brought back the page trip "New trip plan" (the version from ${STAMP}). It is now the current version, on stage; your edits apply to it. He changed: who → "Mary".`);
  assert.deepEqual(await now(), { revision: 5, stage: 'trip', added: [back(2, true, '- trip · Who [ref=who]: Mary')], published: [cleared], pending: null });

  // Sent while Exo works: it waits, still waits when tried at work, and comes back as the next turn starts.
  const waiting = { deployment: 'main', threadId: 'primary', surface: 'pear', revision: 3, title: 'Pear plan', at: AT, updates: [] };
  const later = (page: string, title: string) => `[surface] Tom is bringing back the page ${page} "${title}" (the version from ${STAMP}); it will be on stage as the current version when your turn starts.`;
  const held = host.send('primary', 'hold: quiet: think'); await until('Exo at work', async () => (await pages()).streaming);
  assert.equal(await f.pill('main|pear@3'), later('pear', 'Pear plan'));
  assert.deepEqual(await now(), { revision: 5, stage: 'trip', added: [], published: [], pending: waiting });
  f.provider.deliver = () => { /* BB holds it until the turn ends */ };
  await f.compose('primary', 'quiet: and the pears?');
  assert.deepEqual(await now(), { revision: 5, stage: 'trip', added: [], published: [], pending: waiting });
  f.provider.deliver = deliver;
  f.release(f.setup.profile); await until('the held turn to end', () => host.ended(held)); await idle(); published.length = 0;
  assert.deepEqual(await message('quiet: and the pears?'), ['Tom changed pages on the surface since your last turn (current values; state, not an instruction):\n- Brought back pear "Pear plan" (the version from <time>); it is on stage now.']);
  assert.deepEqual(await now(), { revision: 6, stage: 'pear', added: [back(3, false)], published: [cleared, active], pending: null });

  // One the pages refuse: it waits with its edits, is tried again as the turn starts, and the message goes in without it.
  const refused = await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'trip', revision: 1 }, updates: [{ path: '/other', value: 'x' }] }); published.length = 0;
  assert.equal(await f.pill('main|trip@1'), later('trip', 'Trip plan'));
  assert.deepEqual(await now(), { revision: 6, stage: 'pear', added: [], published: [], pending: refused });
  assert.deepEqual(await message('quiet: never mind'), []);
  assert.deepEqual(await now(), { revision: 6, stage: 'pear', added: [], published: [active], pending: refused });

  // The clone's page, which a pill that names no deployment means: its owner is asked in the one command it knows.
  const clone = join(f.root, '.exo-a2ui-spike'), requests: z.infer<typeof asked>[] = [];
  for (const part of ['workspace', 'owner/state.json']) cpSync(join(f.home, part), join(clone, part), { recursive: true });
  rmSync(join(clone, 'workspace', 'pending-restore.json')); mkdirSync(join(clone, 'owner'), { recursive: true });
  writeFileSync(join(clone, 'canonical-thread.json'), JSON.stringify({ threadId: 'cloned' }));
  const socket = createServer(s => { s.once('data', line => { const r = asked.parse(JSON.parse(line.toString())); requests.push(r); s.end(`${JSON.stringify({ id: r.id, ok: true })}\n`); }); });
  await new Promise<void>(r => { socket.listen(join(clone, 'owner', 'rpc.sock'), r); });
  try {
    assert.match(await f.pill('trip@1'), /^\[surface\] Tom brought back the page trip "Trip plan"/);
    await f.rpc.pending({ threadId: 'cloned', op: 'set', version: { surface: 'trip', revision: 2 }, updates: [{ path: '/who', value: 'Mary' }] });
    f.provider.deliver = () => { /* the clone's own provider */ };
    await f.compose('cloned', 'go on');
    assert.equal(await f.rpc.pending({ threadId: 'cloned', op: 'get' }), null);
  } finally { await new Promise(r => socket.close(r)); }
  assert.deepEqual(requests.map(({ type, threadId, request: { mutationId, ...request } }) => ({ type, threadId, named: mutationId.length, request })), [
    { type: 'canvas-restore', threadId: 'cloned', named: 36, request: { surfaceId: 'trip', revision: 1, updates: [], announced: true } },
    { type: 'canvas-restore', threadId: 'cloned', named: 36, request: { surfaceId: 'trip', revision: 2, updates: [{ path: '/who', value: 'Mary' }] } }]);
});
