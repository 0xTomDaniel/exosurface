// page-messages#acceptance-earlier-page-opens and #acceptance-earlier-version-opens at the Exo tab rendered UI: a person
// whose surface holds pages stored in A2UI v0.9.1 by the code before A2UI 1.0 (test/earlier-pages.ts) opens the earlier
// page from the page strip's page history, and an earlier version of the page Exo changed twice from its card in the
// surface's activity. The app (app.tsx) is rendered through the SDK's app test runtime (test/app-render.ts); its RPCs run
// on server.ts, and the release owner on the real Pi CLI resumes the seeded session (test/mock-bb.ts).
import { required } from './required.ts';
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { waiter } from './wait.ts';
import { renderedApp } from './app-render.ts';
import { GUEST, JOURNAL, PACKING, TRIP, seed, storedLines } from './earlier-pages.ts';

const f = await liveFixture();
const journal = seed(f.optchatHome);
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

const main = () => required(view.container.querySelector('main'), 'the main region');
const page = (surface: string) => main().querySelector<HTMLElement>(`section[data-surface="${surface}"]`);
const until = waiter(() => `main ${JSON.stringify(view.container.querySelector('main')?.textContent ?? null)}`);
const headings = (e: Element) => [...e.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => h.textContent.trim());
// Every stored version stays as stored: the journal still holds each recorded page version line for line.
const untouched = () => { const now = readFileSync(journal, 'utf8'); return storedLines(JOURNAL).every(l => now.includes(l)); };

void test('page-messages#acceptance-earlier-page-opens: the earlier v0.9.1 page opened from the page history shows its heading as a heading, paragraph, note, table and filled-in field as stored', async () => {
  const history = () => view.container.querySelector('nav[aria-label="Earlier in this conversation"]');
  const pill = () => [...(history()?.querySelectorAll('button') ?? [])].find(b => b.textContent === TRIP.title);
  await until('the page history listing the earlier page', () => !!pill());
  fireEvent.click(required(pill(), 'the earlier page in the page history'));
  await until('the earlier page, formatted', () => !!page(TRIP.surface)?.querySelector('strong') && !!page(TRIP.surface)?.querySelector('input'));
  const shown = required(page(TRIP.surface), 'the earlier page');
  assert.ok(headings(shown).includes(TRIP.heading), shown.innerHTML);
  assert.ok(shown.textContent.includes(TRIP.paragraph), shown.textContent);
  assert.deepEqual([...shown.querySelectorAll('strong')].map(b => b.textContent), TRIP.bold);
  assert.ok(shown.textContent.includes(TRIP.note), shown.textContent);
  assert.deepEqual([...shown.querySelectorAll('table th, table td')].map(c => c.textContent.trim()).filter(Boolean), TRIP.cells);
  const field = required([...shown.querySelectorAll<HTMLInputElement>('input')].find(i => i.labels?.[0]?.textContent === TRIP.field.label), 'the text field labelled as stored');
  assert.equal(field.value, TRIP.field.value);
  assert.equal(untouched(), true);
});

void test('page-messages#acceptance-earlier-page-opens: an earlier v0.9.1 heading bound to a field shows as a heading with the field\'s value and still follows the field', async () => {
  // The page Exo drew last is on stage; its heading's text is the field's value, as stored (no literal copy).
  const field = () => [...(page(GUEST.surface)?.querySelectorAll<HTMLInputElement>('input') ?? [])].find(i => i.labels?.[0]?.textContent === GUEST.field);
  const heading = () => page(GUEST.surface)?.querySelector(GUEST.level)?.textContent.trim();
  await until('the guest page with its heading and field', () => heading() === GUEST.value && field()?.value === GUEST.value);
  fireEvent.input(required(field(), 'the guest name field'), { target: { value: 'Ada Lovelace' } });
  await until('the heading following the field', () => heading() === 'Ada Lovelace');
  assert.equal(untouched(), true);
});

void test('page-messages#acceptance-earlier-version-opens: the page\'s earlier v0.9.1 version opened from its card in the activity shows as it was then, marked as an earlier version', async () => {
  const directive = required(app.messageDirectives.find(d => d.id === 'exo-surface'), 'the exo-surface directive');
  const attributes = { surface: PACKING.surface, revision: String(PACKING.earlier.revision), action: 'edited' };
  const card = kit.renderSlot(directive, { attributes, source: `::exo-surface{surface="${PACKING.surface}" revision="${String(PACKING.earlier.revision)}" action="edited"}`, message: { id: 'card', threadId: 'primary', turnId: null, projectId: null }, openWorkspaceFile: null }, { rpc: f.rpc });
  try {
    const marked = () => [...main().querySelectorAll('[role="status"]')].some(s => s.textContent.startsWith('Earlier version'));
    await until('the card titled by its page', () => card.container.querySelector('button')?.getAttribute('aria-label') === `Open page ${PACKING.title}`);
    fireEvent.click(required(card.container.querySelector('button'), 'the card'));
    await until('the earlier version, marked', () => marked() && (page(PACKING.surface)?.textContent.includes(PACKING.earlier.day) ?? false));
    const shown = required(page(PACKING.surface), 'the earlier version');
    assert.ok(headings(shown).includes(PACKING.title), shown.innerHTML);
    assert.deepEqual(PACKING.others.filter(d => shown.textContent.includes(d)), []);
    assert.equal(untouched(), true);
  } finally { card.unmount(); }
});
