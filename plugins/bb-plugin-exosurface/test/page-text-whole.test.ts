// #320 (spec pages-and-activity P10, acceptance-page-text-whole): a flow node grows to hold its whole label and detail, in both
// flow directions, and the layout follows the grown nodes: no node box overlaps another, and a back edge runs clear of every
// node. The app (app.tsx) is rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run on server.ts, a
// send goes through the mock BB to host.ts and the release owner on the real Pi CLI (test/mock-bb.ts, whose scripted model
// draws the page of test/flow-page.ts). jsdom lays nothing out: a stand-in for the browser's layout gives each node's label
// and detail a height from its words (taller than one line at the node's width), as a browser's offsetHeight would. How the
// text paints in a real browser is demo/surfaces page-text-whole's (headless Chrome).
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
/** Whether the straight run from p to q enters box b's inside (sampled each 0.5 px). */
const crosses = ([px, py]: number[], [qx, qy]: number[], b: Box) => {
  const steps = Math.ceil(Math.hypot((qx ?? 0) - (px ?? 0), (qy ?? 0) - (py ?? 0)) * 2);
  for (let i = 0; i <= steps; i++) {
    const t = steps ? i / steps : 0, x = (px ?? 0) + ((qx ?? 0) - (px ?? 0)) * t, y = (py ?? 0) + ((qy ?? 0) - (py ?? 0)) * t;
    if (x > b.x + 0.5 && x < b.x + b.w - 0.5 && y > b.y + 0.5 && y < b.y + b.h - 0.5) return true;
  }
  return false;
};

await (async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until('both flows drawn', () => (page()?.querySelectorAll('.exo-node').length ?? 0) === NODES.right.length + NODES.down.length);
})();

void test('pages-and-activity#acceptance-page-text-whole: each flow node\'s box holds its whole label and detail, right and down, with no overlap and back edges clear of nodes', () => {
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
    // Each node box holds its text as laid out, inside its border and padding (the theme's).
    for (const fo of objects) {
      const node = required(fo.querySelector('.exo-node'), 'a node'), s = getComputedStyle(node);
      const chrome = [s.borderTopWidth, s.borderBottomWidth, s.paddingTop, s.paddingBottom].reduce((sum, v) => sum + parseFloat(v), 0);
      const text = [...node.children].reduce((sum, part) => sum + laidOut(part), 0) + (parseFloat(s.rowGap) || 0) * (node.children.length - 1);
      assert.ok(text > 2 * 16.25, `${fo.textContent}: its text runs past one line`);
      assert.ok(boxOf(fo).h >= chrome + text, `${fo.textContent}: node ${String(boxOf(fo).h)} px tall holds ${String(chrome + text)} px`);
    }
    // No node box overlaps another; a back edge (dashed) runs through no node.
    const boxes = objects.map(boxOf);
    boxes.forEach((a, j) => { boxes.slice(j + 1).forEach((b, k) => { assert.ok(!meet(a, b), `nodes ${String(j + 1)} and ${String(j + k + 2)} overlap`); }); });
    const back = [...flow.querySelectorAll('path.exo-edge-back')];
    assert.ok(back.length > 0, 'the flow has a back edge');
    for (const path of back) {
      const pts = [...(path.getAttribute('d') ?? '').matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map(m => [Number(m[1]), Number(m[2])]);
      pts.slice(1).forEach((q, j) => { boxes.forEach((b, n) => { assert.ok(!crosses(pts[j] ?? [], q, b), `a back edge runs through node ${String(n + 1)}`); }); });
    }
  }
});
