// #319 (spec pages-and-activity P9, acceptance-page-markdown): a page Exo draws renders the Markdown in every block's text
// formatted: <strong>/<em> in table headers, cells and caption, timeline labels, figure captions and the other catalog texts,
// and no literal * marker anywhere in the page's text; text drawn inside an SVG shows its words with the markers dropped.
// The app (app.tsx) is rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run on server.ts, a send
// goes through the mock BB to host.ts and the release owner on the real Pi CLI (test/mock-bb.ts, whose scripted model draws
// the page of test/markdown-page.ts).
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { ANSWERS, ASK, BAR_WORDS, CELL_WORDS, FORMATTED, PAGE, SUMMARIES, SVG_WORDS } from './markdown-page.ts';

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
/** The page's parts matching `selector`, required present. */
const parts = (selector: string) => { const found = [...required(page(), 'the page').querySelectorAll(selector)]; assert.ok(found.length > 0, `no ${selector} on the page`); return found; };
/** Words the person reads in a part, each formatted run as <tag>words</tag>: what the Markdown came out as, independent of how. */
const formatted = (el: Element) => [...el.querySelectorAll('strong, em')].map(e => `<${e.tagName.toLowerCase()}>${e.textContent}</${e.tagName.toLowerCase()}>`);

await (async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  // The page's block Markdown renders asynchronously (the page renderer's promise): wait for every formatted run the page's
  // text holds (test/markdown-page.ts) to show; with a defect they never do, and the tests below say where.
  await settled(() => (page()?.querySelectorAll('strong, em').length ?? 0) >= FORMATTED.flatMap(([, , , runs]) => runs.flat()).length, 20000);
})();

const [acceptance, others] = [FORMATTED.slice(0, 5), FORMATTED.slice(5)];
void test('pages-and-activity#acceptance-page-markdown: table headers, cells and caption, timeline labels and a figure caption render <strong>/<em>, and no * shows in the page', () => {
  for (const [, , selector, expected] of acceptance) assert.deepEqual(parts(selector).map(formatted), expected, selector);
  // A cell Markdown would read as a link reference definition, were it a block, keeps every word.
  assert.deepEqual(parts('.exo-table tbody :is(th,td)').map(c => c.textContent), CELL_WORDS);
  assert.equal(required(page(), 'the page').textContent.includes('*'), false, required(page(), 'the page').textContent);
});

void test('every other text Exo writes renders its Markdown too, and SVG text shows its words with the markers dropped', () => {
  for (const [, , selector, expected] of others) assert.deepEqual(parts(selector).map(formatted), expected, selector);
  // A chart's unit is text Exo wrote: formatted beside the bar's value, words only in the drawing and its label.
  assert.deepEqual(parts('.exo-bar-value').map(v => v.textContent), BAR_WORDS);
  // SVG <text> holds no markup: the line chart's values and axis labels (one an image, read by its alt) show the words alone.
  assert.deepEqual(parts('.exo-line svg text').map(t => t.textContent), SVG_WORDS);
  // Labels read out instead of the drawing (aria-label) carry the words, no markers.
  assert.deepEqual(parts('.exo-chart[aria-label], .exo-chart svg[aria-label]').map(e => e.getAttribute('aria-label')), SUMMARIES);
  const labels = [...required(page(), 'the page').querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label') ?? '');
  assert.deepEqual(labels.filter(l => l.includes('*')), []);
});
