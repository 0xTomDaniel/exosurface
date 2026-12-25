// #391, seams `surface server RPCs` and `Pages state read by another process`: the two files the page extension leaves for
// other processes, byte for byte after each kind of change (ids and times normalised, nothing else), and what each reader
// answers from them: the BB server (workspace, surfaceAt), the outline in Exo's request and the owner's page commands; also
// with the file missing, of another session, or with no epoch. Driven through the live entry points (test/mock-bb.ts).
// test/page-readers.json was recorded from the code before #391 (272de83), never from the code under test,
// but for the owner's refusals of a page not on the surface: #410 removed the command that gave them, a turn's words stand there.
// PAGE_READERS_OUT=<file> writes this run's recording beside, to compare two commits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { z } from 'zod';
import { liveFixture, owner, bridge, ownerRequest, piRequests } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { required } from './required.ts';
import { automatic } from './memory-focus.ts';

const CATALOG = 'https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json', EXO_CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
const TRIP = '- region "Trip plan" [ref=trip]:\n  - heading "Trip plan" [ref=title]\n  - textbox "Who" [ref=who]: Ada\n  - button "Book" [ref=book] [action=book] [sends=who]';
const GARDEN = '- region "Garden plan" [ref=garden]:\n  - heading "Garden plan" [ref=title]\n  - text [ref=step]: Dig.';
/** Two pages and no stage, as the legacy checkpoint tool stored them: the newest is on stage only for being newest. */
const CHECKPOINT = { revision: 60, messages: ['old', 'newer'].flatMap(id => [
  { version: 'v0.9.1', createSurface: { surfaceId: id, catalogId: EXO_CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: id, components: [{ id: 'root', component: 'Column', children: ['title'] }, { id: 'title', component: 'Text', text: `The ${id} plan`, variant: 'h2' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: id, path: '/', value: {} } }]) };
const stored = z.record(z.string(), z.unknown()), named = z.object({ surface: z.string(), revision: z.number() }), entryId = z.object({ id: z.string() }), version = z.looseObject({ snapshot: z.unknown() }), ownerState = z.object({ streaming: z.boolean() });
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

async function record() {
  const f = await liveFixture(), latest = join(f.home, 'workspace', 'latest.json'), versions = join(f.home, 'workspace', 'history.jsonl');
  let ownerProcess = await owner(f), host = bridge(f), requests = 0;
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const until = waiter(() => host.errors()), steps: object[] = [], ids: string[] = [];
  /** An id by its order of appearance, a time as <time>: every other byte as it is. */
  const plain = (text: string) => text.replace(UUID, id => { if (!ids.includes(id)) ids.push(id); return `<id ${String(ids.indexOf(id) + 1)}>`; }).replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, '<time>');
  const told = async (work: () => Promise<unknown>) => { try { return z.json().parse(JSON.parse(plain(JSON.stringify(await work())))); } catch (e) { return `refused: ${e instanceof Error ? e.message : String(e)}`; } };
  const pages = () => f.rpc.workspace({ deployment: 'main', cursor: null });
  const revision = async () => (await pages()).revision;
  const turns = () => host.deltas('primary').filter(d => d.kind === 'turn.boundary').length;
  const working = () => ownerState.parse(JSON.parse(readFileSync(join(f.home, 'owner', 'state.json'), 'utf8'))).streaming;
  /** A turn, over once the model was asked and the owner is idle again (a restart replays an earlier turn's end by itself). */
  const ended = async (start: () => unknown) => { const before = turns(), asked = piRequests(f).length; await start(); await until('the end of the turn', () => turns() > before && piRequests(f).length > asked && !working()); };
  const idle = () => until('Exo idle', async () => { const s = await pages(); return s.ready && !s.streaming; });
  const turn = async (start: () => unknown) => { await ended(start); await idle(); };
  const call = (args: object) => turn(async () => host.send('primary', `call: ${JSON.stringify({ baseRevision: await revision(), ...args })}`));
  const edit = async (more: { updates: { path: string; value: string }[]; keep?: true }) => f.rpc.edit({ threadId: 'primary', revision: await revision(), surfaceId: 'trip', ...more, mutationId: randomUUID() });
  /** What the readers answer now: each version opened, the workspace, and the outlines sent since the last note. */
  const answers = async () => {
    const opened: Record<string, unknown> = {};
    for (const v of readFileSync(versions, 'utf8').split('\n').filter(Boolean).map(l => named.parse(JSON.parse(l))))
      opened[`${v.surface}@${String(v.revision)}`] = await told(async () => { const { snapshot, ...answer } = version.parse(await f.rpc.surfaceAt({ threadId: 'primary', surface: v.surface, revision: v.revision })); return { ...answer, shown: JSON.stringify(snapshot).length }; });
    const sent = piRequests(f).slice(requests); requests += sent.length;
    return { workspace: await told(pages), opened, ...(sent.length ? { outline: automatic(required(sent.at(-1), 'the last request').messages) } : {}) };
  };
  const note = async (step: string) => { steps.push({ step, latest: plain(readFileSync(latest, 'utf8')).split('\n'), history: plain(readFileSync(versions, 'utf8')).split('\n'), ...await answers() }); };
  const stop = async () => { for (const child of [host.child, ownerProcess] as ChildProcess[]) { child.kill('SIGTERM'); if (child.exitCode === null && child.signalCode === null) await new Promise(r => child.once('close', r)); } };
  const start = async () => { const answer = await host.start('primary'); if (answer.error) throw new Error(answer.error.message); await idle(); };
  const command = (type: string, request: object) => told(() => ownerRequest(f, { type, threadId: 'primary', request }));

  try {
    await start(); await note('no page yet');
    await call({ snapshot: TRIP }); await note('Exo draws a page');
    await call({ snapshot: GARDEN, beside: ['trip'], focus: 'garden' }); await note('Exo draws a page with another beside');
    await call({ edits: [{ page: 'garden', ref: 'step', op: 'replace', lines: '- text [ref=step]: Plant.' }] }); await note('Exo edits a page');
    await edit({ updates: [{ path: '/who', value: 'Grace' }] }); await note('the person edits a page not on stage');
    await edit({ updates: [], keep: true }); await note('the person keeps a page');
    await turn(async () => f.rpc.action({ threadId: 'primary', revision: await revision(), actionId: randomUUID(), metadata: { a2uiClientCapabilities: { '1.0': { supportedCatalogIds: [CATALOG] } } },
      event: { version: '1.0', action: { name: 'book', surfaceId: 'trip', sourceComponentId: 'book', timestamp: new Date().toISOString(), context: { who: 'Hedy' } } } }));
    await note('a press puts its page on stage');
    await call({ delete: ['garden'] }); await note('Exo withdraws a page');
    await f.rpc.pending({ threadId: 'primary', op: 'set', version: { surface: 'garden', revision: 2 } });
    await turn(() => f.rpc.exo_send({ threadId: 'primary', text: 'quiet: bring it back' })); await note('a message brings back a page');
    await stop();
    const file = required(f.piRuns()[0], 'the Pi run').sessionFile, last = entryId.parse(JSON.parse(readFileSync(file, 'utf8').trim().split('\n').at(-1) ?? '')).id;
    appendFileSync(file, `${JSON.stringify({ type: 'message', id: 'c0ffee01', parentId: last, timestamp: '2026-01-02T03:04:05.000Z', message: { role: 'toolResult', toolCallId: 'legacy', toolName: 'publish_workspace', content: [{ type: 'text', text: 'Legacy checkpoint' }], details: { workspace: CHECKPOINT }, isError: false, timestamp: 1767323045000 } })}\n`);
    ownerProcess = await owner(f); host = bridge(f); await start();
    await turn(() => host.send('primary', 'quiet: what is here')); await note('a restart on a legacy checkpoint with no stage');
    await call({ edits: [{ page: 'old', ref: 'title', op: 'replace', lines: '- heading "The older plan" [ref=title]' }] }); await note('Exo edits a page of the checkpoint');

    // The file as the extension did not leave it: each reader's own answer. The owner's commands last, as they may commit.
    const text = readFileSync(latest, 'utf8'), held = stored.parse(JSON.parse(text)), at = await revision();
    const noEpoch = () => { writeFileSync(latest, JSON.stringify(Object.fromEntries(Object.entries(held).filter(([key]) => key !== 'epoch')))); };
    const odd = async (step: string, put: () => void) => {
      put(); const first = await answers();
      await ended(() => { host.send('primary', 'quiet: what now'); });
      const { outline } = await answers();
      const typed = await command('canvas-data', { source: 'edit', revision: at + 1, surfaceId: 'old', updates: [], keep: true, mutationId: randomUUID() });
      const absent = await command('canvas-turn', { id: randomUUID(), input: { text: 'nowhere', page: 'absent' } });
      // The page already on stage: nothing to commit, so the owner's check after the press reads the file as it was put.
      const here = put === noEpoch ? undefined : await command('canvas-turn', { id: randomUUID(), input: { text: 'here', page: 'old' } });
      steps.push({ step, ...first, outline, owner: { typed, absent, ...(here === undefined ? {} : { here }) } }); writeFileSync(latest, text);
    };
    await odd('the file is missing', () => { rmSync(latest); });
    await odd('the file is of another session', () => { writeFileSync(latest, JSON.stringify({ ...held, sessionId: 'another' })); });
    await odd('the file holds no epoch', noEpoch);
    return steps;
  } finally { await stop(); await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true }); }
}

void test('page-messages#acceptance-earlier-version-opens: the shared page files keep every byte, and each reader answers from them as before', async () => {
  const text = `${JSON.stringify(await record(), null, 1)}\n`, out = process.env['PAGE_READERS_OUT'];
  if (out) writeFileSync(out, text);
  assert.deepEqual(JSON.parse(text), JSON.parse(readFileSync(join(import.meta.dirname, 'page-readers.json'), 'utf8')));
});
