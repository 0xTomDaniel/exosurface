// #337 (spec pages-and-activity E12, acceptance-exo-block-markdown): the words Exo ends a turn with show in the Exo block
// through the page's Markdown renderer: a heading as a heading, a bulleted list, a link and a table, no Markdown mark shown.
// The Exo block and the input over the screen's host seam with the in-memory host (test/memory-host.ts): no BB, no owner.
// The same words from the release owner's Pi through BB's adapter: demo/surfaces exo-block-markdown.
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { waiter } from './wait.ts';
import { exoReply, renderedApp } from './app-render.ts';
import { memoryHost } from './memory-host.ts';
import { validateSnapshot } from '../legacy/surface/src/workspace.ts';
import { ASK, EXPECTED, WORDS, marked, read } from './exo-block-markdown.ts';

const memory = memoryHost('primary', validateSnapshot({ revision: 1, messages: [] }));
const { kit, close } = await renderedApp(), { act, fireEvent, render } = kit.testing;
const { ExoBlock, SurfaceInput } = kit.exoTurn;
const view = render(createElement(kit.screenHost.ScreenHostContext.Provider, { value: memory.host },
  createElement(ExoBlock, { threadId: 'primary' }), createElement(SurfaceInput, { threadId: 'primary' })));
after(() => { view.unmount(); close(); });

const block = () => view.container.querySelector<HTMLElement>('section[aria-label="Exo"]');
const words = () => exoReply(view.container);
const until = waiter(() => `Exo's words ${JSON.stringify(words()?.innerHTML ?? null)}`);

void test('pages-and-activity#acceptance-exo-block-markdown: the words Exo ended a turn with show a heading, a bulleted list, a link and a table, with no Markdown marks', async () => {
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
  fireEvent.change(required(input(), 'the input'), { target: { value: ASK } });
  fireEvent.click(view.getByRole('button', { name: 'Send' }));
  await until('Exo to work on the message', () => !!block()?.querySelector('[role="status"]'));
  act(() => { memory.ends(WORDS); });
  await until('the turn to end with its words drawn', () => block()?.querySelector('[role="status"]') === null && !!words()?.querySelector('table'));
  const shown = required(words(), "Exo's words");
  assert.deepEqual(read(shown), EXPECTED);
  assert.equal(marked(shown.textContent), false, shown.textContent);
  assert.equal(block()?.querySelector('[data-exo-said]')?.textContent, ASK);
});
