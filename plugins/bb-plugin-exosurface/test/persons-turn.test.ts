// #408, #409, #410, seam `PersonsTurn (over an in-memory TurnHost)`: a message the person sends, a button they press and an
// earlier version they bring back. What goes in and what is refused: legacy/surface/src/persons-turn.ts. The host here
// keeps its pages in memory (test/commit-stores.ts) and starts Exo by noting what Exo was given; BB's own host is driven in
// test/sent-page.test.ts, test/pressed-page.test.ts and test/sent-pill.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { memoryStore } from './commit-stores.ts';
import { openPages } from '../legacy/surface/src/pages.ts';
import { personsTurn, turnCommits, type Turn, type TurnHost } from '../legacy/surface/src/persons-turn.ts';

/** One surface with the pages plum, then pear, drawn by Exo: pear is on stage. `slow`: the next turn Exo takes stays `starting`, not seen at work, until the test ends that. `fail`: Exo's start fails after the pages were kept. `meanwhile`: runs once,
 *  between a turn being decided and the host taking it. */
function surface() {
  const store = memoryStore(), pages = openPages(store), given: NonNullable<Turn['input']>[] = [];
  const exo: { doing: 'ready' | 'working' | 'drawing'; slow?: boolean; starting?: boolean; fail?: string; meanwhile?: () => void } = { doing: 'ready' };
  const host: TurnHost = {
    now: () => ({ pages: pages.state, exo: exo.doing }),
    async start(_surface, turn) {
      await Promise.resolve();
      exo.meanwhile?.(); delete exo.meanwhile;
      if (exo.doing === 'working' && (!turn.input || turn.input.page !== undefined)) return 'busy';
      for (const commit of turnCommits(pages.state, turn)) { store.append(commit); pages.recorded(commit); }
      if (exo.fail !== undefined) throw new Error(exo.fail);
      if (turn.input) { given.push(turn.input); if (exo.slow) exo.starting = true; else exo.doing = 'working'; delete exo.slow; }
      return { over: () => exo.doing === 'ready' && !exo.starting };
    },
  };
  let turns = personsTurn(host), sent = 0;
  /** Exo draws a page, on stage. */
  const draw = (snapshot: string, focus: string) => { const drawn = pages.propose({ source: 'agent', baseRevision: pages.state.revision, snapshot, focus }); assert.ok(drawn.ok, drawn.ok ? '' : drawn.reason); store.append(drawn.commit); pages.recorded(drawn.commit); };
  /** The person presses a button of the trip page, Exo idle: on the pages now, or on the version `from` with edits. */
  const press = async (button: string, context: Record<string, unknown>, more: { id?: string; revision?: number; from?: { revision: number; updates: { path: string; value: unknown }[] } } = {}) => {
    const { id = `act-${String(++sent)}`, revision = pages.state.revision, from } = more;
    return turns.press('home', { id, revision, action: { name: button, surfaceId: 'trip', sourceComponentId: button, timestamp: '2026-12-25T00:00:00.000Z', context }, ...(from ? { from: { surfaceId: 'trip', ...from } } : {}) });
  };
  for (const ref of ['plum', 'pear']) draw(`- region "The ${ref} plan" [ref=${ref}]:\n  - heading "The ${ref} plan" [ref=title]`, ref);
  /** The trip page as revision `revision` made it, back with edits and no message. */
  const bringBack = async (revision: number, ...updates: { path: string; value: unknown }[]) => turns.bringBack('home', { surfaceId: 'trip', revision, updates, mutationId: randomUUID() });
  /** The process that holds the presses starts anew over the same host. */
  const restart = () => { turns = personsTurn(host); };
  return { draw, press, bringBack, restart, exo, given, state: () => ({ revision: pages.state.revision, stage: pages.state.stage }), read: () => pages.read('trip'), send: (text: string, page?: string) => turns.send('home', { id: `act-${String(++sent)}`, text, ...(page === undefined ? {} : { page }) }) };
}

void test('pages-and-activity#acceptance-exo-block-sent-page: a send puts the page it came from on stage and Exo is given both; from the page on stage nothing changes', async () => {
  const s = surface();
  await s.send('which plums are ripe?', 'plum');
  assert.deepEqual(s.state(), { revision: 3, stage: 'plum' });
  s.exo.doing = 'ready';
  await s.send('and tomorrow?', 'plum');
  assert.deepEqual(s.state(), { revision: 3, stage: 'plum' });
  assert.deepEqual(s.given, [{ text: 'which plums are ripe?', page: 'plum' }, { text: 'and tomorrow?', page: 'plum' }]);
});

void test('pages-and-activity#acceptance-exo-block-sent-page: a send from a page no longer on the surface is refused while Exo is idle; while Exo works any send goes on without its page', async () => {
  const s = surface();
  await assert.rejects(s.send('what was here?', 'quince'), { message: 'The initiating page must be brought back before sending' });
  assert.deepEqual([s.state(), s.given], [{ revision: 2, stage: 'pear' }, []]);
  s.exo.doing = 'working';
  await s.send('one more thing', 'plum'); await s.send('and another', 'quince');
  assert.deepEqual([s.state(), s.given], [{ revision: 2, stage: 'pear' }, [{ text: 'one more thing' }, { text: 'and another' }]]);
});

void test('pages-and-activity#acceptance-exo-block-latest: Exo is given the message just sent, once; a send that fails is told to the person in the host\'s words, never tried again, and the next one goes in', async () => {
  const s = surface();
  s.exo.fail = 'BB took no message';
  await assert.rejects(s.send('plan the week', 'plum'), { message: 'BB took no message' });
  assert.deepEqual(s.given, []);
  delete s.exo.fail;
  await s.send('plan the week, with Friday off', 'plum');
  assert.deepEqual(s.given, [{ text: 'plan the week, with Friday off', page: 'plum' }]);
});

const TRIP = `- region "Trip plan" [ref=trip]:
  - heading "Trip plan" [ref=title]
  - textbox "Who" [ref=who]: Ada
  - textbox "Where" [ref=where]: Rome
  - button "Send" [ref=book] [action=book] [sends=who,where]
  - button "Send" [ref=ask] [action=ask] [sends=who,where]
  - button "Call" [ref=call] [action=call] [sends=who]`;

void test('page-messages#acceptance-earlier-page-press: two buttons with one label that send the same fields to different actions give different turns, each with every value its button offers and no other', async () => {
  const pressed = async (button: string, context: Record<string, unknown>) => { const s = surface(); s.draw(TRIP, 'trip'); await s.press(button, context); return s.given.map(g => g.press); };
  assert.deepEqual([...await pressed('book', { who: 'Grace', where: 'Rome' }), ...await pressed('ask', { who: 'Grace', where: 'Rome' }), ...await pressed('call', { who: 'Grace' })], [
    { label: 'Send', action: 'book', button: 'book', context: { who: 'Grace', where: 'Rome' } },
    { label: 'Send', action: 'ask', button: 'ask', context: { who: 'Grace', where: 'Rome' } },
    { label: 'Call', action: 'call', button: 'call', context: { who: 'Grace' } },
  ]);
});

void test('pages-and-activity#acceptance-press-to-top: the pressed label is given beside the line Exo reads, typed text whole; its changed values are kept and its page goes on stage', async () => {
  const s = surface(), who = 'Line α 🧪 e\u0301\n'.repeat(90); s.draw(TRIP, 'trip'); await s.send('and the plums?', 'plum'); s.exo.doing = 'ready';
  assert.deepEqual(s.state(), { revision: 4, stage: 'plum' });
  await s.press('book', { who, where: 'Rome' });
  assert.deepEqual(s.given.slice(1), [{ text: `▸ Trip plan · Send — Who: “${who}” · Where: “Rome”`, page: 'trip', press: { label: 'Send', action: 'book', button: 'book', context: { who, where: 'Rome' } } }]);
  assert.deepEqual(s.state(), { revision: 6, stage: 'trip' });
  assert.ok(s.read().includes(JSON.stringify(who).slice(1, -1)));
});

void test('page-messages#acceptance-earlier-page-press: a press is taken once, by its id and by the pages it was made on; refused, nothing changed and it may be made again', async () => {
  const s = surface(); s.draw(TRIP, 'trip');
  const grace = { who: 'Grace', where: 'Rome' }, held = () => [s.state(), s.given.length, s.read()];
  const refused = async (work: () => Promise<void>, message: string) => { const before = held(); await assert.rejects(work, { message }); assert.deepEqual(held(), before); };
  await refused(() => s.press('book', grace, { revision: 2 }), 'Stale workspace action; refresh before trying again');
  await refused(() => s.press('book', { who: 'Grace' }), 'Unexpected/missing action context keys');
  s.exo.doing = 'working'; await refused(() => s.press('book', grace), 'Idle Exo with pages required');
  s.exo.doing = 'drawing'; await refused(() => s.press('book', grace), 'Provisional UI cannot submit actions');
  s.exo.doing = 'ready';
  s.exo.meanwhile = () => { s.exo.doing = 'working'; }; await refused(() => s.press('book', grace), 'Idle Exo with pages required');
  s.exo.doing = 'ready';

  const [first, second, other] = await Promise.allSettled([s.press('book', grace, { id: 'one' }), s.press('book', grace, { id: 'one' }), s.press('ask', grace, { id: 'two' })]);
  assert.deepEqual([first.status, second.status, other.status === 'rejected' && String(other.reason)], ['fulfilled', 'fulfilled', 'Error: Page action already pending or stale']);
  await s.press('book', grace, { id: 'one', revision: 3 });
  assert.deepEqual([s.state(), s.given.length], [{ revision: 4, stage: 'trip' }, 1]);

  // Exo's start fails after the pages were kept, then the same press is made again.
  s.exo.doing = 'ready'; s.exo.fail = 'BB took no message';
  await assert.rejects(s.press('book', { ...grace, who: 'Hedy' }, { id: 'three' }), { message: 'BB took no message' });
  delete s.exo.fail;
  await s.press('book', { ...grace, who: 'Hedy' }, { id: 'three' });
  assert.deepEqual([s.state(), s.given.length], [{ revision: 5, stage: 'trip' }, 2]);
});

void test('page-messages#acceptance-earlier-page-press: once the turn of a press is over the next one goes in, with the same values or new ones and no page change; until then it is refused, on the revision the press made too', async () => {
  const s = surface(), ada = { who: 'Ada', where: 'Rome' }, grace = { who: 'Grace', where: 'Rome' }; s.draw(TRIP, 'trip');
  const refused = async (message: string) => { for (const values of [ada, grace]) { const before = [s.state(), s.given.length]; await assert.rejects(s.press('book', values), { message }); assert.deepEqual([s.state(), s.given.length], before); } };
  await s.press('book', ada, { id: 'one' });
  await refused('Idle Exo with pages required');
  s.exo.doing = 'ready';
  await s.press('book', ada); s.exo.doing = 'ready';
  s.exo.slow = true; await s.press('book', grace);
  assert.deepEqual([s.state().revision, s.given.length], [4, 3]);
  await refused('Page action already pending or stale');
  delete s.exo.starting;
  await s.press('book', ada, { id: 'one' });
  assert.equal(s.given.length, 3);
  await s.press('book', grace);
  assert.deepEqual([s.state().revision, s.given.length], [4, 4]);
  s.exo.doing = 'ready'; s.exo.slow = true; await s.press('book', grace); await refused('Page action already pending or stale');
  s.restart(); await s.press('book', grace);
  assert.equal(s.given.length, 6);
});

void test('page-messages#acceptance-earlier-version-opens: a press on an earlier version brings it back with the person\'s edits and the pressed values in one step, or changes nothing', async () => {
  const s = surface(); s.draw(TRIP, 'trip'); s.draw(TRIP.replace('Rome', 'Oslo').replace('Trip plan" [ref=title]', 'New trip plan" [ref=title]'), 'trip'); s.draw('- region "The fig plan" [ref=fig]:\n  - heading "The fig plan" [ref=title]', 'fig');
  const mary = { who: 'Mary', where: 'Rome' }, before = s.read();
  const from = (...updates: { path: string; value: unknown }[]) => ({ from: { revision: 3, updates } });
  const refused = async (work: () => Promise<void>, message: string | RegExp) => { await assert.rejects(work, { message }); assert.deepEqual([s.state(), s.given, s.read()], [{ revision: 5, stage: 'fig' }, [], before]); };
  await refused(() => s.press('book', mary, { from: { revision: 0, updates: [] } }), 'Unknown bring-back version');
  await refused(() => s.press('book', mary, from({ path: '/other', value: 'x' })), 'Only offered inputs can be edited');
  await refused(() => s.press('book', mary, from({ path: '/who', value: 7 })), 'Submitted value outside offered input contract');
  await refused(() => s.press('book', mary, from({ path: '/who', value: { deep: 1 } })), /"code": "invalid_union"/);
  await refused(() => s.press('book', mary, from({ path: '/who', value: 'x'.repeat(16385) })), 'The typed text is 16385 characters; a page input holds at most 16384. Nothing was changed or sent.');
  await refused(() => s.press('book', mary, from({ path: '/who', value: 'y'.repeat(10000) }, { path: '/who', value: 'z'.repeat(10000) })), 'Page command exceeds 20000 serialized UTF-16 units. Nothing was changed or sent.');
  await refused(() => s.press('book', { ...mary, who: 'x'.repeat(16384) }, from()), /^This press carries \d+ characters with its typed text; a press carries at most 16384\. Nothing was sent; shorten the text and press again\.$/);

  // The edits typed on the earlier version, then a value the press alone carries.
  await s.press('book', { who: 'Mary', where: 'Lima' }, from({ path: '/who', value: 'Mary' }));
  assert.deepEqual(s.state(), { revision: 7, stage: 'trip' });
  assert.match(s.read(), /heading "Trip plan"[^]*Mary[^]*Lima/);
  assert.equal(s.given[0]?.text, '▸ Trip plan · Send — Who: “Mary” · Where: “Lima”');

  // The pages move after the press was decided and before the host takes it.
  s.exo.doing = 'ready'; s.exo.meanwhile = () => { s.draw('- region "The yew plan" [ref=yew]:\n  - heading "The yew plan" [ref=title]', 'yew'); };
  await assert.rejects(s.press('book', { who: 'Nell', where: 'Rome' }, from()), { message: 'stale_revision 9' });
  assert.deepEqual([s.state(), s.given.length], [{ revision: 8, stage: 'yew' }, 1]);
});

void test('page-messages#acceptance-earlier-version-opens: an earlier version comes back alone with the person\'s edits and Exo is given nothing, or it is refused with nothing changed', async () => {
  const s = surface(); s.draw(TRIP, 'trip'); s.draw(TRIP.replace('Trip plan" [ref=title]', 'New trip plan" [ref=title]'), 'trip'); s.draw('- region "The fig plan" [ref=fig]:\n  - heading "The fig plan" [ref=title]', 'fig');
  const before = s.read(), mary = { path: '/who', value: 'Mary' };
  const refused = async (work: () => Promise<void>, message: string) => { await assert.rejects(work, { message }); assert.deepEqual([s.state(), s.given, s.read()], [{ revision: 5, stage: 'fig' }, [], before]); };
  await refused(() => s.bringBack(0, mary), 'No version of trip at revision 0');
  await refused(() => s.bringBack(3, mary, { path: '/other', value: 'x' }), 'Only offered inputs can be edited');
  s.exo.doing = 'working'; await refused(() => s.bringBack(3, mary), 'Idle Exo with pages required');
  s.exo.doing = 'ready';
  await s.bringBack(3, mary);
  assert.deepEqual([s.state(), s.given, s.exo.doing], [{ revision: 6, stage: 'trip' }, [], 'ready']);
  assert.match(s.read(), /heading "Trip plan"[^]*Mary[^]*Rome/);
});
