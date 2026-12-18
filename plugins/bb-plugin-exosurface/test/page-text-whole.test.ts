// #320 (spec pages-and-activity P10, acceptance-page-text-whole): a flow node grows to hold its whole label and detail, in
// both flow directions, and the layout follows the grown nodes: no node box overlaps another. A back edge clear of every node
// is demo/surfaces page-text-whole's, which follows its painted path in Chrome. Seam: the app.tsx surface panel. The app is
// rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run on server.ts, a send goes through the mock
// BB to host.ts and the release owner on the real Pi CLI (test/mock-bb.ts, whose scripted model draws the page of
// test/flow-page.ts, one node's ref "__proto__", which the snapshot format accepts). jsdom lays nothing out: a stand-in for
// the browser's layout gives each node's label and detail a height from its words, as a browser's offsetHeight would.
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { ANSWERS, ASK, NODES, PAGE } from './flow-page.ts';

const f = await liveFixture();
writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
const ownerProcess = await owner(f);
const host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
assert.equal((await host.start('primary')).error, undefined);
const { kit, app, close, window } = await renderedApp(), { fireEvent } = kit.testing;
// The browser's layout of a node's text, standing in for it: 9 px per character at a line 120 px wide, lines of the
// theme's line height (label 16.25 px, detail 14.95 px). Anything else lays out as jsdom does (0).
const laidOut = (el: Element) => {
  const line = el.matches('.exo-node-label') ? 16.25 : el.matches('.exo-node-detail') ? 14.95 : 0;
  return line * Math.ceil((el.textContent.length * 9) / 120);
};
Object.defineProperty(window.window.HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: Element) { return laidOut(this); } });
const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
after(async () => {
  view.unmount(); close();
  for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
  await new Promise(r => setTimeout(r, 1000));
  rmSync(f.root, { recursive: true, force: true });
});

const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${PAGE}"]`);
const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
const flows = () => [...required(page(), 'the page').querySelectorAll('figure.exo-flow')];
interface Box { x: number; y: number; w: number; h: number }
const boxOf = (fo: Element): Box => ({ x: Number(fo.getAttribute('x')), y: Number(fo.getAttribute('y')), w: Number(fo.getAttribute('width')), h: Number(fo.getAttribute('height')) });
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// The least height each node box must have to hold its text as the stand-in lays it out, worked by hand per node (labels
// and details as written in test/flow-page.ts): label lines ceil(chars x 9 / 120) x 16.25, detail lines likewise x 14.95,
// plus 18 px of box (border 2 x 1.5, padding 2 x 7, gap 1: the theme's). Right: venue 47 chars, 4 lines, 65 + detail 89,
// 7 lines, 104.65 + 18 = 187.65; the deposit node 43 / 86: 65 + 104.65 + 18 = 187.65; the "__proto__" node 39 / 65:
// 48.75 + 74.75 + 18 = 141.5; rota 47 / 81: 65 + 104.65 + 18 = 187.65. Down: draft 47 / 86: 187.65; review 45 / 86:
// 187.65; print 45 / 62: 65 + 74.75 + 18 = 157.75.
const LEAST = [[187.65, 187.65, 141.5, 187.65], [187.65, 187.65, 157.75]];

await (async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until('both flows drawn', () => (page()?.querySelectorAll('.exo-node').length ?? 0) === NODES.right.length + NODES.down.length);
})();

void test('pages-and-activity#acceptance-page-text-whole: each flow node\'s box holds its whole label and detail, right and down, with no overlap', () => {
  const drawn = flows();
  assert.equal(drawn.length, 2);
  for (const [i, nodes] of [NODES.right, NODES.down].entries()) {
    const flow = required(drawn[i], `flow ${String(i + 1)}`), objects = [...flow.querySelectorAll('foreignObject')];
    // Every word as written, in a box nothing clips, clamps or ellipsizes.
    assert.deepEqual(objects.map(fo => [fo.querySelector('.exo-node-label')?.textContent, fo.querySelector('.exo-node-detail')?.textContent]), nodes.map(n => [...n]));
    for (const el of flow.querySelectorAll('.exo-node, .exo-node-label, .exo-node-detail')) {
      const s = getComputedStyle(el);
      assert.deepEqual([s.overflow || 'visible', s.textOverflow || 'clip', s.getPropertyValue('-webkit-line-clamp') || 'none'], ['visible', 'clip', 'none'], el.className);
    }
    // Each node box holds its text as laid out (worked minima above).
    assert.deepEqual(objects.map(fo => boxOf(fo).h >= (LEAST[i]?.[objects.indexOf(fo)] ?? Infinity) ? 'holds' : `${String(boxOf(fo).h)} px`), nodes.map(() => 'holds'));
    // No node box overlaps another.
    const boxes = objects.map(boxOf);
    boxes.forEach((a, j) => { boxes.slice(j + 1).forEach((b, k) => { assert.ok(!meet(a, b), `nodes ${String(j + 1)} and ${String(j + k + 2)} overlap`); }); });
  }
});
