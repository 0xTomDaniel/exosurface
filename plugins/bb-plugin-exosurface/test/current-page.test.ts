// page-messages#acceptance-new-page-headings at the Exo tab rendered UI: a person asks Exo for a page with a heading and a
// paragraph with bold words; once Exo's turn ends, the new page, drawn by the official A2UI 1.0 renderer, shows the heading as
// a heading and the bold words in bold, with no Markdown marks shown. The app (app.tsx) is rendered through the SDK's app test
// runtime (test/app-render.ts); a send goes through the mock BB to host.ts and the release owner on the real Pi CLI
// (test/mock-bb.ts, whose scripted model draws the page of test/current-page.ts).
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { ANSWERS, ASK, BOLD, HEADING, PAGE, marked } from './current-page.ts';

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

const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${PAGE}"]`);
const until = waiter(() => `page ${JSON.stringify(page()?.innerHTML ?? null)}`);

void test('page-messages#acceptance-new-page-headings: the new page shows the heading as a heading and the bold words in bold, no Markdown marks', async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  // The page renderer formats Markdown asynchronously: wait for the heading and every bold word, or the deadline.
  await settled(() => !!page()?.querySelector('h1,h2,h3,h4,h5,h6') && (page()?.querySelectorAll('strong').length ?? 0) >= BOLD.length, 20000);
  const shown = required(page(), 'the page');
  assert.deepEqual([...shown.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => h.textContent.trim()), [HEADING]);
  assert.deepEqual([...shown.querySelectorAll('strong')].map(b => b.textContent), BOLD);
  assert.equal(marked(shown.textContent), false, shown.textContent);
});
