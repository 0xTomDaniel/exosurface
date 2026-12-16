// #321 (#287 item 3, rule: owner ruling on #287): a timeline time Exo writes in double quotes ([when="Thu AM"]) shows the
// words inside, no quote characters; a quote Exo escaped inside the value shows.
// Seam (rule): demo/surfaces page-quirks's path. The app (app.tsx) is rendered through the SDK's app test runtime
// (test/app-render.ts); its RPCs run on server.ts, a send goes through the mock BB to host.ts and the release owner on the
// real Pi CLI (test/mock-bb.ts, whose scripted model draws the page of test/quirks-page.ts).
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { ANSWERS, ASK, ITEMS, PAGE } from './quirks-page.ts';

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
const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
const texts = (selector: string) => [...required(page(), 'the page').querySelectorAll(selector)].map(e => e.textContent);

await (async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until('the timeline drawn with its times', () => (page()?.querySelectorAll('.exo-tl-when').length ?? 0) === ITEMS.length && texts('.exo-tl-when').every(Boolean));
})();

void test('rule (#287 item 3): a timeline time Exo quoted shows the words inside, no quote characters', () => {
  // The literals of test/quirks-page.ts: the last time keeps the quotes Exo escaped inside it (meant), no other quote shows.
  assert.deepEqual(texts('.exo-tl-when'), ['Thu AM', 'Thu PM: 2 volunteers', 'Fri afternoon · 4 volunteers', 'Sat "soft" open']);
  assert.deepEqual(texts('.exo-tl-state'), ['Next', 'Next', 'Later', 'Later']);
  assert.deepEqual(texts('.exo-tl-label'), ITEMS.map(([, label, state]) => label + state));
});
