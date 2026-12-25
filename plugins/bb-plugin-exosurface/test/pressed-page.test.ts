// #409, seam `surface server RPCs`: what a press does where the recordings (page-changes, page-readers) do not look: from pages
// that moved on, while Exo works or a page is being drawn, delivered twice, a second one at the same revision, and when the
// thread send fails after the pages were kept. Made on the code before the press went through the person's turn module. Live
// entry points: test/mock-bb.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { required } from './required.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const PEAR = '- region "Pear plan" [ref=pear]:\n  - heading "Pear plan" [ref=title]';
const entry = z.object({ type: z.string(), customType: z.string().optional(), data: z.unknown().optional(), message: z.object({ role: z.string(), content: z.unknown() }).optional() });
const source = z.object({ source: z.string() }), written = z.object({ sessionId: z.string(), epoch: z.string() });
const IDLE = 'Idle Exo with pages required', PENDING = 'Page action already pending or stale', STALE = 'Stale workspace action; refresh before trying again';

void test('page-messages#acceptance-earlier-page-press: a press commits its typed value and reaches Exo once, or is refused with nothing changed', async t => {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f), until = waiter(() => host.errors());
  const deliver = (threadId: string, text: string) => { host.send(threadId, text); };
  f.provider.deliver = deliver;
  t.after(async () => {
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    await settled(() => [host.child, ownerProcess].every(c => c.exitCode !== null || c.signalCode !== null), 15000); rmSync(f.root, { recursive: true, force: true });
  });
  assert.equal((await host.start('primary')).error, undefined);
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null }), block = () => f.rpc.exo_block({ threadId: 'primary' });
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const turn = async <T>(start: () => T | Promise<T>) => { const before = turns(), out = await start(); await until('the end of the turn', async () => { const s = await pages(); return turns() > before && s.ready && !s.streaming; }); return out; };
  /** Every message of the person's (`said`), page change (its source) and press record (its data), oldest first. */
  const journal = () => readFileSync(required(f.piRuns()[0], 'the Pi run').sessionFile, 'utf8').split('\n').filter(Boolean).map(l => entry.parse(JSON.parse(l)))
    .flatMap(e => e.message?.role === 'user' ? ['said'] : e.customType === 'exosurface-composition-commit' ? [source.parse(e.data).source] : e.customType === 'exosurface-press' ? [JSON.stringify(e.data)] : []);
  const pending = () => f.rpc.pending({ threadId: 'primary', op: 'get' });
  const held = async () => { const s = await pages(); return { revision: s.revision, stage: s.delivery.checkpoint?.layout?.focus, journal: journal(), sends: f.sends.length, block: await block(), pending: await pending() }; };
  const refused = async (work: () => Promise<unknown>, message: string | RegExp) => { const before = await held(); await assert.rejects(work, { message }); assert.deepEqual(await held(), before); };
  const press = (who: string, revision: number, more: { id?: string; rewind?: number } = {}) => f.rpc.action({ threadId: 'primary', revision, ...(more.rewind === undefined ? {} : { rewind: { surface: 'trip', revision: more.rewind } }), actionId: more.id ?? randomUUID(), metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
    event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who } } } });
  const record = (who: string) => `{"label":"Book","line":"▸ Trip plan · Book — Who: “${who}”","page":"trip"}`;

  for (const [baseRevision, snapshot] of [TRIP, PEAR].entries()) await turn(() => host.send('primary', `call: ${JSON.stringify({ baseRevision, snapshot, focus: baseRevision ? 'pear' : 'trip' })}`));

  // The pages moved on since the person's view, and a page being drawn, as one left half drawn is.
  await refused(() => press('Grace', 1), STALE);
  const { sessionId, epoch } = written.parse(JSON.parse(readFileSync(join(f.home, 'workspace', 'latest.json'), 'utf8'))), preview = join(f.home, 'workspace', 'preview.json');
  writeFileSync(preview, JSON.stringify({ sessionId, epoch, toolCallId: 'drawing', baseRevision: 2, messages: [] }));
  await refused(() => press('Grace', 2), 'Provisional UI cannot submit actions');
  rmSync(preview);

  // The same press delivered again, beside the first and after it: one answer, one turn.
  const id = randomUUID(), before = await held();
  assert.deepEqual(await turn(() => Promise.all([press('Grace', 2, { id }), press('Grace', 2, { id })])), [{ accepted: true }, { accepted: true }]);
  const once = await held();
  assert.deepEqual({ revision: once.revision, stage: once.stage, sends: once.sends, added: once.journal.slice(before.journal.length) }, { revision: 4, stage: 'trip', sends: before.sends + 1, added: ['canvas-press', 'canvas-promote', record('Grace'), 'said'] });
  assert.deepEqual(await press('Grace', 2, { id }), { accepted: true });
  assert.deepEqual(await held(), once);

  // Two presses at once on one revision: one goes in. Pressed again once Exo answered without a page change, it is still
  // refused as pending, with another value too, until the pages change (reported on #409, not decided here).
  const both = await turn(() => Promise.allSettled([press('Grace', 4), press('Grace', 4)]));
  assert.deepEqual(both.map(r => r.status === 'fulfilled' ? r.value : String(r.reason)), [{ accepted: true }, `Error: ${PENDING}`]);
  assert.equal(f.sends.length, once.sends + 1);
  await refused(() => press('Grace', 4), PENDING);
  await refused(() => press('Hedy', 4), PENDING);
  await f.rpc.edit({ threadId: 'primary', revision: 4, surfaceId: 'trip', updates: [{ path: '/who', value: 'Ida' }], mutationId: randomUUID() });

  // The thread send fails after the pages were kept: the values stay, and the press goes in when made again.
  const kept = await held(), again = randomUUID();
  f.provider.deliver = () => { throw new Error('BB took no message'); };
  await assert.rejects(press('Hedy', 5, { id: again }), { message: 'BB took no message' });
  const failed = await held();
  assert.deepEqual({ ...failed, journal: failed.journal.slice(kept.journal.length) }, { ...kept, revision: 6, sends: kept.sends + 1, journal: ['canvas-press', record('Hedy')] });
  f.provider.deliver = deliver;
  await refused(() => press('Hedy', 5, { id: again }), STALE);
  await turn(() => press('Hedy', 6, { id: again }));
  const made = await held();
  assert.deepEqual({ revision: made.revision, added: made.journal.slice(failed.journal.length) }, { revision: 6, added: [record('Hedy'), 'said'] });

  // On an earlier version, with the person's edits: refused, they still wait; its send failing, the version is back and none wait.
  await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'trip', revision: 1 }, updates: [{ path: '/who', value: 'Mary' }] });
  await refused(() => press('x'.repeat(16300), 6, { rewind: 1 }), /^This press carries \d+ characters with its typed text; a press carries at most 16384\. Nothing was sent; shorten the text and press again\.$/);
  f.provider.deliver = () => { throw new Error('BB took no message'); };
  await assert.rejects(press('Mary', 6, { rewind: 1 }), { message: 'BB took no message' });
  const back = await held();
  assert.deepEqual({ ...back, journal: back.journal.slice(made.journal.length) }, { ...made, revision: 7, sends: made.sends + 1, journal: ['canvas-restore', record('Mary')] });
  // Taken by BB and not started yet, the press leaves the Exo block as it was.
  f.provider.deliver = () => { /* BB starts it later */ };
  assert.deepEqual(await press('Mary', 7), { accepted: true });
  assert.deepEqual(await block(), back.block);
  f.provider.deliver = deliver;

  // While Exo works, its turn held open; the turn before it hears of the version brought back.
  await turn(() => host.send('primary', 'what changed?'));
  host.send('primary', 'hold: quiet: think'); await until('Exo at work', async () => (await pages()).streaming);
  await refused(() => press('Rosa', 7), IDLE);
  await refused(() => press('Rosa', 7, { rewind: 1 }), IDLE);
  f.release(f.setup.profile); await until('the held turn to end', async () => !(await pages()).streaming);
});
