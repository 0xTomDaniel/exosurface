// #391, at the ticket's three seams: what another process reads of the pages is Pages' own state; the server opens a version
// and says whether it is current and on stage; the latest turn on a page, read from a session journal, older ones included.
// The pages are made by Pages over an in-memory store (test/commit-stores.ts); no Pi and no owner runs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { liveFixture } from './mock-bb.ts';
import { memoryStore } from './commit-stores.ts';
import { openPages, type Commit, type CommitStore, type Pages } from '../legacy/surface/src/pages.ts';
import { sharedPages } from '../legacy/surface/src/shared-pages.ts';

const f = await liveFixture(); // Home's folder and thread; EXO_CONFIG is set before exo-turn.ts reads it.
after(() => { rmSync(f.root, { recursive: true, force: true }); });
const { latestTurn } = await import('../legacy/primary/src/exo-turn.ts');

const AT = '2026-03-01T09:00:00.000Z', CATALOG = 'urn:exosurface:catalog:exo-visual:v1', SESSION = 'session-of-home';
const draw = (surfaceId: string, title: string) => [
  { version: '1.0', createSurface: { surfaceId, catalogId: CATALOG } },
  { version: '1.0', updateComponents: { surfaceId, components: [{ id: 'root', component: 'Column', children: ['title', 'who'] }, { id: 'title', component: 'Text', text: `## ${title}` }, { id: 'who', component: 'TextField', label: 'Who', value: { '@path': '/who' }, variant: 'shortText' }] } },
  { version: '1.0', updateDataModel: { surfaceId, path: '/', value: { who: 'Ada' } } }];
/** Two pages as the legacy checkpoint stored them, none named on stage: the newest is. */
const CHECKPOINT: Commit = { source: 'checkpoint', baseRevision: 4, at: AT, snapshot: { revision: 5, messages: [...draw('plum', 'Plum plan'), ...draw('trip', 'Trip plan')] as never } };
const facts = { sessionId: SESSION, presentation: { mode: 'direct', activeTools: [] }, observer: null, composition: { configured: false, surfaceId: null, candidateCount: 0, running: false, lastRun: null } };
/** Exo's change as Pi keeps it: in the store first, then recorded. */
const commit = (pages: Pages, store: CommitStore, more: object) => {
  const baseRevision = pages.state.revision, { delta, ...rest } = z.looseObject({ delta: z.looseObject({}) }).parse(more);
  const made: Commit = { source: 'agent', at: AT, baseRevision, ...rest, delta: { baseRevision, revision: baseRevision + 1, messages: [], ...delta } };
  assert.deepEqual(store.append(made), { ok: true }); pages.recorded(made);
};
/** Leaves the pages for other processes, as the page extension does after a change. */
const leave = (home: string, pages: Pages) => { const shared = sharedPages(home); shared.writeVersions(pages.state.versions); shared.write(pages.state, facts); };
/** What a process of its own reads of the pages in `home`. */
const elsewhere = (home: string): unknown => JSON.parse(execFileSync(process.execPath, ['--experimental-transform-types', '--no-warnings', '--input-type=module', '-e',
  `const {sharedPages}=await import(${JSON.stringify(pathToFileURL(join(import.meta.dirname, '../legacy/surface/src/shared-pages.ts')).href)});const s=sharedPages(${JSON.stringify(home)});console.log(JSON.stringify({...s.read(),versions:s.versions()}));`], { encoding: 'utf8' }));

void test('conversation-memory#acceptance-context-focus: another process reads the pages as Pages holds them, after each kind of change', () => {
  const home = join(f.root, 'elsewhere'), store = memoryStore([CHECKPOINT]), pages = openPages(store);
  const same = (earlier: object) => {
    leave(home, pages);
    const { snapshot, revision, stage, epoch, updates, versions } = pages.state;
    assert.deepEqual(elsewhere(home), JSON.parse(JSON.stringify({ snapshot, revision, stage, epoch, updates, versions, earlier, observer: facts.observer, composition: facts.composition })));
  };
  assert.equal(pages.state.stage, 'trip', 'no page named on stage: the newest');
  assert.deepEqual(elsewhere(home), { snapshot: null, revision: 0, stage: null, epoch: 'legacy', updates: [], versions: [], observer: null }, 'no page written yet');
  same({ count: 0, recent: [] });
  commit(pages, store, { delta: { messages: draw('fig', 'Fig plan') }, cards: [{ surface: 'fig', action: 'drew' }] });
  same({ count: 0, recent: [] });
  assert.ok(pages.change({ source: 'edit', surfaceId: 'fig', revision: 6, updates: [{ path: '/who', value: 'Grace ü 🧪' }], mutationId: '00000000-0000-4000-8000-000000000001' }).ok);
  same({ count: 0, recent: [] });
  assert.ok(pages.change({ stage: 'plum' }).ok);
  same({ count: 0, recent: [] });
  commit(pages, store, { delta: { messages: [{ version: '1.0', deleteSurface: { surfaceId: 'fig' } }] }, retired: ['fig'] });
  same({ count: 1, recent: [{ surface: 'fig', title: 'Fig plan' }] });
  assert.ok(pages.change({ clear: true }).ok);
  same({ count: 0, recent: [] });
});

void test('page-messages#acceptance-earlier-version-opens: a version opens as it was, current only as its page\'s latest while live, on stage only when that page is', async () => {
  mkdirSync(join(f.home, 'owner'), { recursive: true });
  writeFileSync(join(f.home, 'owner', 'state.json'), JSON.stringify({ ready: true, sessionFile: `/sessions/${SESSION}.jsonl` }));
  const store = memoryStore(), pages = openPages(store);
  const opens = async (surface: string, revision: number) => { leave(f.home, pages); const v = await f.rpc.surfaceAt({ threadId: 'primary', surface, revision }); return [v.revision, v.title, v.current, v.onStage]; };
  commit(pages, store, { delta: { messages: draw('plum', 'Plum plan') } });
  commit(pages, store, { delta: { messages: draw('fig', 'Fig plan') } });
  assert.deepEqual(await opens('plum', 1), [1, 'Plum plan', true, false]);
  assert.deepEqual(await opens('fig', 2), [2, 'Fig plan', true, true]);
  commit(pages, store, { delta: { messages: [{ version: '1.0', updateComponents: { surfaceId: 'plum', components: [{ id: 'title', component: 'Text', text: '## Plum harvest' }] } }] } });
  assert.deepEqual(await opens('plum', 1), [1, 'Plum plan', false, false], 'an earlier version of the page on stage');
  assert.deepEqual(await opens('plum', 9), [3, 'Plum harvest', true, true], 'the latest at or before the revision asked for');
  assert.deepEqual(await opens('fig', 2), [2, 'Fig plan', true, false]);
  commit(pages, store, { delta: { messages: [{ version: '1.0', deleteSurface: { surfaceId: 'plum' } }] }, retired: ['plum'] });
  assert.deepEqual(await opens('plum', 3), [3, 'Plum harvest', false, false], 'a page no longer live');
  assert.deepEqual(await opens('fig', 2), [2, 'Fig plan', true, true], 'the stage falls back to the page left');
  await assert.rejects(opens('absent', 4), /No version of absent at revision 4/);
});

void test('pages-and-activity#acceptance-exo-block-own-page: each page shows its own latest turn, also in a journal from before a change recorded its cards or its stage', () => {
  const file = join(f.root, 'journal.jsonl');
  let n = 0;
  const message = (body: object) => ({ type: 'message', id: `e${String(++n)}`, message: body });
  const said = (text: string) => message({ role: 'user', content: [{ type: 'text', text }] });
  const ends = (text: string) => message({ role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text }] });
  const changed = (details: object) => message({ role: 'toolResult', toolName: 'update_exosurface', isError: false, details });
  const delta = (surfaceId: string, layout?: object) => ({ messages: [{ version: '1.0', createSurface: { surfaceId, catalogId: CATALOG } }], ...(layout ? { layout } : {}) });
  const latest = (entries: object[], page?: string) => { writeFileSync(file, entries.map(e => `${JSON.stringify(e)}\n`).join('')); const { said: asked, words, ended } = latestTurn(file, page); return [asked, words, ended]; };
  const none = ['', '', false];

  const today = [said('draw plum'), changed({ delta: delta('plum'), cards: [{ surface: 'plum', action: 'drew' }], stage: 'plum' }), ends('Plum drawn.'),
    said('draw fig'), changed({ delta: delta('fig'), cards: [{ surface: 'fig', action: 'drew' }], stage: 'fig' }), ends('Fig drawn.'),
    { type: 'custom', customType: 'exosurface-press', data: { line: 'and the stones?', page: 'plum' } }, said('and the stones?'), ends('Keep them.')];
  assert.deepEqual(latest(today, 'plum'), ['and the stones?', 'Keep them.', true]);
  assert.deepEqual(latest(today, 'fig'), ['draw fig', 'Fig drawn.', true]);
  assert.deepEqual(latest(today, 'absent'), none);
  assert.deepEqual(latest(today), ['and the stones?', 'Keep them.', true]);

  // Before a change recorded its stage: the page its layout named, else the last it created, was on stage for a quiet turn.
  const noStage = [said('draw plum'), changed({ delta: delta('plum'), cards: [{ surface: 'plum', action: 'drew' }] }), ends('Plum drawn.'),
    said('draw fig behind plum'), changed({ delta: delta('fig', { focus: 'plum' }), cards: [{ surface: 'fig', action: 'drew' }] }), ends('Fig drawn.'), said('how many?'), ends('Two.')];
  assert.deepEqual(latest(noStage, 'plum'), ['how many?', 'Two.', true]);
  assert.deepEqual(latest(noStage, 'fig'), ['draw fig behind plum', 'Fig drawn.', true]);
  // Before cards: a drawing turn names no page, so it is on the page that was on stage as it began.
  const noCards = [said('draw plum'), changed({ delta: delta('plum') }), ends('Plum drawn.'), said('how many?'), ends('One.')];
  assert.deepEqual(latest(noCards, 'plum'), ['how many?', 'One.', true]);
  assert.deepEqual(latest(noCards, 'fig'), none);
});
