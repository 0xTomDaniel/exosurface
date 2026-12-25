// #408, seam `PersonsTurn (over an in-memory TurnHost)`: a message the person sends goes in as one step with the page it came
// from, or is refused in plain words with nothing changed. The host here keeps its pages in memory (test/commit-stores.ts)
// and starts Exo by noting what Exo was given; BB's own host is driven in test/sent-page.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { memoryStore } from './commit-stores.ts';
import { openPages } from '../legacy/surface/src/pages.ts';
import { personsTurn, turnCommits, type TurnHost } from '../legacy/surface/src/persons-turn.ts';

/** One surface with the pages plum, then pear, drawn by Exo: pear is on stage. `fail`: Exo's start fails after the pages were kept. */
function surface() {
  const store = memoryStore(), pages = openPages(store), given: { text: string; page?: string | undefined }[] = [];
  const exo: { doing: 'ready' | 'working'; fail?: string } = { doing: 'ready' };
  for (const [baseRevision, ref] of ['plum', 'pear'].entries()) {
    const drawn = pages.propose({ source: 'agent', baseRevision, snapshot: `- region "The ${ref} plan" [ref=${ref}]:\n  - heading "The ${ref} plan" [ref=title]`, focus: ref });
    assert.ok(drawn.ok); store.append(drawn.commit); pages.recorded(drawn.commit);
  }
  const host: TurnHost = {
    now: () => ({ pages: pages.state, exo: exo.doing }),
    async start(_surface, turn) {
      await Promise.resolve();
      if (exo.doing === 'working' && turn.input.page !== undefined) return 'busy';
      for (const commit of turnCommits(pages.state, turn)) { store.append(commit); pages.recorded(commit); }
      if (exo.fail !== undefined) throw new Error(exo.fail);
      given.push(turn.input); exo.doing = 'working';
      return 'started';
    },
  };
  const turns = personsTurn(host); let sent = 0;
  return { exo, given, state: () => ({ revision: pages.state.revision, stage: pages.state.stage }), send: (text: string, page?: string) => turns.send('home', { id: `act-${String(++sent)}`, text, ...(page === undefined ? {} : { page }) }) };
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
