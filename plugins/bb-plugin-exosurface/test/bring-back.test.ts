// #390, seam `surface server RPCs`: a press on an earlier version (its rule: legacy/surface/src/persons-turn.ts) through BB,
// refused and taken; the owner's page commands refuse as before; bringing a page back onto a full surface slides the oldest page out.
// Recorded from the code before Pages decided the bring-back (272de83). Live entry points: test/mock-bb.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge, ownerRequest } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const page = (ref: string) => `- region "Plan ${ref}" [ref=${ref}]:\n  - heading "Plan ${ref}" [ref=title]`;
const version = z.object({ surface: z.string(), revision: z.number(), action: z.string() });

void test('page-messages#acceptance-earlier-version-opens: a press on a page in history brings it back onto a full surface, the oldest page slides out; refused, nothing is brought back or sent', async t => {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f), until = waiter(() => host.errors());
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  t.after(async () => {
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    await settled(() => [host.child, ownerProcess].every(c => c.exitCode !== null || c.signalCode !== null), 15000); rmSync(f.root, { recursive: true, force: true });
  });
  assert.equal((await host.start('primary')).error, undefined);
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const turn = async (start: () => unknown) => { const before = turns(); await start(); await until('the end of the turn', async () => { const s = await pages(); return turns() > before && s.ready && !s.streaming; }); };
  const history = () => readFileSync(join(f.home, 'workspace', 'history.jsonl'), 'utf8').split('\n').filter(Boolean).map(l => version.parse(JSON.parse(l))).map(v => [v.surface, v.revision, v.action]);
  const journal = () => readFileSync(required(f.piRuns()[0], 'the Pi run').sessionFile, 'utf8');
  const live = async () => z.object({ checkpoint: z.object({ messages: z.array(z.object({ createSurface: z.object({ surfaceId: z.string() }).optional() })) }) }).parse((await pages()).delivery).checkpoint.messages.flatMap(m => m.createSurface?.surfaceId ?? []);
  const press = async (who: string) => f.rpc.action({ threadId: 'primary', revision: (await pages()).revision, rewind: { surface: 'trip', revision: 1 }, actionId: randomUUID(), metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
    event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who } } } });
  const typed = (...updates: { path: string; value: unknown }[]) => f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'trip', revision: 1 }, updates });

  const drawn = [TRIP, ...['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'].map(page)];
  for (const [baseRevision, snapshot] of drawn.entries()) await turn(() => host.send('primary', `call: ${JSON.stringify({ baseRevision, snapshot })}`));
  assert.deepEqual(await live(), ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']);

  const before = { versions: history(), journal: journal(), sends: f.sends.length, turns: turns() };
  const refused = async (work: () => Promise<unknown>, message: string | RegExp) => {
    await assert.rejects(work, { message });
    assert.deepEqual({ versions: history(), journal: journal(), sends: f.sends.length, turns: turns() }, before);
    assert.equal((await pages()).revision, 9);
  };
  // Refused, the person's edits still wait; every other refusal: test/persons-turn.test.ts.
  const waiting = await typed({ path: '/other', value: 'x' }); await refused(() => press('Mary'), 'Only offered inputs can be edited');
  assert.deepEqual(await f.rpc.pending({ threadId: 'primary', op: 'get' }), waiting);
  // The owner's commands, which decide again on their own.
  const command = (type: string, request: object) => { const mutationId = randomUUID(); return ownerRequest(f, { id: mutationId, type, threadId: 'primary', request: { mutationId, ...request } }); };
  const answered = async (type: string, request: object, error: string) => { await refused(async () => { const a = z.object({ ok: z.boolean(), error: z.string().nullish() }).parse(await command(type, request)); if (!a.ok) throw new Error(a.error ?? ''); }, error); };
  await answered('canvas-restore', { surfaceId: 'trip', revision: 0, updates: [] }, 'not_applied 9');
  await answered('canvas-restore', { surfaceId: 'trip', revision: 1, updates: [{ path: '/other', value: 'x' }] }, 'not_applied 9');
  await answered('canvas-press', { line: 'from nowhere', page: 'trip' }, 'Owner request failed; native owner/state and session evidence must be checked');

  await typed({ path: '/who', value: 'Mary' });
  await turn(() => press('Mary'));
  assert.deepEqual(await live(), ['p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'trip']);
  assert.deepEqual(history().slice(before.versions.length), [['trip', 10, 'brought back'], ['p1', 10, 'retired']]);
  assert.equal(await f.rpc.pending({ threadId: 'primary', op: 'get' }), null);
});
