// #344 at the Exo tab rendered UI (spec page-messages C2, C4, C5): a person opens a page Exo drew on A2UI 1.0 (the official
// renderer with Exo's catalog) holding a table with bold words, a flow diagram whose steps are as long as a step allows, a
// text field Exo labelled, a button and every other Exo block. The table shows the words in bold with no asterisks; every
// step shows its whole label and detail; a screen reader reads the focused field and button by their labels and each Exo
// block by its title, caption or summary. The app (app.tsx) is rendered through the SDK's app test runtime
// (test/app-render.ts); a send goes through the mock BB to host.ts and the release owner on the real Pi CLI
// (test/mock-bb.ts, whose scripted model draws the page of test/accessible-page.ts). jsdom lays nothing out: a stand-in for
// the browser's layout gives each step's label and detail a height from its words, as a browser's offsetHeight would; real
// wrapping in Chrome is demo/surfaces accessible-page's.
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { settled, waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { ANSWERS, ASK, BLOCK_NAMES, BOLD, BUTTON, CELLS, FIELD, PAGE, STEPS } from './accessible-page.ts';

const f = await liveFixture();
writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
const ownerProcess = await owner(f);
const host = bridge(f);
f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
assert.equal((await host.start('primary')).error, undefined);
const { kit, app, close, window } = await renderedApp(), { fireEvent, within } = kit.testing;
// The browser's layout of a step's text, standing in for it: 9 px per character at a line 120 px wide, lines of the theme's
// line height (label 16.25 px, detail 14.95 px). Anything else lays out as jsdom does (0).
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

const page = () => view.container.querySelector<HTMLElement>(`.exo-stage section[data-surface][aria-label="${PAGE}"]`);
const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
const shown = () => required(page(), 'the page');

await (async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  // Block Markdown renders asynchronously: wait for every bold word, every flow step and the button, or the deadline.
  await settled(() => (page()?.querySelectorAll('.exo-table strong').length ?? 0) >= BOLD.length && (page()?.querySelectorAll('.exo-node').length ?? 0) === 2 * STEPS.length && !!page()?.querySelector('button'), 20000);
})();

void test('page-messages#acceptance-table-formatting: the table shows the bold words in bold, with no asterisks shown', () => {
  const table = required(shown().querySelector('table'), 'the table');
  assert.deepEqual([...table.querySelectorAll('tbody :is(th,td)')].map(c => c.textContent), CELLS);
  assert.deepEqual([...table.querySelectorAll('tbody strong')].map(b => b.textContent), BOLD);
  assert.equal(table.textContent.includes('*'), false, table.textContent);
});

interface Box { x: number; y: number; w: number; h: number }
const boxOf = (fo: Element): Box => ({ x: Number(fo.getAttribute('x')), y: Number(fo.getAttribute('y')), w: Number(fo.getAttribute('width')), h: Number(fo.getAttribute('height')) });
const meet = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
// The least height each step's box must have to hold its text as the stand-in lays it out, worked by hand: a 48-character
// label takes ceil(48 x 9 / 120) = 4 lines x 16.25 = 65 px, a 90-character detail ceil(90 x 9 / 120) = 7 lines x 14.95 =
// 104.65 px, plus 18 px of box (border 2 x 1.5, padding 2 x 7, gap 1: the theme's): 187.65 px for every step.
const LEAST = 187.65;

void test('page-messages#acceptance-flow-whole-text: every step of the flow diagram shows its whole label and detail, none cut off', () => {
  // Each step is as long as a step allows: the catalog's caps, 48 and 90 characters.
  assert.deepEqual(STEPS.map(([label, detail]) => [label.length, detail.length]), STEPS.map(() => [48, 90]));
  const flows = [...shown().querySelectorAll('figure.exo-flow')];
  assert.equal(flows.length, 2);
  for (const flow of flows) {
    const objects = [...flow.querySelectorAll('foreignObject')];
    // Every word as written, in a box nothing clips, clamps or ellipsizes.
    assert.deepEqual(objects.map(fo => [fo.querySelector('.exo-node-label')?.textContent, fo.querySelector('.exo-node-detail')?.textContent]), STEPS.map(s => [...s]));
    for (const el of flow.querySelectorAll('.exo-node, .exo-node-label, .exo-node-detail')) {
      const s = getComputedStyle(el);
      assert.deepEqual([s.overflow || 'visible', s.textOverflow || 'clip', s.getPropertyValue('-webkit-line-clamp') || 'none'], ['visible', 'clip', 'none'], el.className);
    }
    assert.deepEqual(objects.map(fo => boxOf(fo).h >= LEAST ? 'holds' : `${String(boxOf(fo).h)} px`), STEPS.map(() => 'holds'));
    const boxes = objects.map(boxOf);
    boxes.forEach((a, j) => { boxes.slice(j + 1).forEach((b, k) => { assert.ok(!meet(a, b), `steps ${String(j + 1)} and ${String(j + k + 2)} overlap`); }); });
  }
});

void test('page-messages#acceptance-field-name: focus on the text field, a screen reader reads its label', () => {
  const field = within(shown()).getByRole('textbox', { name: FIELD });
  field.focus();
  assert.equal(document.activeElement, field);
  assert.equal(within(shown()).getAllByRole('textbox').length, 1);
});

void test('page-messages#acceptance-button-name: focus on the button, a screen reader reads its label', () => {
  const button = within(shown()).getByRole('button', { name: BUTTON });
  button.focus();
  assert.equal(document.activeElement, button);
});

void test('page-messages C5: a screen reader reads each of Exo\'s own blocks by its title, caption or summary', () => {
  for (const [role, name] of BLOCK_NAMES) assert.ok(within(shown()).queryByRole(role, { name }), `${role} "${name}"`);
  assert.ok(within(shown()).getByText('More about the day').closest('summary'), 'the collapsible group\'s title is its summary');
});
