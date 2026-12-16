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
import { ANSWERS, ASK, PAGE } from './markdown-page.ts';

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
  // The page's Markdown renders asynchronously (the page renderer's promise): wait for all 31 formatted runs the page's
  // text holds (test/markdown-page.ts) to show; with the defect they never do, and the tests below say where.
  await settled(() => (page()?.querySelectorAll('strong, em').length ?? 0) >= 31, 20000);
})();

void test('pages-and-activity#acceptance-page-markdown: table headers, cells and caption, timeline labels and a figure caption render <strong>/<em>, and no * shows in the page', () => {
  assert.deepEqual(parts('.exo-table caption').map(formatted), [['<strong>Materials</strong>', '<em>cap</em>']]);
  assert.deepEqual(parts('.exo-table thead th').map(formatted), [['<strong>Item</strong>'], ['<em>Cost</em>']]);
  assert.deepEqual(parts('.exo-table tbody :is(th,td)').map(formatted), [['<strong>Paint</strong>'], ['<em>$40</em>']]);
  assert.deepEqual(parts('.exo-tl-label').map(formatted), [['<strong>Prep</strong>'], ['<em>Paint</em>']]);
  assert.deepEqual(parts('.exo-chart figcaption').map(formatted), [['<strong>Spend</strong>', '<em>week</em>'], ['<em>Volunteers</em>']]);
  assert.equal(required(page(), 'the page').textContent.includes('*'), false, required(page(), 'the page').textContent);
});

void test('every other text Exo writes renders its Markdown too, and SVG text shows its words with the markers dropped', () => {
  const each: [string, string[][]][] = [
    ['.exo-tl-when', [['<em>Thu</em>'], ['<strong>Fri</strong>']]], ['.exo-tl-detail', [['<em>loose</em>'], ['<strong>coats</strong>']]],
    ['.exo-bar-label', [['<strong>Week 1</strong>'], ['<em>Week 2</em>']]], ['.exo-bar-note', [['<em>paint</em>']]],
    ['.exo-flow figcaption', [['<strong>Order</strong>', '<em>work</em>']]],
    ['.exo-node-label', [['<strong>Scrape</strong>'], ['<em>Prime</em>']]], ['.exo-node-detail', [['<em>loose</em>'], ['<strong>one</strong>']]],
    ['.exo-metric-label', [['<strong>Paint</strong>']]], ['.exo-metric-value', [['<em>3</em>']]], ['.exo-metric-detail', [['<strong>two</strong>']]],
    ['.exo-callout-title', [['<strong>Heads</strong>']]], ['.exo-callout-body', [['<em>Wear</em>']]],
    ['.exo-disclosure-title', [['<strong>Extras</strong>']]], ['.exo-disclosure-summary', [['<em>optional</em>']]],
  ];
  for (const [selector, expected] of each) assert.deepEqual(parts(selector).map(formatted), expected, selector);
  // SVG <text> holds no markup: the line chart's axis labels show the words alone.
  assert.deepEqual(parts('.exo-line svg text.exo-line-label').map(t => t.textContent), ['Mon', 'Tue']);
  // Labels read out instead of the drawing (aria-label) carry no markers either.
  const labels = [...required(page(), 'the page').querySelectorAll('[aria-label]')].map(e => e.getAttribute('aria-label') ?? '');
  assert.deepEqual(labels.filter(l => l.includes('*')), []);
});
