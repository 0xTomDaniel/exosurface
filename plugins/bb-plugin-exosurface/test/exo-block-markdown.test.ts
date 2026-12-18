// #337 (spec pages-and-activity E12, acceptance-exo-block-markdown): the words Exo ends a turn with show in the Exo block
// through the page's Markdown renderer: a heading as a heading, a bulleted list, a link and a table, no Markdown mark shown.
// The app (app.tsx) is rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run on server.ts, a send
// goes through the mock BB to host.ts and the release owner on the real Pi CLI (test/mock-bb.ts, whose scripted model
// answers with the words of test/exo-block-markdown.ts).
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { exoReply, renderedApp } from './app-render.ts';
import { ANSWERS, ASK, EXPECTED, marked, read } from './exo-block-markdown.ts';

const f = await liveFixture();
writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
const ownerProcess = await owner(f);
const host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
assert.equal((await host.start('primary')).error, undefined);
const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
after(async () => {
  view.unmount(); close();
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  await new Promise(r => setTimeout(r, 1000));
  rmSync(f.root, { recursive: true, force: true });
});

const block = () => view.container.querySelector<HTMLElement>('section[aria-label="Exo"]');
const words = () => exoReply(view.container);
const until = waiter(() => `Exo's words ${JSON.stringify(words()?.innerHTML ?? null)}`);

void test('pages-and-activity#acceptance-exo-block-markdown: the words Exo ended a turn with show a heading, a bulleted list, a link and a table, with no Markdown marks', async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until('the turn to end with its words drawn', () => block()?.querySelector('[role="status"]') === null && !!words()?.querySelector('table'));
  const shown = required(words(), "Exo's words");
  assert.deepEqual(read(shown), EXPECTED);
  assert.equal(marked(shown.textContent), false, shown.textContent);
  assert.equal(block()?.querySelector('[data-exo-said]')?.textContent, ASK);
});
