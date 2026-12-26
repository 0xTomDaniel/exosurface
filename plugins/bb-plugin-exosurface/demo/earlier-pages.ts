// #341 (spec page-messages, acceptance-earlier-page-opens, acceptance-earlier-version-opens, acceptance-stored-untouched):
// a surface whose page versions were stored in A2UI v0.9.1 by the code before A2UI 1.0 (test/earlier-pages.ts, recorded
// from gh234 0f42db4; the disposable fixture's Pi session continues with them). The person opens the earlier page from the
// page strip's page history, then the changed page's earlier version from its card in the activity; then every stored
// version is opened as the panel opens one (surfaceAt). What each shows, and whether every stored version is still in the
// journal exactly as stored.
import type { ChildProcess } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { surfaceSnapshot } from '../legacy/surface/src/snapshot-format.ts';
import { validateSnapshot } from '../legacy/surface/src/workspace.ts';
import { liveFixture, owner, bridge } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { GUEST, JOURNAL, PACKING, TRIP, VERSIONS, seed, storedLines } from '../test/earlier-pages.ts';

export async function earlierPages() {
  const f = await liveFixture(), journal = seed(f.optchatHome), stored = storedLines(JOURNAL);
  console.log(`stored page versions in the journal: ${String(stored.length)}, each in A2UI v0.9.1: ${stored.every(l => l.includes('"version":"v0.9.1"') && !l.includes('"version":"1.0"')) ? 'yes' : 'NO'}`);
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const main = () => required(view.container.querySelector('main'), 'Expected the main region');
  const page = (surface: string) => main().querySelector<HTMLElement>(`section[data-surface="${surface}"]`);
  const until = waiter(() => `main ${JSON.stringify(view.container.querySelector('main')?.textContent ?? null)}`);
  const headings = (e: Element) => [...e.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => `<${h.tagName.toLowerCase()}>${h.textContent.trim()}`);
  const untouched = () => { const now = readFileSync(journal, 'utf8'); return stored.every(l => now.includes(l)); };
  let card: { container: HTMLElement; unmount: () => void } | null = null;
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    // The page on stage holds a v0.9.1 heading whose text follows its field (stored by the raw page tool, apply_workspace).
    const guestField = () => [...(page(GUEST.surface)?.querySelectorAll<HTMLInputElement>('input') ?? [])].find(i => i.labels?.[0]?.textContent === GUEST.field);
    const guestHeading = () => page(GUEST.surface)?.querySelector(GUEST.level)?.textContent.trim();
    await until('the guest page with its bound heading', () => guestHeading() === GUEST.value && guestField()?.value === GUEST.value);
    console.log(`bound heading page ${JSON.stringify(GUEST.surface)}: headings ${JSON.stringify(headings(required(page(GUEST.surface), 'Expected the guest page')))}; field ${JSON.stringify(GUEST.field)}: ${JSON.stringify(guestField()?.value)}`);
    fireEvent.input(required(guestField(), 'Expected the guest name field'), { target: { value: 'Ada Lovelace' } });
    await until('the heading following the field', () => guestHeading() === 'Ada Lovelace');
    const followsOk = headings(required(page(GUEST.surface), 'Expected the guest page')).includes(`<${GUEST.level}>Ada Lovelace`);
    console.log(`field typed "Ada Lovelace": heading now ${JSON.stringify(guestHeading())}; bound heading shows as a heading and follows its field: ${followsOk ? 'yes' : 'NO'}`);
    // The earlier page, from the page history in the page strip.
    const pill = () => [...(view.container.querySelector('nav[aria-label="Earlier in this conversation"]')?.querySelectorAll('button') ?? [])].find(b => b.textContent === TRIP.title);
    await until('the page history listing the earlier page', () => !!pill());
    console.log(`page history lists ${JSON.stringify(TRIP.title)}; opening it`);
    fireEvent.click(required(pill(), 'Expected the earlier page in the page history'));
    await until('the earlier page, formatted', () => !!page(TRIP.surface)?.querySelector('strong') && !!page(TRIP.surface)?.querySelector('input'));
    const trip = required(page(TRIP.surface), 'Expected the earlier page');
    const cells = [...trip.querySelectorAll('table th, table td')].map(c => c.textContent.trim()).filter(Boolean), field = required([...trip.querySelectorAll<HTMLInputElement>('input')].find(i => i.labels?.[0]?.textContent === TRIP.field.label), 'Expected the text field labelled as stored').value;
    console.log(`earlier page ${JSON.stringify(TRIP.title)}: headings ${JSON.stringify(headings(trip))}; bold ${JSON.stringify([...trip.querySelectorAll('strong')].map(b => b.textContent))}`);
    console.log(`  paragraph shown: ${trip.textContent.includes(TRIP.paragraph) ? 'yes' : 'NO'}; note shown: ${trip.textContent.includes(TRIP.note) ? 'yes' : 'NO'}`);
    console.log(`  table: ${JSON.stringify(cells)}; text field ${JSON.stringify(TRIP.field.label)}: ${JSON.stringify(field)}`);
    const pageOk = headings(trip).some(h => h.endsWith(`>${TRIP.heading}`)) && trip.textContent.includes(TRIP.paragraph) && trip.textContent.includes(TRIP.note) && JSON.stringify(cells) === JSON.stringify(TRIP.cells) && field === TRIP.field.value;
    console.log(`earlier page shows heading, paragraph, note, table and filled field as stored: ${pageOk ? 'yes' : 'NO'}`);
    // The earlier version, from its card in the surface's activity.
    const directive = required(app.messageDirectives.find(d => d.id === 'exo-surface'), 'Expected the exo-surface directive'), revision = String(PACKING.earlier.revision);
    card = kit.renderSlot(directive, { attributes: { surface: PACKING.surface, revision, action: 'edited' }, source: `::exo-surface{surface="${PACKING.surface}" revision="${revision}" action="edited"}`, message: { id: 'card', threadId: 'primary', turnId: null, projectId: null }, openWorkspaceFile: null }, { rpc: f.rpc });
    const button = () => card?.container.querySelector('button');
    await until('the activity card', () => button()?.getAttribute('aria-label') === `Open page ${PACKING.title}`);
    console.log(`activity card ${JSON.stringify(button()?.getAttribute('aria-label'))} (revision ${revision}); opening it`);
    fireEvent.click(required(button(), 'Expected the activity card'));
    const status = () => [...main().querySelectorAll('[role="status"]')].map(s => s.textContent).find(t => t.startsWith('Earlier version'));
    await until('the earlier version, marked', () => !!status() && (page(PACKING.surface)?.textContent.includes(PACKING.earlier.day) ?? false));
    const version = required(page(PACKING.surface), 'Expected the earlier version');
    console.log(`marker: ${JSON.stringify(status()?.split(' · ')[0])}; page text: ${JSON.stringify(version.textContent)}`);
    const versionOk = version.textContent.includes(PACKING.earlier.day) && PACKING.others.every(d => !version.textContent.includes(d));
    console.log(`earlier version shows as it was at revision ${revision}, marked as an earlier version: ${versionOk ? 'yes' : 'NO'}`);
    let kept = untouched();
    console.log(`every stored version still in the journal exactly as stored: ${kept ? 'yes' : 'NO'}`);
    // Every stored version, opened through the server's read of the page history: A2UI 1.0, the page as it was.
    for (const { surface, revision: n, page: asStored } of VERSIONS) {
      const opened = validateSnapshot((await f.rpc.surfaceAt({ threadId: 'primary', surface, revision: n })).snapshot);
      const versions = [...new Set(opened.messages.map(m => m.version))], same = surfaceSnapshot(opened, surface) === asStored;
      console.log(`stored version ${String(n)} (page ${surface}): opens as ${JSON.stringify(versions)}; the page as it was: ${same ? 'yes' : 'NO'}`);
      kept &&= same && versions.join() === '1.0';
    }
    const after = untouched(); kept &&= after;
    console.log(`every stored version exactly as stored after opening each: ${after ? 'yes' : 'NO'}`);
    const ok = followsOk && pageOk && versionOk && kept;
    console.log(ok ? 'earlier-pages: ok' : 'earlier-pages: FAILED');
    if (!ok) throw new Error('earlier-pages failed');
  } finally {
    card?.unmount(); view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}
