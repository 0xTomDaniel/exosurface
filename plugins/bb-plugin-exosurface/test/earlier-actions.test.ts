// page-messages#acceptance-earlier-page-press and #acceptance-earlier-kept-refresh at the Exo tab rendered UI: on a surface
// whose pages were stored in A2UI v0.9.1 (test/earlier-actions.ts: drawn by real offline turns, stored back as v0.9.1, the
// owner restarted from that journal), the person presses a button on such a page, then asks Exo to update the kept one. The
// app (app.tsx) is rendered through the SDK's app test runtime; each action goes through the mock BB to host.ts and the
// release owner on the real Pi CLI (test/mock-bb.ts).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { required } from './required.ts';
import { earlierSurface, storedVersions, ASK_UPDATE, KEPT_PAGE, PRESSED, PRESS_PAGE, UPDATE, WHO } from './earlier-actions.ts';

const s = await earlierSurface();
after(() => s.end());
const { fireEvent } = s.kit.testing;

void test('page-messages#acceptance-earlier-page-press: the pressed label is the person\'s bubble at the top, and the page carries Exo\'s answer', async () => {
  const page = () => required(s.page('trip'), PRESS_PAGE);
  const book = () => [...page().querySelectorAll('button')].find(b => b.textContent.trim() === PRESSED);
  fireEvent.click(required([...s.view.container.querySelectorAll('nav[aria-label="Earlier in this conversation"] button')].find(b => b.textContent === PRESS_PAGE), `${PRESS_PAGE} in the page strip`));
  await s.until('the Book button, live', () => !!book() && !required(book(), PRESSED).closest('[inert]'));
  fireEvent.input(required(page().querySelector('input'), 'the Who input'), { target: { value: WHO } });
  fireEvent.click(required(book(), PRESSED));
  const answer = () => s.view.container.querySelector<HTMLElement>('.exo-stage [data-surface] [data-exo-remark], .exo-stage [data-surface] [data-exo-reply]');
  await s.until('Exo\'s answer to the press', () => answer()?.textContent.includes('▸') === true && answer()?.textContent.includes(WHO) === true);
  assert.equal(s.said()?.textContent, PRESSED);
  assert.equal(required(s.main(), 'main').scrollTop, 0);
  const words = required(answer(), 'the answer'), heading = required(page().querySelector('h1,h2,h3'), 'the page heading');
  assert.equal(heading.textContent.trim(), PRESS_PAGE);
  assert.ok(heading.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING, 'the answer sits under the page title');
  assert.deepEqual(s.errors(), []);
});

void test('page-messages#acceptance-earlier-kept-refresh: the kept page shows the update, the strip lists it once, no error', async () => {
  fireEvent.click(s.view.getByRole('button', { name: `${KEPT_PAGE} (kept)` }));
  await s.until('the kept page in view', () => !!s.page('plum'));
  await s.send(ASK_UPDATE);
  await s.until('the update on the kept page', () => s.page('plum')?.textContent.includes(UPDATE) === true);
  assert.equal(s.listed(KEPT_PAGE), 1);
  assert.deepEqual((await s.workspace()).delivery.checkpoint?.kept, ['plum']);
  assert.deepEqual(s.errors(), []);
  // The earlier versions stay as stored: v0.9.1.
  assert.deepEqual(storedVersions(s.file), [['v0.9.1', 'v0.9.1', 'v0.9.1'], ['v0.9.1', 'v0.9.1', 'v0.9.1']]);
});
