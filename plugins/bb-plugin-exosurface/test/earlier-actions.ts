// #342 (spec page-messages, acceptance-earlier-page-press and acceptance-earlier-kept-refresh): a surface whose pages were
// stored in A2UI v0.9.1, before the upgrade to 1.0. Real offline turns draw "Plum plan" (kept) and "Week plan" (a Who input and
// a Book button); the owner stops; the disposable pre-upgrade fixture puts each page's stored draw back as the v0.9.1 messages
// Exo stored before #339 (literals below), and the surface starts again from that journal. Shared by
// test/earlier-actions.test.ts and demo/surfaces earlier-actions.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { liveFixture, owner, bridge } from './mock-bb.ts';
import { renderedApp } from './app-render.ts';
import { waiter } from './wait.ts';
import { required } from './required.ts';

export const PRESS_PAGE = 'Week plan';
export const KEPT_PAGE = 'Plum plan';
export const PRESSED = 'Book';
export const WHO = 'Grace';
export const ASK_UPDATE = 'Add the stones to the plum plan';
export const UPDATE = 'Buy plum stones';
/** The scripted model's answer to ASK_UPDATE: an edit adding UPDATE to the kept page, then closing words (test/mock-bb.ts). */
const ANSWERS = { [ASK_UPDATE]: `note plum: ${UPDATE} | Added the stones.` };

const CATALOG = 'urn:exosurface:catalog:exo-visual:v1';
/** Each page's draw as A2UI 1.0 writes it today, and as Exo stored it in A2UI v0.9.1 before #339 (a heading as a Text h2
 *  variant, a binding as {path}). */
const DRAWS = [
  {
    current: [
      { version: '1.0', createSurface: { surfaceId: 'plum', catalogId: CATALOG } },
      { version: '1.0', updateComponents: { surfaceId: 'plum', components: [{ id: 'root', component: 'Column', children: ['title'] }, { id: 'title', component: 'Text', text: '## Plum plan' }] } },
      { version: '1.0', updateDataModel: { surfaceId: 'plum', path: '/', value: {} } },
    ],
    stored: [
      { version: 'v0.9.1', createSurface: { surfaceId: 'plum', catalogId: CATALOG } },
      { version: 'v0.9.1', updateComponents: { surfaceId: 'plum', components: [{ id: 'root', component: 'Column', children: ['title'] }, { id: 'title', component: 'Text', text: 'Plum plan', variant: 'h2' }] } },
      { version: 'v0.9.1', updateDataModel: { surfaceId: 'plum', path: '/', value: {} } },
    ],
  },
  {
    current: [
      { version: '1.0', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
      { version: '1.0', updateComponents: { surfaceId: 'trip', components: [
        { id: 'root', component: 'Column', children: ['trip__title', 'who', 'book'] }, { id: 'trip__title', component: 'Text', text: '## Week plan' },
        { id: 'who', component: 'TextField', label: 'Who', value: { '@path': '/who' }, variant: 'shortText' }, { id: 'book__label', component: 'Text', text: 'Book' },
        { id: 'book', component: 'Button', child: 'book__label', variant: 'default', action: { event: { name: 'book', context: { who: { '@path': '/who' } } } } }] } },
      { version: '1.0', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: 'Ada' } } },
    ],
    stored: [
      { version: 'v0.9.1', createSurface: { surfaceId: 'trip', catalogId: CATALOG } },
      { version: 'v0.9.1', updateComponents: { surfaceId: 'trip', components: [
        { id: 'root', component: 'Column', children: ['trip__title', 'who', 'book'] }, { id: 'trip__title', component: 'Text', text: 'Week plan', variant: 'h2' },
        { id: 'who', component: 'TextField', label: 'Who', value: { path: '/who' }, variant: 'shortText' }, { id: 'book__label', component: 'Text', text: 'Book' },
        { id: 'book', component: 'Button', child: 'book__label', variant: 'default', action: { event: { name: 'book', context: { who: { path: '/who' } } } } }] } },
      { version: 'v0.9.1', updateDataModel: { surfaceId: 'trip', path: '/', value: { who: 'Ada' } } },
    ],
  },
];
// Loose on purpose: the fixture writes each journal entry back with every field Pi stored, changing only the messages.
const drawResult = z.object({ type: z.literal('message'), message: z.object({ role: z.literal('toolResult'), toolName: z.literal('update_exosurface'),
  details: z.object({ delta: z.object({ messages: z.array(z.unknown()) }).loose() }).loose() }).loose() }).loose();
/** The disposable pre-upgrade step: each journaled draw of DRAWS stored back as its v0.9.1 messages. Throws unless every page's
 *  draw is found exactly as `current`, so a change in what Exo draws fails here, not later. */
function preupgrade(file: string, projection: string) {
  const left = [...DRAWS], was = readFileSync(file, 'utf8').split('\n');
  const lines = was.map(line => {
    const entry = line ? drawResult.safeParse(JSON.parse(line)) : null, i = entry?.success ? left.findIndex(d => isDeepStrictEqual(d.current, entry.data.message.details.delta.messages)) : -1;
    if (!entry?.success || i < 0) return line;
    const [draw] = left.splice(i, 1), { data } = entry;
    return JSON.stringify({ ...data, message: { ...data.message, details: { ...data.message.details, delta: { ...data.message.details.delta, messages: required(draw, 'the draw').stored } } } });
  });
  if (left.length) throw new Error(`pre-upgrade fixture: draw not journaled as expected: ${JSON.stringify(left.map(d => d.current))}\n${readFileSync(file, 'utf8')}`);
  writeFileSync(file, lines.join('\n'));
  // The owner's view cursor (a byte offset at a line's end) moves with its line, as if the journal had been written so.
  const bytes = (ls: string[], n: number) => Buffer.byteLength(ls.slice(0, n).map(l => `${l}\n`).join('')), { offset, ...cursor } = projectionCursor.parse(JSON.parse(readFileSync(projection, 'utf8')));
  const at = was.findIndex((_, n) => bytes(was, n + 1) === offset);
  if (at < 0) throw new Error(`pre-upgrade fixture: the owner's cursor ${String(offset)} is not at a line's end`);
  writeFileSync(projection, JSON.stringify({ ...cursor, offset: bytes(lines, at + 1) }));
}
const projectionCursor = z.object({ offset: z.number() }).loose();
const versioned = z.object({ version: z.string() });
/** The A2UI version of each page message of the surface's first two journaled changes (the two draws, as Pi's session file stores
 *  them). */
export function storedVersions(file: string) {
  return readFileSync(file, 'utf8').split('\n').flatMap(line => { const e = line ? drawResult.safeParse(JSON.parse(line)) : null; return e?.success ? [e.data.message.details.delta.messages.map(m => versioned.parse(m).version)] : []; }).slice(0, 2);
}

/** A person's Exo tab on a surface holding "Week plan" and the kept "Plum plan" (in view), both stored in A2UI v0.9.1, opened
 *  after the owner restarted from that journal. */
export async function earlierSurface() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
  let ownerProcess = await owner(f), host = bridge(f);
  // The request that carried the last message to Exo, none (0) until this turn's is sent.
  let asked = 0;
  f.provider.deliver = (threadId, text) => { asked = host.send(threadId, text); };
  /** The turn of that message has ended: a turn's end after the bridge answered the message (test/page-changes.ts). The tab
   *  alone cannot say so: it also reads idle before the turn starts, for as long as the bridge takes to attach. */
  const ended = () => { const answered = host.lines.findIndex(l => l.value.id === asked); return answered >= 0 && host.lines.slice(answered).some(l => l.delta?.deltas.some(d => d.kind === 'turn.boundary')); };
  const started = await host.start('primary'); if (started.error) throw new Error(started.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const panel = required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel');
  let view = kit.renderSlot(panel, { subPath: '' }, { rpc: f.rpc });
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  const idle = () => !!input() && !required(input(), 'the input').disabled && view.container.querySelector('p.exo-status')?.getAttribute('data-busy') === 'false';
  const until = waiter(() => `Exo ${JSON.stringify(view.container.querySelector('section[aria-label="Exo"]')?.textContent ?? null)}; strip ${JSON.stringify(view.container.querySelector('nav[aria-label="Earlier in this conversation"]')?.textContent ?? null)}; page ${JSON.stringify(view.container.querySelector('.exo-stage [data-surface]')?.textContent ?? null)}; alerts ${JSON.stringify([...view.container.querySelectorAll('[role="alert"]')].map(a => a.textContent))}`);
  const send = async (text: string) => {
    await until('the input, idle', idle);
    asked = 0;
    fireEvent.change(required(input(), 'the input'), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until(`the bubble ${JSON.stringify(text)}`, () => view.container.querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent === text);
    await until(`Exo's finished turn on ${JSON.stringify(text)}`, () => ended() && idle());
  };
  const stop = async () => { for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null && child.signalCode === null) await new Promise(r => child.once('close', r)); } };
  const workspace = () => f.rpc.workspace({ deployment: 'main', cursor: null });
  const file = required(f.piRuns()[0], 'the primary Pi run').sessionFile;
  try {
    await send(`draw: ${PRESS_PAGE}`);
    await send('draw plum: Plum plan');
    await until('Keep on Plum plan', () => !!view.queryByRole('button', { name: 'Keep' }) && !!view.container.querySelector('.exo-stage section[data-surface="plum"]'));
    fireEvent.click(view.getByRole('button', { name: 'Keep' }));
    await until('Plum plan kept', async () => (await workspace()).delivery.checkpoint?.kept?.includes('plum') === true);
    view.unmount(); await stop();
    preupgrade(file, join(f.home, 'owner', 'projection.json'));
    ownerProcess = await owner(f); host = bridge(f);
    const again = await host.start('primary'); if (again.error) throw new Error(again.error.message);
    view = kit.renderSlot(panel, { subPath: '' }, { rpc: f.rpc });
    await until('the surface opened again on Plum plan', () => idle() && !!view.container.querySelector('.exo-stage section[data-surface="plum"]'));
  } catch (e) { view.unmount(); close(); await stop(); throw e; }
  return {
    f, kit, file, workspace, send, until,
    get view() { return view; },
    main: () => view.container.querySelector('main'),
    page: (id: string) => view.container.querySelector<HTMLElement>(`.exo-stage section[data-surface="${id}"]`),
    said: () => view.container.querySelector('section[aria-label="Exo"] [data-exo-said]'),
    /** The page strip's entries naming `title`. */
    listed: (title: string) => [...view.container.querySelectorAll('nav[aria-label="Earlier in this conversation"] button')].filter(b => (b.getAttribute('aria-label') ?? b.textContent).startsWith(title)).length,
    errors: () => [...view.container.querySelectorAll('[role="alert"]')].map(a => a.textContent),
    /** Stops the owner, the bridge and the Pi they started, then removes the fixture. */
    async end() { view.unmount(); close(); await stop(); await new Promise(r => setTimeout(r, 1000)); rmSync(f.root, { recursive: true, force: true }); },
  };
}
