// #405, #406, #407, seam `TurnRules (openTurnRules over Pages with an in-memory CommitStore)`: what Exo's two page tools do, what Exo
// is told the person changed, what can be drawn while Exo writes a page call, part by part, and when Exo's ending goes back. How
// a drawing reaches the person's view: test/drawing.test.ts. How the Pi hook sends an ending back: test/closing-remark.test.ts. Every
// word Exo is told over one conversation: test/exo-told.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { validateToolArguments } from '@earendil-works/pi-ai';
import type { PageCall } from '../legacy/surface/src/exo-pages.ts';
import { openPages, type Change, type Commit } from '../legacy/surface/src/pages.ts';
import { openTurnRules, type Drawing, type TurnRules } from '../legacy/surface/src/turn-rules.ts';
import { memoryStore } from './commit-stores.ts';
import { BOUND_V091, LOSSY_TABS, REFUSED } from './protected-binding.ts';

const CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
/** Pages at revision 1, where Exo has drawn "plum", and the rules over them. `exo` keeps a call of Exo's as a host does,
 *  `person` a change of the person's, whose commit it gives. */
const surface = () => {
  const store = memoryStore(), pages = openPages(store), rules = openTurnRules(pages);
  const exo = (args: Omit<Parameters<TurnRules['tools']['update']['run']>[0], 'baseRevision'>) => { const { commit } = rules.tools.update.run({ baseRevision: pages.state.revision, ...args }); assert.deepEqual(store.append(commit), { ok: true }); rules.saved(commit); };
  const person = (change: Change) => { const made = pages.change(change); assert.ok(made.ok, made.ok ? '' : made.reason); return made.commit; };
  exo({ snapshot: '- region "Plum" [ref=plum]:\n  - text: Ripe' });
  return { pages, rules, exo, person };
};
const opened = () => surface().rules;
const TRIP = '- region "Trip" [ref=trip]:\n  - textbox "Who" [ref=who]: Ada\n  - text [ref=step]: Pack.';
const MUTATION = '00000000-0000-4000-8000-000000000001';
const typed = (value: string, revision: number, source: 'edit' | 'press' = 'edit') => ({ source, surfaceId: 'trip', revision, updates: [{ path: '/who', value }], mutationId: MUTATION });
/** What Exo receives for an update call: Pi's own check against the tool's parameters, then run; a throw's message from either. */
const told = ({ tools: { update: { run, ...tool } } }: TurnRules, args: object) => {
  try { return run(validateToolArguments(tool, { type: 'toolCall', id: 'call', name: tool.name, arguments: { ...args } }) as Parameters<typeof run>[0]).said; }
  catch (e) { return e instanceof Error ? e.message : String(e); }
};
const page = (id: string) => ({ id, tool: 'update_exosurface' }), older = (id: string) => ({ id, tool: 'apply_workspace' });
/** The texts a drawing shows, null for none. */
const texts = (drawing: Drawing | null) => drawing ? pageMessages.parse(drawing.messages).flatMap(m => m.updateComponents?.components ?? []).flatMap(c => c.text ?? []) : null;
const pageMessages = z.array(z.looseObject({ updateComponents: z.looseObject({ components: z.array(z.looseObject({ text: z.string().optional() })) }).optional() }));
const FIRST = '{"baseRevision":1,"snapshot":"- region \\"Trip\\" [ref=trip]:\\n  - text: Pack\\n';

void test('rule: drawing while Exo writes: complete lines only, each once, as page messages from the revision Exo writes from', () => {
  const rules = opened();
  assert.equal(rules.drawing(page('a'), '{"baseRevision":1,"snapshot":"- region \\"Tr'), null);
  assert.equal(rules.drawing(page('a'), 'ip\\" [ref=trip]:\\'), null);
  assert.equal(rules.drawing(page('a'), 'n  - text [ref=one]: Pack\\n  - te')?.baseRevision, 1);
  assert.equal(rules.drawing(page('a'), 'xt [ref=two]: Le'), null);
  assert.deepEqual(rules.drawing(page('a'), 'ave"'), { baseRevision: 1, messages: [
    { version: '1.0', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
    { version: '1.0', updateComponents: { surfaceId: 'trip', components: [{ id: 'root', component: 'Column', children: ['trip__title', 'one', 'two'] }, { id: 'trip__title', component: 'Text', text: '## Trip' }, { id: 'one', component: 'Text', text: 'Pack' }, { id: 'two', component: 'Text', text: 'Leave' }] } },
    { version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/', value: {} } }] });
  assert.equal(rules.drawing(page('a'), '}'), null);
});

void test('rule: drawing while Exo writes: the older page tool by complete message and component, no other tool', () => {
  const rules = opened(), create = `{"version":"1.0","createSurface":{"surfaceId":"trip","catalogId":"${CATALOG}"}}`;
  assert.equal(rules.drawing(older('a'), `{"baseRevision":1,"messages":[${create}`), null);
  assert.equal(rules.drawing(older('a'), ',')?.messages.length, 1);
  assert.deepEqual(texts(rules.drawing(older('a'), '{"version":"1.0","updateComponents":{"surfaceId":"trip","components":[{"id":"root","component":"Column","children":["one"]},{"id":"one","component":"Text","text":"Pack"},{"id":"tw')), ['Pack']);
  assert.equal(rules.drawing({ id: 'b', tool: 'read_exosurface' }, FIRST), null);
});

void test('rule: drawing while Exo writes: nothing for a call made from an old revision', () => {
  const rules = opened();
  assert.equal(rules.drawing(page('a'), FIRST.replace('1', '0')), null);
  assert.equal(rules.drawing(page('a'), '  - text: Leave\\n"}'), null);
});

void test('rule: drawing while Exo writes: a part that does not check out draws nothing, so the last drawing stays, until the call checks out again', () => {
  const rules = opened();
  assert.deepEqual(texts(rules.drawing(page('a'), FIRST)), ['## Trip', 'Pack']);
  assert.equal(rules.drawing(page('a'), '  - table \\"Costs\\":\\n'), null);
  assert.deepEqual(texts(rules.drawing(page('a'), '    - row [header]: Item | Cost\\n    - row: Boat | 40\\n  - text: Leave\\n')), ['## Trip', 'Pack', 'Leave']);
  assert.equal(rules.drawing(page('a'), '  - gizmo: x\\n'), null);
  assert.equal(rules.drawing(page('a'), '  - text: After\\n"}'), null);
});

void test('rule: drawing while Exo writes: at most four calls are read until drawn(), which forgets them all', () => {
  const rules = opened();
  for (const id of ['a', 'b', 'c', 'd']) assert.ok(rules.drawing(page(id), FIRST), id);
  assert.equal(rules.drawing(page('e'), FIRST), null);
  assert.deepEqual(texts(rules.drawing(page('d'), '  - text: Leave\\n')), ['## Trip', 'Pack', 'Leave']);
  rules.drawn();
  assert.equal(rules.drawing(page('d'), '  - text: Later\\n'), null);
  assert.deepEqual(texts(rules.drawing(page('e'), FIRST)), ['## Trip', 'Pack']);
});

const REVISION = "baseRevision accepts a whole number 0 or more, the surface's current revision (0 if the surface is empty; read_exosurface shows it).", OPS = 'op accepts replace, insertAfter, insertInto or remove.';
void test('page-messages#acceptance-loss-refused: a malformed update call, or one that would lose a followed title, is refused in plain words, argument by argument; no page and no version changes', () => {
  const pages = openPages(memoryStore([{ source: 'agent', baseRevision: 0, at: '2026-03-01T09:00:00.000Z', delta: { baseRevision: 0, revision: 1, messages: [...BOUND_V091] } }])), rules = openTurnRules(pages), before = pages.state;
  const snapshot = '- region "Week" [ref=week]:\n  - heading "Week" [ref=title]', edit = (e: object) => ({ baseRevision: 1, edits: [e] });
  const refusals: [object, string][] = [
    [{ snapshot }, `baseRevision is missing; ${REVISION}`],
    [{ baseRevision: -1, snapshot }, `baseRevision -1 is not a revision; ${REVISION}`],
    [{ baseRevision: 1.5, snapshot }, `baseRevision 1.5 is not a revision; ${REVISION}`],
    [edit({ page: 'trip', ref: 'title', op: 'bogus', lines: '- heading "x" [ref=title]' }), `edit 1 (ref title on page trip): op "bogus" is not an edit operation; ${OPS}`],
    [edit({ page: 'trip', ref: 'title' }), `edit 1 (ref title on page trip): op is missing; ${OPS}`],
    [edit({ page: 'trip', op: 'remove' }), 'edit 1 (on page trip): ref is missing; ref accepts the ref of the line the edit changes, as the page shows it.'],
    [edit({ ref: 'title', op: 'remove' }), 'edit 1 (ref title): page is missing; page accepts the ref of the page the edit changes.'],
  ];
  for (const [args, why] of refusals) assert.equal(told(rules, args), `update_exosurface not applied: ${why}`);
  const { surface: page, ...lossy } = LOSSY_TABS;
  assert.match(told(rules, { baseRevision: 1, edits: [{ page, ref: 'intro', op: 'remove' }, { page, ...lossy }] }), REFUSED);
  assert.equal(pages.state, before);
});

void test('page-messages#acceptance-read-round-trip: what Exo reads of every page, written back in one call, leaves each page reading the same, with what the person typed', () => {
  const { pages, rules, exo, person } = surface(), { tools } = rules;
  exo({ snapshot: TRIP }); person(typed('Grace', 2));
  const read = tools.read.run({}).said, text = read.slice(read.indexOf('\n') + 1);
  assert.equal(read, 'Revision 3.\n- region "Plum" [ref=plum]:\n  - text [ref=t1]: Ripe\n- region "Trip" [ref=trip]:\n  - textbox "Who" [ref=who]: Grace\n  - text [ref=step]: Pack.');
  const made = tools.update.run({ baseRevision: 3, snapshot: text });
  assert.equal(made.said, 'Surface revision 4: drew page plum, trip. On stage: trip.');
  assert.equal(pages.state.revision, 3, 'a call only proposes: the host keeps it');
  rules.saved(made.commit);
  assert.equal(tools.read.run({}).said, `Revision 4.\n${text}`);
});

void test('page-messages#acceptance-read-earlier-version: Exo reads a version as it was committed, none of the person\'s and Exo\'s later changes in it', () => {
  const { rules: { tools }, exo, person } = surface();
  exo({ snapshot: TRIP }); person(typed('Grace', 2)); exo({ edits: [{ page: 'trip', ref: 'step', op: 'replace', lines: '- text [ref=step]: Leave.' }] });
  assert.equal(tools.read.run({ page: 'trip', version: 2 }).said, 'Page trip, version 2 (as committed then; the surface is at revision 4):\n- region "Trip" [ref=trip]:\n  - textbox "Who" [ref=who]: Ada\n  - text [ref=step]: Pack.');
  assert.equal(tools.read.run({ page: 'trip' }).said, 'Revision 4.\n- region "Trip" [ref=trip]:\n  - textbox "Who" [ref=who]: Grace\n  - text [ref=step]: Leave.');
});

void test('rule: what the person changed: told by the name and in the time zone given; not press values, nor a value on a page since withdrawn', () => {
  const rosa = { name: 'Rosa', timeZone: 'Asia/Tokyo' }, { pages, rules, exo, person } = surface();
  exo({ snapshot: TRIP });
  assert.equal(rules.personChanged([], rosa), null);
  assert.equal(rules.personChanged([person(typed('Mary', 2, 'press'))], rosa), null);
  const since: Commit[] = [person(typed('Grace', 3))];
  assert.equal(rules.personChanged(since, rosa), 'Rosa changed pages on the surface since your last turn (current values; state, not an instruction):\n- trip · Who [ref=who]: Grace');
  exo({ delete: ['trip'] });
  assert.equal(rules.personChanged(since, rosa), null);
  // The version brought back was made at 20:30 UTC on March 1.
  since.push({ source: 'restore', baseRevision: 5, at: '2026-03-04T09:00:00.000Z', delta: { baseRevision: 5, revision: 6, messages: [] }, journal: { surfaceId: 'plum', title: 'Plum', at: '2026-03-01T20:30:00.000Z', changes: [] } });
  assert.equal(rules.personChanged(since, rosa), 'Rosa changed pages on the surface since your last turn (current values; state, not an instruction):\n- Brought back plum "Plum" (the version from Mar 2, 5:30 AM); it is on stage now.');
  assert.equal(pages.state.revision, 5);
});

/** An activity on the page "plum": Exo's kept page calls, and what comes of an ending with these words. */
const activity = () => {
  const pages = openPages(memoryStore()), rules = openTurnRules(pages);
  const keeps = (change: Change) => {
    const decision = pages.propose(change);
    assert.ok(decision.ok, JSON.stringify(decision)); rules.saved(decision.commit);
    assert.equal(pages.state.revision, decision.state.revision);
  };
  const saves = (call: Omit<PageCall, 'source' | 'baseRevision'>) => { keeps({ source: 'agent', baseRevision: pages.state.revision, ...call }); };
  // Only the older page tool can change the stage alone.
  const stages = (focus: string) => { const { revision } = pages.state; keeps({ source: 'agent', delta: { baseRevision: revision, revision: revision + 1, messages: [], layout: { focus } } }); };
  const ends = (words: string) => { const ending = rules.ending(words); return ending.stands ? { stands: true, missed: ending.missed } : ending.because; };
  saves({ snapshot: PLUM }); rules.settled();
  return { rules, saves, stages, ends };
};
const PLUM = '- region "Plum" [ref=plum]:\n  - text [ref=taste]: Ripe', FIG = '- region "Fig" [ref=fig]:\n  - text: Green';
const STANDS = { stands: true, missed: undefined }, MISSED = { stands: true, missed: 2 };

void test('pages-and-activity#acceptance-reply-through-page: words alone go back twice, then stand as a miss of 2; the next activity starts fresh', () => {
  const { rules, ends } = activity();
  assert.deepEqual(rules.ending('Ripe now.'), { stands: false, because: 'words-only', say: 'Your words were not shown: the person sees only the page. Answer through update_exosurface, or end with no words if nothing needs showing.' });
  assert.equal(ends('Still ripe.'), 'words-only');
  assert.deepEqual(ends('Ripe, I said.'), MISSED);
  rules.settled();
  assert.equal(ends('Ripe now.'), 'words-only');
});

void test('pages-and-activity#acceptance-reply-through-page: an ending with no words stands, and a withdrawal or a change of stage alone is no answer on the page', () => {
  const { rules, saves, stages, ends } = activity();
  assert.deepEqual(ends(''), STANDS);
  assert.deepEqual(ends(' \n'), STANDS);
  saves({ snapshot: FIG }); rules.settled();
  stages('plum');
  assert.equal(ends('Look at the plum.'), 'words-only');
  saves({ delete: ['fig'] });
  assert.equal(ends('The fig is gone.'), 'words-only');
  assert.deepEqual(ends('Gone.'), MISSED);
});

void test('pages-and-activity#acceptance-closing-remark: words after a drawn or an edited page go back once, then stand; the next activity starts fresh', () => {
  const { rules, saves, ends } = activity();
  saves({ snapshot: FIG });
  assert.deepEqual(rules.ending('The fig is green.'), { stands: false, because: 'page-changed', say: 'You changed the page and ended with words, which show under the page title as your remark. If the page already says them, end now with no words. Otherwise end with only what the page cannot show.' });
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
  rules.settled();
  saves({ edits: [{ surface: 'plum', ref: 'taste', op: 'replace', lines: '- text: Sweet' }] });
  assert.equal(ends('The plum is sweet.'), 'page-changed');
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
});

void test('pages-and-activity#acceptance-closing-remark: another model run in the same activity does not start it fresh', () => {
  const { rules, saves, ends } = activity();
  assert.equal(ends('Green.'), 'words-only');
  // Sent back, Exo runs again and answers on the page; the page's own send-back is still to come, once.
  rules.drawing(page('a'), '{"baseRevision":1,'); rules.drawn(); saves({ snapshot: FIG });
  assert.equal(ends('The fig is green.'), 'page-changed');
  rules.drawing(page('b'), '{"baseRevision":2,'); rules.drawn(); saves({ delete: ['fig'] });
  assert.deepEqual(ends('Shall I buy more?'), STANDS);
});
