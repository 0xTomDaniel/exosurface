// #388, seam `Pages (openPages over an in-memory CommitStore)`: a person's edit, press values and Keep, decided, kept and
// become state by Pages; what is refused leaves the state and the store as they were; a reload reads the same state back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide, openPages, type Commit, type CommitStore, type Decision, type Pages } from '../legacy/surface/src/pages.ts';
import type { PageCall } from '../legacy/surface/src/exo-pages.ts';
import { moduleData, moduleIds } from '../legacy/surface/src/workspace.ts';
import { required } from './required.ts';
import { memoryStore } from './commit-stores.ts';
import { LOSSY_TABS, BOUND_V091, boundRead, REFUSED } from './protected-binding.ts';

const MUTATION = '00000000-0000-4000-8000-000000000001', DRAWN = '2026-03-01T09:00:00.000Z';
const CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
/** Two pages Exo drew before A2UI 1.0: "plum" (a title) and "trip" (a title and a text field holding "Ada"). */
const STORED: Commit = { source: 'agent', baseRevision: 0, at: DRAWN, cards: [{ surface: 'plum', action: 'drew' }, { surface: 'trip', action: 'drew' }], delta: { baseRevision: 0, revision: 1, messages: [
  { version: 'v0.9.1', createSurface: { surfaceId: 'plum', catalogId: CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'plum', components: [{ id: 'root', component: 'Column', children: ['title'] }, { id: 'title', component: 'Text', text: 'Plum plan', variant: 'h2' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'plum', path: '/', value: {} } },
  { version: 'v0.9.1', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
  { version: 'v0.9.1', updateComponents: { surfaceId: 'trip', components: [{ id: 'root', component: 'Column', children: ['title', 'who'] }, { id: 'title', component: 'Text', text: 'Trip plan', variant: 'h2' }, { id: 'who', component: 'TextField', label: 'Who', value: { path: '/who' }, variant: 'longText' }] } },
  { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: 'Ada' } } }] } };

const opened = () => { const store = memoryStore([STORED]); return { store, pages: openPages(store) }; };
const typed = (value: unknown, revision = 1) => ({ source: 'edit' as const, surfaceId: 'trip', revision, updates: [{ path: '/who', value }], mutationId: MUTATION });
const keep = (surfaceId: string, revision: number) => ({ source: 'edit' as const, surfaceId, revision, updates: [], mutationId: MUTATION, keep: true as const });
const accepted = (decision: Decision) => { assert.ok(decision.ok, decision.ok ? '' : decision.reason); return decision; };
const reason = (decision: Decision) => decision.ok ? 'accepted' : decision.reason;
const who = (pages: Pages) => moduleData(required(pages.state.snapshot, 'the pages'), 'trip')?.['who'];
type Asked = Omit<PageCall, 'source' | 'baseRevision'>;
const asks = (pages: Pages, asked: Asked, baseRevision = pages.state.revision): PageCall => ({ source: 'agent', baseRevision, ...asked });
/** Exo's call as Pi keeps it: proposed, its result written to the store, then recorded. Answers what the result says. */
const exo = (pages: Pages, store: CommitStore, asked: Asked) => {
  const { commit, state, said } = accepted(pages.propose(asks(pages, asked)));
  assert.deepEqual(store.append(commit), { ok: true }); pages.recorded(commit);
  assert.deepEqual(read(pages.state), read(state));
  return said;
};
const draw = (ref: string) => `- region "${ref}" [ref=${ref}]:\n  - heading "${ref}" [ref=title]`;
const line = (text: string) => `- text [ref=line]: ${text}`;
const live = (pages: Pages) => moduleIds(required(pages.state.snapshot, 'the pages'));
/** Everything but the catch-up window, which a reload starts anew. */
const read = ({ snapshot, revision, stage, versions, earlier }: Pages['state']) => ({ snapshot, revision, stage, versions, earlier });
/** Refuses `change` with `why`, the state and the store as they were. */
const refuses = (pages: Pages, store: CommitStore, change: Parameters<Pages['change']>[0], why: string | RegExp) => {
  const state = pages.state, kept = store.read(), said = reason(pages.change(change));
  if (typeof why === 'string') assert.equal(said, why); else assert.match(said, why);
  assert.equal(pages.state, state); assert.deepEqual(store.read(), kept);
};

void test('page-messages#acceptance-earlier-page-press: a press\'s typed value on a page stored in v0.9.1 is kept whole, as a version, and reads the same after a reload', () => {
  const { store, pages } = opened(), value = 'Line α 🧪 e\u0301\n'.repeat(90);
  const before = JSON.stringify(pages.state.snapshot), first = required(pages.state.snapshot, 'the pages');
  accepted(pages.change({ ...typed(value), source: 'press' }));
  assert.equal(JSON.stringify(first), before);
  assert.equal(who(pages), value);
  assert.deepEqual(pages.state.versions.map(v => [v.surface, v.revision, v.action]), [['plum', 1, 'drew'], ['trip', 1, 'drew'], ['trip', 2, 'changed']]);
  const kept = required(store.read().at(-1), 'the commit');
  assert.deepEqual({ ...kept, at: '' }, { source: 'press', baseRevision: 1, at: '', journal: { mutationId: MUTATION }, delta: { baseRevision: 1, revision: 2, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/who', value } }] } });
  const live = read(pages.state); pages.reload();
  assert.deepEqual(read(pages.state), live);
});

void test('page-messages#acceptance-earlier-page-press: a stale, unoffered, empty or oversize edit is refused in the person\'s words, nothing changed or kept', () => {
  const { store, pages } = opened();
  accepted(pages.change(typed('Grace')));
  const at = (value: unknown) => typed(value, 2), many = (count: number) => ({ ...at(''), updates: Array.from({ length: count }, () => ({ path: '/who', value: 'x' })) });
  refuses(pages, store, typed('Late'), 'stale_revision 2');
  refuses(pages, store, { ...at('x'), updates: [{ path: '/other', value: 'x' }] }, 'Only offered inputs can be edited');
  refuses(pages, store, at(7), 'Submitted value outside offered input contract');
  refuses(pages, store, many(0), 'Invalid page edit. Nothing was changed or sent.');
  refuses(pages, store, many(17), 'Invalid page edit. Nothing was changed or sent.');
  refuses(pages, store, at('x'.repeat(16385)), 'The typed text is 16385 characters; a page input holds at most 16384. Nothing was changed or sent.');
  refuses(pages, store, { ...at(''), updates: [{ path: '/who', value: 'y'.repeat(10000) }, { path: '/who', value: 'z'.repeat(10000) }] }, 'Page command exceeds 20000 serialized UTF-16 units. Nothing was changed or sent.');
  accepted(pages.change(many(16)));
  assert.equal(pages.state.revision, 3);
  // The surface as a whole holds 40 KB: an edit within its own bounds that runs past it is refused too.
  exo(pages, store, { snapshot: `- region "Log" [ref=log]:\n${['a', 'b', 'c', 'd'].map(r => `  - text [ref=${r}]: ${'x'.repeat(8000)}`).join('\n')}` });
  refuses(pages, store, typed('中'.repeat(4000), 4), /exceeds 40KB/);
  accepted(pages.change(typed('remembered', 4)));
  assert.equal(who(pages), 'remembered');
});

void test('pages-and-activity#acceptance-keep: Keep marks the page once, holds through later changes and a reload; a stale Keep or one of no page is refused', () => {
  const { store, pages } = opened(), kept = () => pages.state.snapshot?.kept;
  accepted(pages.change(keep('plum', 1)));
  assert.deepEqual(kept(), ['plum']);
  assert.equal(pages.state.versions.length, 2, 'Keep makes no page version');
  refuses(pages, store, keep('trip', 1), 'stale_revision 2');
  refuses(pages, store, keep('absent', 2), 'Invalid Keep');
  accepted(pages.change(keep('plum', 2)));
  assert.deepEqual(kept(), ['plum']);
  exo(pages, store, { snapshot: '- region "Garden" [ref=garden]:\n  - heading "Garden" [ref=title]' });
  assert.deepEqual(kept(), ['plum']);
  pages.reload();
  assert.deepEqual(kept(), ['plum']);
});

void test('page-messages#acceptance-earlier-kept-refresh: a kept page stored in v0.9.1 takes Exo\'s update in place, still kept; its earlier version stays readable', () => {
  const { store, pages } = opened();
  accepted(pages.change(keep('plum', 1)));
  exo(pages, store, { edits: [{ surface: 'plum', ref: 'title', op: 'insertAfter', lines: '- text [ref=stones]: Buy plum stones' }] });
  for (const when of ['live', 'reloaded']) {
    assert.deepEqual(pages.state.snapshot?.kept, ['plum'], when);
    assert.equal(pages.read('plum', 3), 'Page plum, version 3 (as committed then; the surface is at revision 3):\n- region [ref=plum]:\n  - heading "Plum plan" [ref=title]\n  - text [ref=stones]: Buy plum stones', when);
    assert.equal(pages.read('plum', 1), 'Page plum, version 1 (as committed then; the surface is at revision 3):\n- region [ref=plum]:\n  - heading "Plum plan" [ref=title]', when);
    pages.reload();
  }
});

void test('page-messages#acceptance-version-identity: Exo draws, edits by ref and withdraws: each is a version read by page and revision, the stage follows, and a reload reads the same', () => {
  const { store, pages } = opened();
  assert.equal(pages.state.stage, 'trip');
  assert.equal(exo(pages, store, { snapshot: `${draw('garden')}\n  ${line('Dig.')}` }), 'Surface revision 2: drew page garden. On stage: garden.');
  // An edit leaves the stage where it is, unless the call names another; a named one beside goes along.
  assert.equal(exo(pages, store, { edits: [{ surface: 'plum', ref: 'title', op: 'insertAfter', lines: line('Stones.') }] }), 'Surface revision 3: edited page plum. On stage: garden.');
  assert.equal(exo(pages, store, { edits: [{ surface: 'garden', ref: 'line', op: 'replace', lines: line('Plant.') }], focus: 'trip', beside: ['garden'] }), 'Surface revision 4: edited page garden. On stage: trip.');
  assert.deepEqual(pages.state.snapshot?.layout, { focus: 'trip', beside: ['garden'] });
  // The page on stage withdrawn: the one beside it comes on stage.
  assert.equal(exo(pages, store, { delete: ['trip'] }), 'Surface revision 5: withdrew page trip. On stage: garden.');
  assert.equal(exo(pages, store, { snapshot: draw('lime'), edits: [{ surface: 'plum', ref: 'line', op: 'remove' }], delete: ['garden'] }), 'Surface revision 6: drew page lime; edited page plum; withdrew page garden. On stage: plum.');
  assert.equal(pages.state.stage, 'plum');
  assert.deepEqual(pages.state.versions.slice(2).map(v => [v.surface, v.revision, v.action]), [['garden', 2, 'drew'], ['plum', 3, 'edited'], ['garden', 4, 'edited'], ['trip', 5, 'withdrawn'], ['lime', 6, 'drew'], ['plum', 6, 'edited'], ['garden', 6, 'withdrawn']]);
  assert.deepEqual(pages.state.earlier, [], 'a withdrawn page is not offered again');
  const held = read(pages.state);
  for (const when of ['live', 'reloaded']) {
    assert.deepEqual(read(pages.state), held, when);
    assert.equal(pages.read('garden', 2), 'Page garden, version 2 (as committed then; the surface is at revision 6):\n- region [ref=garden]:\n  - heading "garden" [ref=title]\n  - text [ref=line]: Dig.', when);
    assert.equal(pages.read(), 'Revision 6.\n- region [ref=lime]:\n  - heading "lime" [ref=title]\n- region [ref=plum]:\n  - heading "Plum plan" [ref=title]', when);
    pages.reload();
  }
  assert.equal(exo(pages, store, { delete: ['plum', 'lime'] }), 'Surface revision 7: withdrew page plum, lime.');
  assert.equal(pages.state.stage, null);
  assert.equal(pages.read('lime'), 'No pages on the surface (revision 7).');
});

void test('page-messages#acceptance-version-identity: a ninth page slides the least recently changed one into history, never a kept page, the one on stage or one beside; editing it brings it back', () => {
  const { store, pages } = opened();
  for (const ref of ['a', 'b', 'c', 'd', 'e', 'f']) exo(pages, store, { snapshot: draw(ref) });
  accepted(pages.change(keep('plum', 7)));
  assert.deepEqual(live(pages), ['plum', 'trip', 'a', 'b', 'c', 'd', 'e', 'f']);
  // plum is kept, trip goes beside, a is what the call puts on stage: b is the oldest left.
  assert.equal(exo(pages, store, { snapshot: draw('g'), focus: 'a', beside: ['trip'] }), 'Surface revision 9: drew page g. On stage: a.');
  assert.deepEqual(live(pages), ['plum', 'trip', 'a', 'c', 'd', 'e', 'f', 'g']);
  assert.deepEqual(pages.state.earlier.map(v => [v.surface, v.revision]), [['b', 3]]);
  assert.deepEqual(pages.state.versions.slice(-2).map(v => [v.surface, v.revision, v.action]), [['g', 9, 'drew'], ['b', 9, 'retired']]);
  assert.equal(pages.read('b'), 'From history (not on the surface now; editing or redrawing it brings it back):\n- region [ref=b]:\n  - heading "b" [ref=title]');
  const held = read(pages.state); pages.reload(); assert.deepEqual(read(pages.state), held);
  // Back by an edit that puts it on stage alone: trip, no longer beside, is the oldest left.
  assert.equal(exo(pages, store, { edits: [{ surface: 'b', ref: 'title', op: 'insertAfter', lines: line('Back.') }], focus: 'b', beside: [] }), 'Surface revision 10: edited page b. On stage: b.');
  assert.deepEqual(live(pages), ['plum', 'a', 'c', 'd', 'e', 'f', 'g', 'b']);
  assert.deepEqual(pages.state.earlier.map(v => v.surface), ['trip']);
});

void test('page-messages#acceptance-version-identity: a refused call of Exo\'s says why in plain words, and one proposed but never recorded changes nothing either', () => {
  const { store, pages } = opened();
  exo(pages, store, { snapshot: draw('garden') });
  const no = (asked: Asked, why: string, from?: number) => { refuses(pages, store, asks(pages, asked, from), why); };
  no({ snapshot: draw('late') }, 'stale baseRevision 1; the surface is at revision 2 (see the outline)', 1);
  no({}, 'Nothing to change: give snapshot, edits or delete');
  no({ edits: [{ surface: 'garden', ref: 'absent', op: 'remove' }] }, 'No ref absent in page garden');
  no({ edits: [{ surface: 'absent', ref: 'title', op: 'remove' }] }, 'No page absent on the surface or in its history');
  no({ snapshot: draw('garden'), edits: [{ surface: 'garden', ref: 'title', op: 'remove' }] }, 'Page garden is both redrawn and edited; do one');
  no({ delete: ['absent'] }, 'No page absent to delete');
  no({ snapshot: draw('late'), focus: 'absent' }, 'layout.focus/beside must name existing surfaces');
  no({ snapshot: draw('late'), focus: 'not a ref' }, 'Page rejected: layout.focus: Invalid');
  no({ snapshot: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map(draw).join('\n') }, 'Canvas bound exceeded by the surfaces in this call alone; split it into smaller surfaces');
  const state = pages.state, kept = store.read();
  accepted(pages.propose(asks(pages, { snapshot: draw('lost') })));
  assert.equal(pages.state, state); assert.deepEqual(store.read(), kept);
  assert.throws(() => pages.read('lost'), /^Error: No page lost on the surface or in its history$/);
  assert.throws(() => pages.read('garden', 3), /^Error: No version 3 of page garden; its versions: 2$/);
  assert.throws(() => pages.read(undefined, 2), /^Error: Name the page whose version to read$/);
  // The next call is made from the same revision.
  assert.equal(exo(pages, store, { snapshot: draw('next') }), 'Surface revision 3: drew page next. On stage: next.');
});

void test('page-messages#acceptance-loss-refused: a change that would lose a title that follows an input is refused whole, naming both; the page still reads as it was', () => {
  const store = memoryStore([{ source: 'agent', baseRevision: 0, at: DRAWN, delta: { baseRevision: 0, revision: 1, messages: [...BOUND_V091] } }]), pages = openPages(store);
  const was = `Revision 1.\n${boundRead('Ada', 'Three days in Lisbon.')}`;
  assert.equal(pages.read('trip'), was);
  refuses(pages, store, asks(pages, { snapshot: draw('other'), edits: [LOSSY_TABS] }), REFUSED);
  assert.equal(pages.read('trip'), was);
  pages.reload(); assert.equal(pages.read('trip'), was);
});

void test('page-messages#acceptance-version-identity: page messages already made (the older page tool, the clone\'s observer) are admitted as A2UI 1.0, or refused whole', () => {
  const { store, pages } = opened(), set = (value: unknown, baseRevision = 1) => ({ source: 'agent' as const, delta: { baseRevision, revision: baseRevision + 1, messages: [{ version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/who', value } }] } });
  refuses(pages, store, set('Late', 0), 'Stale/nonsequential delta');
  refuses(pages, store, set(7), 'Submitted value outside offered input contract');
  const made = accepted(pages.change({ ...set('Grace'), source: 'observer', journal: { runId: MUTATION } }));
  assert.deepEqual({ ...made.commit, at: '' }, { source: 'observer', baseRevision: 1, at: '', journal: { runId: MUTATION }, delta: { baseRevision: 1, revision: 2, messages: [{ version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/who', value: 'Grace' } }] } });
  assert.equal(who(pages), 'Grace');
});

void test('pages-and-activity#acceptance-keep: a reload reads back the state every kind of commit made live, with nothing to catch up on; a clear drops what came before', () => {
  const { store, pages } = opened(), epoch = pages.state.epoch;
  const same = () => { const live = read(pages.state); pages.reload(epoch); assert.deepEqual(read(pages.state), live); assert.deepEqual([pages.state.epoch, pages.state.updates], [epoch, []]); };
  accepted(pages.change(typed('Grace'))); accepted(pages.change(keep('plum', 2)));
  assert.deepEqual(pages.state.updates.map(d => d.revision), [2, 3]); assert.equal(pages.state.epoch, epoch);
  accepted(pages.change({ stage: 'plum' }));
  const slid: Commit = { source: 'agent', baseRevision: 4, at: DRAWN, retired: ['trip'], delta: { baseRevision: 4, revision: 5, messages: [{ version: '1.0', deleteSurface: { surfaceId: 'trip' } }] } };
  assert.deepEqual(store.append(slid), { ok: true }); pages.recorded(slid);
  assert.deepEqual(pages.state.earlier.map(v => [v.surface, v.revision]), [['trip', 2]]);
  same();
  accepted(pages.change({ clear: true }));
  assert.notEqual(pages.state.epoch, epoch);
  assert.deepEqual(read(pages.state), { snapshot: { revision: 6, messages: [] }, revision: 6, stage: null, versions: [], earlier: [] });
  same();
  pages.reload(); assert.notEqual(pages.state.epoch, epoch);
});

void test('page-messages#acceptance-earlier-page-press: two Pages over one store: the second\'s stale change is refused by the store, nothing moved, and accepted after a reload', () => {
  const { store, pages: first } = opened(), second = openPages(store);
  accepted(first.change(typed('Grace')));
  refuses(second, store, typed('Hedy'), 'stale_revision 2');
  assert.equal(who(second), 'Ada');
  second.reload();
  accepted(second.change(typed('Hedy', 2)));
  assert.equal(who(second), 'Hedy');
});

void test('page-messages#acceptance-earlier-page-press: a store that saves in its own asynchronous update: the state moves only at recorded, never when the update refuses', async () => {
  const { store, pages } = opened();
  const save = async (commit: Commit) => { await Promise.resolve(); return store.append(commit); };
  const before = pages.state, { commit, state } = accepted(pages.propose(typed('Grace')));
  assert.equal(pages.state, before); assert.equal(store.read().length, 1);
  assert.deepEqual(await save(commit), { ok: true });
  assert.equal(pages.state, before);
  pages.recorded(commit);
  assert.deepEqual(pages.state, state); assert.equal(who(pages), 'Grace');
  // Recorded a second time it no longer follows: thrown, unchanged.
  const now = pages.state;
  assert.throws(() => { pages.recorded(commit); }, /made from revision 1 does not follow revision 2/);
  assert.equal(pages.state, now);
  // Another writer saves first: the update refuses, and Pages has not moved.
  const late = accepted(pages.propose(typed('Mary', 2)));
  accepted(openPages(store).change(typed('Hedy', 2)));
  assert.deepEqual(await save(late.commit), { ok: false, reason: 'stale_revision 3' });
  assert.equal(pages.state, now);
});

void test('page-messages#acceptance-earlier-page-press: a store that throws passes its error on, the state unchanged', () => {
  const held = memoryStore([STORED]), pages = openPages({ read: () => held.read(), append() { throw new Error('disk full'); } }), before = pages.state;
  assert.throws(() => pages.change(typed('Grace')), /^Error: disk full$/);
  assert.equal(pages.state, before);
});

// #390: the person brings back a version, puts the page a send or press came from on stage, clears the surface.
const back = (surfaceId: string, revision: number, ...updates: { path: string; value: unknown }[]) => ({ restore: { surfaceId, revision, updates, mutationId: MUTATION } });
/** A reload reads back what was live, whatever changed last. */
const reloads = (pages: Pages) => { const now = read(pages.state); pages.reload(); assert.deepEqual(read(pages.state), now); };

void test('page-messages#acceptance-earlier-version-opens: a version of a page still on the surface comes back as it was, on stage, with and without edits, and Exo is told what changed', () => {
  const { store, pages } = opened();
  accepted(pages.change(typed('Grace')));
  accepted(pages.change(back('trip', 1)));
  assert.equal(who(pages), 'Ada'); assert.equal(pages.state.snapshot?.layout?.focus, 'trip'); assert.deepEqual(live(pages), ['plum', 'trip']);
  accepted(pages.change({ restore: { ...back('trip', 2, { path: '/who', value: 'Mary' }).restore, announced: true } }));
  assert.equal(who(pages), 'Mary');
  assert.deepEqual(pages.state.versions.slice(2).map(v => [v.surface, v.revision, v.action]), [['trip', 2, 'changed'], ['trip', 3, 'brought back'], ['trip', 4, 'brought back']]);
  const facts = store.read().slice(2).map(c => 'journal' in c ? c.journal : undefined), from = required(pages.state.versions[2], 'the edited version').at;
  assert.deepEqual(facts, [
    { mutationId: MUTATION, surfaceId: 'trip', fromRevision: 1, at: DRAWN, title: 'Trip plan', changes: [], retired: [], announced: false },
    { mutationId: MUTATION, surfaceId: 'trip', fromRevision: 2, at: from, title: 'Trip plan', changes: ['- trip · Who [ref=who]: Mary'], retired: [], announced: true }]);
  // A version a press made comes back whole, every character, and the surface it is brought back onto is not altered.
  const value = 'Line α 🧪 e\u0301\n'.repeat(90);
  accepted(pages.change({ ...typed(value, 4), source: 'press' })); accepted(pages.change(back('trip', 1)));
  const held = pages.state.snapshot, before = JSON.stringify(held);
  accepted(pages.change(back('trip', 5)));
  assert.equal(who(pages), value); assert.equal(JSON.stringify(held), before);
  reloads(pages);
});

void test('page-messages#acceptance-earlier-version-opens: a page in history comes back, with and without edits; an unknown version or an edit of nothing it offers is refused, nothing changed or kept', () => {
  for (const [updates, value] of [[[], 'Ada'], [[{ path: '/who', value: 'Mary' }], 'Mary']] as const) {
    const { store, pages } = opened();
    exo(pages, store, { delete: ['trip'] });
    assert.deepEqual(live(pages), ['plum']);
    refuses(pages, store, back('trip', 0), 'No version of trip at revision 0');
    refuses(pages, store, back('trip', 1, { path: '/other', value: 'x' }), 'Only offered inputs can be edited');
    refuses(pages, store, back('trip', 1, { path: '/who', value: 7 }), 'Submitted value outside offered input contract');
    refuses(pages, store, { restore: { ...back('trip', 1).restore, mutationId: 'none' } }, 'Invalid bring-back');
    accepted(pages.change(back('trip', 1, ...updates)));
    assert.deepEqual(live(pages), ['plum', 'trip']); assert.equal(who(pages), value); assert.deepEqual(pages.state.earlier, []);
    reloads(pages);
  }
});

void test('page-messages#acceptance-earlier-version-opens: brought back onto a full surface, the oldest page not kept slides into history', () => {
  const { store, pages } = opened();
  exo(pages, store, { delete: ['trip'] });
  accepted(pages.change(keep('plum', 2)));
  for (const ref of ['a', 'b', 'c', 'd', 'e', 'f', 'g']) exo(pages, store, { snapshot: draw(ref) });
  assert.deepEqual(live(pages), ['plum', 'a', 'b', 'c', 'd', 'e', 'f', 'g']);
  accepted(pages.change(back('trip', 1)));
  assert.deepEqual(live(pages), ['plum', 'b', 'c', 'd', 'e', 'f', 'g', 'trip']);
  assert.deepEqual(pages.state.earlier.map(v => v.surface), ['a']);
  assert.deepEqual(pages.state.versions.slice(-2).map(v => [v.surface, v.action]), [['trip', 'brought back'], ['a', 'retired']]);
  reloads(pages);
});

void test('pages-and-activity#acceptance-exo-block-sent-page: the page a send came from goes on stage and stays there; one that is only the newest is put there too; one not on the surface is refused', () => {
  const { store, pages } = opened(), layout = (of = pages) => of.state.snapshot?.layout;
  // Stored with no stage, the newest page is in view only for being the newest: a send from it is still kept as a stage.
  const bare = memoryStore([{ source: 'checkpoint', baseRevision: 0, at: DRAWN, snapshot: { revision: 1, messages: required(pages.state.snapshot, 'the pages').messages, incremental: true } }]), stored = openPages(bare);
  assert.equal(layout(stored), undefined);
  accepted(stored.change({ stage: 'trip' }));
  assert.equal(layout(stored)?.focus, 'trip'); assert.equal(stored.state.revision, 2); reloads(stored);
  // From another page, which until now was shown beside.
  accepted(pages.change({ stage: 'trip' }));
  accepted(pages.change({ source: 'agent', delta: { baseRevision: 2, revision: 3, messages: [], layout: { focus: 'trip', beside: ['plum'], columns: 2 } } }));
  accepted(pages.change({ stage: 'plum' }));
  assert.deepEqual(layout(), { focus: 'plum', columns: 2 });
  assert.equal(pages.state.versions.length, 2, 'a stage makes no page version');
  accepted(pages.change(typed('Grace', 4)));
  assert.equal(layout()?.focus, 'plum', 'values typed on another page leave it on stage');
  exo(pages, store, { delete: ['trip'] });
  refuses(pages, store, { stage: 'trip' }, 'The initiating page must be brought back before sending');
  refuses(openPages(memoryStore()), memoryStore(), { stage: 'trip' }, 'The initiating page must be brought back before sending');
  reloads(pages);
});

void test('page-messages#acceptance-earlier-version-opens: a clear leaves no page and no version to bring back, live and after a reload; the next page starts anew', () => {
  const { store, pages } = opened();
  accepted(pages.change({ clear: true }));
  for (const when of ['live', 'reloaded']) {
    assert.deepEqual(read(pages.state), { snapshot: { revision: 2, messages: [] }, revision: 2, stage: null, versions: [], earlier: [] }, when);
    refuses(pages, store, back('trip', 1), 'No version of trip at revision 1');
    pages.reload();
  }
  exo(pages, store, { snapshot: draw('garden') });
  assert.deepEqual(pages.state.versions.map(v => [v.surface, v.revision]), [['garden', 3]]);
});

void test('page-messages#acceptance-earlier-version-opens: the check before a press or an edit, on the pages as the server reads them, gives the revision and the refusal words of the commit', () => {
  const { store, pages } = opened();
  exo(pages, store, { delete: ['trip'] });
  // The server reads the surface and its versions back from the files that carry them.
  const held = () => JSON.parse(JSON.stringify({ snapshot: pages.state.snapshot, versions: pages.state.versions })) as Parameters<typeof decide>[0];
  const refusedAlike = (change: Parameters<typeof decide>[1], why: string) => { assert.throws(() => decide(held(), change), { message: why }); refuses(pages, store, change, why); };
  refusedAlike(back('trip', 0), 'No version of trip at revision 0');
  refusedAlike(back('trip', 1, { path: '/other', value: 'x' }), 'Only offered inputs can be edited');
  refusedAlike(back('trip', 1, { path: '/who', value: 'x'.repeat(16385) }), 'The typed text is 16385 characters; a page input holds at most 16384. Nothing was changed or sent.');
  refusedAlike(typed('Late'), 'stale_revision 2');
  refusedAlike({ stage: 'trip' }, 'The initiating page must be brought back before sending');
  // A whole press on a page in history, checked before its first change: brought back, then its typed value.
  const brought = decide(held(), back('trip', 1)).next, pressed = decide({ snapshot: brought, versions: [] }, { ...typed('Mary', 3), source: 'press' }).next;
  assert.deepEqual([brought.revision, pressed.revision], [3, 4]);
  accepted(pages.change(back('trip', 1))); assert.deepEqual(pages.state.snapshot, brought);
  accepted(pages.change({ ...typed('Mary', 3), source: 'press' })); assert.deepEqual(pages.state.snapshot, pressed);
});
