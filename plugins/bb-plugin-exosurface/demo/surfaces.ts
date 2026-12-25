#!/usr/bin/env -S node --no-warnings
// Exosurface surfaces demo (ADR 0002 fallback: BB is not on this box). Drives the live entry points through the mock-BB
// harness (test/mock-bb.ts): server.ts RPC (canonical_setup, thread_bind), host.ts provider bridge and the release owner
// (legacy/primary) on the real Pi CLI; fake BB, OptChat and model at the boundary. Needs build:owner and build:runtime.
// Usage: demo/surfaces <scenario>   Scenarios are dispatched by name; later tickets add theirs to SCENARIOS.
import { modelRouting } from './model-routing.ts';
import { modelRelease } from './model-release.ts';
import { modelReleaseCompact } from './model-release-compact.ts';
import { accessiblePage } from './accessible-page.ts';
import { versionRead } from './version-read.ts';
import { snapshotRoundtrip } from './snapshot-roundtrip.ts';
import { protectedBinding } from './protected-binding.ts';
import { earlierActions } from './earlier-actions.ts';
import { earlierPages } from './earlier-pages.ts';
import { memoryFocus } from './memory-focus.ts';
import { memoryNative } from './memory-native.ts';
import { memoryNavigation } from './memory-navigation.ts';
import { memoryResume } from './memory-resume.ts';
import { compactionPoint } from './compaction-point.ts';
import { compactionOverride } from './compaction-override.ts';
import { compactionUnlisted } from './compaction-unlisted.ts';
import { activityOriginal } from './activity-original.ts';
import { activityCompacting } from './activity-compacting.ts';
import { drawing } from './drawing.ts';
import { spawn, type ChildProcess } from 'node:child_process';
import { z } from 'zod';
import CDP from 'chrome-remote-interface';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { liveFixture, installedFixture, owner, bridge, stepsTurn, stepsShown, modelRequests } from '../test/mock-bb.ts';
import { exoTab } from '../test/exo-tab.ts';
import { exoReply, inBox, inOrder, renderedApp, rightAligned, divided, pinnedToBottom, column, fadeStart, centeredIn } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { drawnSurface, faults, story } from '../test/turn-at-once.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { SHIPPED } from '../test/shipped.ts';
import { ANSWERS, ASK, BAR_WORDS, CELL_WORDS, FORMATTED, PAGE, SUMMARIES, SVG_WORDS } from '../test/markdown-page.ts';
import { ANSWERS as FLOW_ANSWERS, ASK as FLOW_ASK, BAR, MONTHS, NODES as FLOW_NODES, PAGE as FLOW_PAGE } from '../test/flow-page.ts';
import { ANSWERS as WORDS_ANSWERS, ASK as WORDS_ASK, EXPECTED as WORDS_EXPECTED, PAGE as WORDS_PAGE, marked as wordsMarked, read as readWords } from '../test/exo-block-markdown.ts';
import { ANSWERS as CURRENT_ANSWERS, ASK as CURRENT_ASK, BOLD as CURRENT_BOLD, CHANGE as CURRENT_CHANGE, HEADING as CURRENT_HEADING, PAGE as CURRENT_PAGE, checked as currentChecked, marked as currentMarked } from '../test/current-page.ts';
import { ANSWERS as QUIRK_ANSWERS, ASK as QUIRK_ASK, COLUMNS as QUIRK_COLUMNS, HIGHLIGHT as QUIRK_HIGHLIGHT, ITEMS as QUIRK_ITEMS, PAGE as QUIRK_PAGE } from '../test/quirks-page.ts';

const content = z.array(z.object({ type: z.string(), text: z.string().optional() }));
const journalMessage = z.object({ type: z.literal('message'), message: z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.union([z.string(), content]) }),
  z.object({ role: z.literal('toolResult'), toolName: z.string(), isError: z.boolean(), content }),
]) });
const journalLine = z.object({ type: z.string() });
const journalRole = z.object({ message: z.object({ role: z.string() }) });
// Pi journal lines as reply-through-page reads them (journalEntry below).
const piContent = z.array(z.union([z.object({ type: z.literal('text'), text: z.string() }), z.object({ type: z.string() })]));
const piMessage = z.discriminatedUnion('role', [
  z.object({ role: z.literal('user'), content: z.union([z.string(), piContent]) }),
  z.object({ role: z.literal('assistant'), content: piContent, stopReason: z.string() }),
  z.object({ role: z.literal('toolResult'), toolName: z.string(), content: piContent }),
  z.object({ role: z.literal('system') }),
]);
const journalMessageEntry = z.object({ type: z.literal('message'), message: piMessage });
const journalRecordEntry = z.object({ type: z.enum(['custom', 'custom_message']), customType: z.string() });
type JournalEntry = z.infer<typeof journalMessageEntry> | z.infer<typeof journalRecordEntry> | { type: 'other' };
/** One Pi journal line: a message or a pages-extension record validated by its schema; any other entry by its type only. */
function journalEntry(line: string): JournalEntry {
  const { type } = journalLine.parse(JSON.parse(line));
  if (type === 'message') return journalMessageEntry.parse(JSON.parse(line));
  if (type === 'custom' || type === 'custom_message') return journalRecordEntry.parse(JSON.parse(line));
  return { type: 'other' };
}
function messages(file: string) {
  return readFileSync(file, 'utf8').trim().split('\n').flatMap(line => {
    const raw: unknown = JSON.parse(line);
    if (journalLine.parse(raw).type !== 'message') return [];
    const { role } = journalRole.parse(raw).message;
    return role === 'user' || role === 'toolResult' ? [journalMessage.parse(raw).message] : [];
  });
}

function control(value: Element | null | undefined) {
  if (value instanceof HTMLInputElement || value instanceof HTMLTextAreaElement || value instanceof HTMLButtonElement || value instanceof HTMLSelectElement) return value;
  throw new Error('Expected a form control');
}

async function parallelThreads() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  try {
    const second = await f.rpc.thread_bind({ threadId: 'second' });
    console.log(`bound thread second -> its own OptChat profile ${second.profile} (instructions: the primary's AGENTS.md)`);
    for (const id of ['primary', 'second']) { const r = await host.start(id); if (r.error) throw new Error(`${id}: ${r.error.message}`); }
    host.send('primary', 'together: plan the week');
    host.send('second', 'together: book the cabin');
    await host.settled(['primary', 'second']);
    const runs = Object.fromEntries(f.piRuns().map(r => [r.profile, r]));
    let ok = true; const spans: Record<string, [number, number]> = {};
    const bindings: [string, string][] = [['primary', f.setup.profile], ['second', second.profile]];
    for (const [id, profile] of bindings) {
      const t = host.turn(required(id, "Expected demo element or value")), open = required(t.open, 'Expected the turn to have opened'), end = required(t.end, 'Expected the turn to have ended'); spans[id] = [open.at, end.at];
      console.log(`thread ${required(id, "Expected demo element or value").padEnd(7)} profile ${required(profile, "Expected demo element or value").padEnd(28)} pi ${String(required(runs[profile], 'Expected a Pi run').pid)}  turn ${String(open.at).padStart(5)}ms -> ${String(end.at).padStart(5)}ms  ${end.status}  reply: ${JSON.stringify(t.replies)}`);
      // Words only: each ending goes back to Exo twice, then shows (spec E11), every one from its own profile.
      ok &&= end.status === 'completed' && t.replies.length === 3 && [0, 1, 2].every(i => t.replies[i]?.startsWith(`Exo (${profile})`) === true);
    }
    const overlap = required(spans['primary'], 'Expected primary turn')[0] < required(spans['second'], 'Expected second turn')[1] && required(spans['second'], 'Expected second turn')[0] < required(spans['primary'], 'Expected primary turn')[1];
    const refusals = host.lines.filter(l => l.value.error || l.value.method === 'error').length;
    console.log(`overlap: ${overlap ? 'yes' : 'NO'}  refusals: ${String(refusals)}  (fake Pi answers a "together" turn only while the other thread's turn runs)`);
    if (!overlap || refusals || !ok) throw new Error('parallel-threads failed');
  } finally {
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000)); // Pi children stop with the owner.
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #68: the rendered Exosurface panel (package.json bb.app) on the real server RPCs; the person presses New surface.
async function newSurface() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f), { kit, app, close } = await renderedApp();
  const { fireEvent, waitFor, within, screen } = kit.testing;
  const panel = app.navPanels.find(p => p.path === 'surface');
  const view = kit.renderSlot(required(panel, "Expected demo element or value"), { subPath: '' }, { rpc: { thread_list: f.rpc.thread_list, thread_new: f.rpc.thread_new, workspace: f.rpc.workspace, exo_block: f.rpc.exo_block, exo_send: f.rpc.exo_send, canonical_setup_status: f.rpc.canonical_setup_status } });
  try {
    const sidebar = () => within(screen.getByRole('navigation', { name: 'Surfaces' }));
    const listed = () => sidebar().getAllByRole('listitem').map(li => li.textContent);
    await waitFor(() => { if (listed().length !== 1) throw new Error('sidebar not loaded'); });
    fireEvent.click(sidebar().getByRole('button', { name: 'New surface' }));
    await waitFor(() => { if (listed().length !== 2) throw new Error('no new surface listed'); }, { timeout: 10000 });
    // BB starts the spawned thread with its first message, as it does after spawn.
    const made = required(f.spawns.at(-1), 'Expected a spawned thread'), threads = (await f.rpc.thread_list(null)).threads, fresh = required(threads[1], "Expected demo element or value").threadId;
    const started = await host.start(fresh, [{ type: 'text', text: made.prompt }]);
    if (started.error) throw new Error(started.error.message);
    await waitFor(async () => { if (!(await f.rpc.workspace({ deployment: 'main', threadId: fresh, cursor: null })).ready) throw new Error('not ready'); }, { timeout: 15000 });
    const current = sidebar().getAllByRole('button').filter(b => b.getAttribute('aria-current') === 'page').map(b => b.textContent);
    const main = document.querySelector('main[aria-label="Exo"]');
    const pages = required(main, "Expected demo element or value").querySelectorAll('[data-surface]').length, page = await f.rpc.workspace({ deployment: 'main', threadId: fresh, cursor: null });
    const inputs = [...document.querySelectorAll('textarea, input[type=text], [role=textbox]')].filter(e => !e.closest('nav'));
    const chat = document.body.textContent.includes(`ThreadChat stub (${fresh})`);
    const replies = host.deltas(fresh).filter(d => d.kind === 'item.textClose').length;
    console.log(`surface in view: ${current.join(', ')} (thread ${page.threadId})`);
    console.log(`  page: ${pages === 0 && page.revision === 0 && !page.delivery.checkpoint ? 'one empty page' : `${String(pages)} drawn page(s), revision ${String(page.revision)}`}`);
    console.log(`  input: ${inputs.length ? `shown, ${inputs.every(e => ('value' in e && typeof e.value === 'string' ? e.value : e.textContent) === '') ? 'empty' : 'NOT empty'}` : chat ? `BB's conversation input of thread ${fresh} (ThreadChat), a new thread with no draft` : 'NOT shown'}`);
    console.log(`  activity: ${String(replies)} Exo message(s)`);
    console.log(`sidebar: ${listed().join(', ')}`);
    const runs = Object.fromEntries(f.piRuns().map(r => [r.profile, r.pid]));
    for (const t of threads) { const b = (await f.rpc.workspace({ deployment: 'main', ...(t.home ? {} : { threadId: t.threadId }), cursor: null })); console.log(`  ${t.title.padEnd(12)} thread ${t.threadId.padEnd(9)} pages of thread ${b.threadId}`); }
    console.log(`Exo runs: ${Object.entries(runs).map(([p, pid]) => `${p} (pi ${String(pid)})`).join(', ')}`);
    const ok = current.length === 1 && current[0] === 'New surface' && page.threadId === fresh && pages === 0 && page.revision === 0 && (inputs.length ? inputs.every(e => ('value' in e && typeof e.value === 'string' ? e.value : e.textContent) === '') : chat)
      && replies === 0 && listed().join('|') === 'Home|New surface' && required(threads[0], "Expected demo element or value").threadId === f.setup.threadId && fresh !== f.setup.threadId && !made.parentThreadId;
    if (!ok) throw new Error('new-surface failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #69, #297 (acceptance-no-chat, acceptance-exo-block-latest): the surface view after two sends on one topic. Exo answers
// on the page: the first send draws it (no closing words), the second adds to it and ends with a few words. The page in view
// carries each answer, the Exo block holds only the latest message and its words, the input is shown and empty, no chat
// column and no transcript.
async function exoBlock() {
  const f = await liveFixture();
  const sends = ['plan the week', 'plan the week, with Friday off'], monday = 'Monday: dentist at 9', friday = 'Friday: day off', words = 'Friday is clear now.';
  // The scripted model's answers (test/mock-bb.ts): a page, then an edit of it with closing words.
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [sends[0] ?? '']: `page: Week plan |  | ${monday}`, [sends[1] ?? '']: `note week_plan: ${friday} | ${words}` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => required(view.container.querySelector('main'), 'Expected the surface view');
  const reply = () => exoReply(main())?.textContent ?? '', input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => main().querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '';
  const working = () => !!main().querySelector('section[aria-label="Exo"] [role="status"]');
  const page = () => main().querySelector('.exo-stage [data-surface]')?.textContent ?? '';
  const until = waiter(() => `bubble ${JSON.stringify(said())}; words ${JSON.stringify(reply())}; page ${JSON.stringify(page())}`);
  let ok = true;
  try {
    for (const [text, answer, closing] of [[sends[0], monday, ''], [sends[1], friday, words]] as const) {
      await until('the input', () => !!input() && !control(input()).disabled);
      fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } });
      fireEvent.click(view.getByRole('button', { name: 'Send' }));
      console.log(`sent: ${JSON.stringify(text)}`);
      await until(`Exo's answer to ${JSON.stringify(text)}`, async () => said() === text && !working() && page().includes(answer) && reply() === closing && !(await f.rpc.exo_block({ threadId: 'primary' })).working);
      const shown = main().textContent + (view.container.querySelector('form[aria-label="Message Exo"]')?.textContent ?? ''), count = (x: string) => shown.split(x).length - 1;
      const chat = view.queryByTestId('bb-thread-chat') !== null, earlier = count(required(sends[0], 'Expected the first message')) !== 1;
      console.log(`  page in view carries the answer (${JSON.stringify(answer)}): ${page().includes(answer) ? 'yes' : 'NO'}`);
      console.log(`  Exo block: bubble ${JSON.stringify(said())}, closing words ${reply() ? JSON.stringify(reply()) : 'none'}`);
      console.log(`  input: shown, value ${JSON.stringify(control(input()).value)}; chat column: ${chat ? 'SHOWN' : 'none'}; earlier turn on screen: ${earlier ? 'SHOWN' : 'none'}`);
      ok &&= !chat && !earlier && control(input()).value === '' && said() === text && reply() === closing && page().includes(answer);
    }
    if (!ok) throw new Error('exo-block failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #70: two overlapping turns through the rendered surface view: send on Home, open the other surface before Exo finishes,
// send there too. The surface in view is the one the person opened throughout; afterwards each Exo block holds its own reply.
async function parallel() {
  const f = await liveFixture();
  // #297: each surface's Exo answers on a page (the scripted model, test/mock-bb.ts, still only while the other's turn runs).
  const week = 'Monday: dentist at 9', cabin = 'Cabin booked for Friday night', weekWords = 'The week is set.', cabinWords = 'Booked.';
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ 'together: plan the week': `page: Week plan | ${weekWords} | ${week}`, 'together: book the cabin': `page: Cabin trip | ${cabinWords} | ${cabin}` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const emit = inOrder(view); f.realtime.deliver = (channel, payload) => { void emit(channel, payload); };
  const stopStreams = f.streams(), t0 = Date.now(), at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  const sidebar = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const current = () => [...(sidebar()?.querySelectorAll('button[aria-current="page"]') ?? [])].map(b => b.textContent).join('|');
  const click = (title: string) => fireEvent.click(required([...required(sidebar(), "Expected demo element or value").querySelectorAll('li button')].find(b => b.textContent === title), "Expected demo element or value"));
  const block = () => exoReply(view.container), said = () => view.container.querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '';
  const page = () => view.container.querySelector('.exo-stage [data-surface]')?.textContent ?? '', idle = () => !view.container.querySelector('section[aria-label="Exo"] [role="status"]'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `in view ${current()}; bubble ${JSON.stringify(said())}; words ${JSON.stringify(block()?.textContent)}; page ${JSON.stringify(page())}`);
  // The surface in view, sampled every 20 ms; each change is printed with what the person did last.
  let did = 'opened the panel', last = '', changes: { now: string; did: string }[] = [], watching = false;
  const sampler = setInterval(() => { const now = current(); if (now !== last) { last = now; console.log(`${at()}  in view: ${now || '(none)'}   after: ${did}`); if (watching) changes.push({ now, did }); } }, 20);
  const send = async (text: string) => { await until('the input', () => !!input() && !control(input()).disabled); fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); did = `sent ${JSON.stringify(text)} on ${current()}`; console.log(`${at()}  ${did}`); };
  try {
    await until('Home in view', () => current() === 'Home');
    fireEvent.click(required([...required(sidebar(), "Expected demo element or value").querySelectorAll('button')].find(b => b.textContent === 'New surface' && !b.closest('li')), "Expected demo element or value")); did = 'pressed New surface';
    await until('the new surface', () => current() === 'New surface');
    const surface = required((await f.rpc.thread_list(null)).threads[1], "Expected demo element or value").threadId;
    const started = await host.start(surface, [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }]); if (started.error) throw new Error(started.error.message);
    await until('the new surface ready', () => !!input() && !control(input()).disabled && block()?.textContent === '');
    click('Home'); did = 'opened Home';
    await until('Home in view', () => current() === 'Home');
    console.log(`--- two overlapping turns (fake model answers a "together" turn only while another surface's turn runs, else "ALONE") ---`);
    await new Promise(r => setTimeout(r, 100)); watching = true; // the sampler has seen Home in view
    await send('together: plan the week');
    await until('Home working', () => block()?.textContent === 'Reading your message');
    click('New surface'); did = 'opened New surface while Home\'s turn runs';
    await until('the new surface', () => current() === 'New surface');
    await send('together: book the cabin');
    await host.settled(['primary', surface]);
    const one = host.turn('primary'), two = host.turn(surface), oneEnd = required(one.end, 'Expected Home\'s turn to have ended'), twoEnd = required(two.end, 'Expected the surface\'s turn to have ended'), oneOpen = required(one.open, 'Expected Home\'s turn to have opened'), twoOpen = required(two.open, 'Expected the surface\'s turn to have opened'), overlap = oneOpen.at < twoEnd.at && twoOpen.at < oneEnd.at;
    console.log(`${at()}  both turns ended; Home's ${String(oneOpen.at)}->${String(oneEnd.at)}ms, New surface's ${String(twoOpen.at)}->${String(twoEnd.at)}ms (bridge clock), overlap: ${overlap ? 'yes' : 'NO'}`);
    await new Promise(r => setTimeout(r, 5500)); // one more full poll of the page in view
    watching = false;
    // After its first turn the surface is named by the fixture's namer (#82): the same surface under its new label.
    const same = (label: string) => label === f.model.state.reply ? 'New surface' : label;
    const stayed = changes.map(c => same(c.now)).filter((v, i, a) => v !== a[i - 1]).join(' > ') === 'New surface' && same(current()) === 'New surface';
    console.log(`surface in view throughout: ${['Home', ...changes.map(c => c.now)].join(' > ')} (${stayed ? 'only where the person went' : 'CHANGED BY EXO'})`);
    console.log('--- each surface\'s Exo block afterwards ---');
    await until('the new surface\'s answer on its page', () => idle() && said() === 'together: book the cabin' && page().includes(cabin) && block()?.textContent === cabinWords);
    const theirs = `bubble ${JSON.stringify(said())}, page carries ${JSON.stringify(cabin)}: ${page().includes(cabin) ? 'yes' : 'NO'}, closing words ${block()?.textContent ? JSON.stringify(block()?.textContent) : 'none'}`;
    console.log(`New surface: ${theirs}`);
    const theirsOk = block()?.textContent === cabinWords && page().includes(cabin);
    click('Home'); did = 'went back to Home';
    await until('Home\'s answer on its page', () => current() === 'Home' && idle() && said() === 'together: plan the week' && page().includes(week) && block()?.textContent === weekWords);
    const home = `bubble ${JSON.stringify(said())}, page carries ${JSON.stringify(week)}: ${page().includes(week) ? 'yes' : 'NO'}, closing words ${block()?.textContent ? JSON.stringify(block()?.textContent) : 'none'}`;
    console.log(`Home:        ${home}`);
    const ok = stayed && overlap && theirsOk && block()?.textContent === weekWords && page().includes(week) && !page().includes(cabin) && said() === 'together: plan the week';
    if (!ok) throw new Error('parallel failed');
  } finally {
    clearInterval(sampler); stopStreams(); view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #79: the rendered surface view of a surface whose stored name is "Garden plan", after its sends: the name on top, then the
// Exo block opening the page (the latest message as a bubble, Exo's reply as plain text), then the page; no earlier message.
// #81 (owner walkthrough, PR #89): an earlier page about the week puts its pill in the page strip, which sits under the
// title, above the Exo block, set off from it by a hairline.
async function opening() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const surface = (await f.rpc.thread_new(null)).threadId;
  f.retitle(surface, 'Garden plan'); // BB's stored name of the thread
  const started = await host.start(surface, [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }]); if (started.error) throw new Error(started.error.message);
  const { kit, app, close, browser } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), sidebar = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const block = () => view.container.querySelector('section[aria-label="Exo"]'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => block()?.querySelector('[data-exo-said]'), reply = () => exoReply(view.container);
  const until = waiter(() => `page: ${main()?.textContent}`);
  try {
    await until('the sidebar', () => [...(sidebar()?.querySelectorAll('li button') ?? [])].some(b => b.textContent === 'Garden plan'));
    fireEvent.click(required([...required(sidebar(), "Expected demo element or value").querySelectorAll('li button')].find(b => b.textContent === 'Garden plan'), "Expected demo element or value"));
    const sends = ['draw week: Week plan', 'draw beds: Garden beds', 'add a row of tomatoes'], latest = sends.at(-1);
    let scroll = '';
    for (const text of sends) {
      await until('the input', () => !!input() && !control(input()).disabled && reply()?.textContent !== 'Reading your message');
      // The person has scrolled down the surface before the latest send (jsdom: the scroll container's position only).
      if (text === latest) required(main(), "Expected demo element or value").scrollTop = 400;
      const was = required(main(), "Expected demo element or value").scrollTop, asked = browser.scrolls.length;
      fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } });
      fireEvent.click(view.getByRole('button', { name: 'Send' }));
      console.log(`sent: ${JSON.stringify(text)}`);
      if (text === latest) { await until('the send accepted', () => control(input()).value === '' && said()?.textContent === text); scroll = `scrolled ${String(was)} -> ${String(required(main(), "Expected demo element or value").scrollTop)} after send, requested ${JSON.stringify(browser.scrolls.slice(asked))}`; console.log(`  ${scroll}`);
        await until('the working block', () => reply()?.textContent === 'Reading your message'); console.log(`  while working: bubble ${JSON.stringify(said()?.textContent)}, block ${JSON.stringify(required(reply(), "Expected demo element or value").textContent)}`); }
      await until(`the reply to ${JSON.stringify(text)}`, () => said()?.textContent === text && !!reply()?.textContent.startsWith('Exo (') && required(reply(), "Expected demo element or value").textContent.endsWith(`: ${text}`));
    }
    await until('the drawn page', () => !!required(main(), "Expected demo element or value").querySelector('[data-surface]')?.firstElementChild?.tagName.includes('-'));
    // Everything shown at the top of the surface, in screen (document) order.
    const shown = (el: Element) => { for (let at: Element | null = el; at; at = at.parentElement) if (at.getAttribute('aria-hidden') === 'true' || getComputedStyle(at).display === 'none') return false; return true; };
    const parts = [...required(main(), "Expected demo element or value").querySelectorAll('h1, nav, [data-exo-said], [data-exo-remark], [data-surface]')].filter(el => shown(el) && (el.tagName !== 'NAV' || !!el.querySelector('button[aria-pressed]')));
    const kind = (el: Element) => el.tagName === 'H1' ? 'title' : el.tagName === 'NAV' ? 'strip' : el.hasAttribute('data-exo-said') ? 'bubble' : el.hasAttribute('data-exo-remark') ? 'words' : 'page';
    const strip = parts.find(el => kind(el) === 'strip'), pillsOf = (el: Element) => JSON.stringify([...el.querySelectorAll('button[aria-pressed]')].map(b => b.textContent));
    // The page shows as its title and its rendered root element (its A2UI element, under this bundle's own tag name).
    const pageText = (el: Element) => `${JSON.stringify(el.getAttribute('aria-label'))}, rendered as <${el.firstElementChild?.tagName.toLowerCase()}>`;
    console.log('--- the surface view, top to bottom ---');
    for (const el of parts) {
      const k = kind(el); // presentation from computed styles (test/app-render.ts); true layout: the owner's RDP walkthrough
      console.log(`${k.padEnd(6)} ${k === 'page' ? pageText(el) : k === 'strip' ? `pills ${pillsOf(el)}  (${divided(el, required(block(), "Expected demo element or value")) ? 'hairline below it, before the Exo block' : 'NO hairline before the Exo block'})` : JSON.stringify(el.textContent)}${k === 'bubble' ? `  (${rightAligned(el) ? 'right-aligned' : 'NOT right-aligned'})` : ''}${k === 'words' ? `  (${inBox(el) ? 'IN A BOX' : 'part of the page, no box'})` : ''}`);
    }
    const first = sends.slice(0, -1).some(t => view.container.textContent.includes(t));
    console.log(`earlier messages ${sends.slice(0, -1).map(t => JSON.stringify(t)).join(', ')}: ${first ? 'SHOWN' : 'absent'}`);
    const order = parts.map(kind).join(' > ');
    console.log(`order: ${order}`);
    // The words are drawn as part of the page in view: inside it, under its title (#297, acceptance-opening).
    const wordsEl = parts.find(el => kind(el) === 'words'), pageEl = parts.find(el => kind(el) === 'page'), heading = pageEl?.querySelector('h1, h2, h3');
    const underTitle = !!wordsEl && !!pageEl && !!heading && pageEl.contains(wordsEl) && !!(heading.compareDocumentPosition(wordsEl) & Node.DOCUMENT_POSITION_FOLLOWING);
    console.log(`words drawn inside the page in view, under its title ${JSON.stringify(heading?.textContent)}: ${underTitle ? 'yes' : 'NO'}`);
    const viewOk = scroll.startsWith('scrolled 400 -> 0 after send') && underTitle && order === 'title > strip > bubble > page > words' && required(parts[0], "Expected demo element or value").textContent === 'Garden plan' && pillsOf(required(strip, "Expected demo element or value")) === '["Week plan"]' && divided(required(strip, "Expected demo element or value"), required(block(), "Expected demo element or value")) && required(said(), "Expected demo element or value").textContent === latest && required(reply(), "Expected demo element or value").textContent.endsWith(`: ${latest}`) && rightAligned(required(said(), "Expected demo element or value")) && !inBox(required(reply(), "Expected demo element or value")) && !first
      && ![...view.container.querySelectorAll('h1, h2, h3, h4, h5, h6')].some(h => h.textContent.includes('Exosurface'));
    // The same send to top for a person who asked their system for reduced motion (jsdom: the requested scroll only; the
    // visible easing is the owner's RDP re-check).
    browser.reducedMotion = true; required(main(), "Expected demo element or value").scrollTop = 400;
    const again = 'and some basil', before = browser.scrolls.length;
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: again } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until('the reduced-motion send accepted', () => control(input()).value === '' && said()?.textContent === again);
    const reduced = JSON.stringify(browser.scrolls.slice(before)), behavior = (r: string) => r === '[{"top":0,"behavior":"smooth"}]' ? 'smooth' : r === '[{"top":0,"behavior":"auto"}]' ? 'instant' : `UNEXPECTED ${r}`;
    const requested = `scroll to top requested: ${behavior(scroll.slice(scroll.indexOf('requested ') + 10))} (reduced motion: ${behavior(reduced)})`;
    console.log(requested);
    await until('the reply to the reduced-motion send', () => !!(reply()?.textContent.endsWith(`: ${again}`)));
    const ok = requested === 'scroll to top requested: smooth (reduced motion: instant)' && viewOk;
    if (!ok) throw new Error('opening failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #81: one page at a time. A page about the week, then a message about the garden and Exo's finished turn (nobody scrolls,
// clicks or types): the rendered pages in view (one, the garden's) and the page strip's pills (the week's); then Exo asks
// for the garden page beside a new seed list page: still one page in view, the garden page a pill.
async function onePage() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const reply = () => exoReply(view.container);
  const shown = (el: Element) => { for (let at: Element | null = el; at; at = at.parentElement) if (at.getAttribute('aria-hidden') === 'true' || at.hasAttribute('hidden') || getComputedStyle(at).display === 'none') return false; return true; };
  const inView = () => [...required(main(), "Expected demo element or value").querySelectorAll('section[data-surface]')].filter(shown).map(s => s.getAttribute('aria-label'));
  const pills = () => [...required(main(), "Expected demo element or value").querySelectorAll('nav button[aria-pressed]')].filter(shown).map(b => b.textContent);
  // The surface view top down: the title, the page strip (the navigation holding the pills), the Exo block, the page in view.
  const order = () => [...required(main(), "Expected demo element or value").querySelectorAll('h1, nav, section[aria-label="Exo"], section[data-surface]')].filter(el => shown(el) && (el.tagName !== 'NAV' || !!el.querySelector('button[aria-pressed]')))
    .map(el => el.tagName === 'H1' ? 'title' : el.tagName === 'NAV' ? `strip${divided(el, required(required(main(), "Expected demo element or value").querySelector('section[aria-label="Exo"]'), "Expected demo element or value")) ? ' (hairline below)' : ''}` : el.getAttribute('aria-label') === 'Exo' ? 'Exo block' : `page ${JSON.stringify(el.getAttribute('aria-label'))}`).join(' > ');
  const until = waiter(() => `in view ${JSON.stringify(inView())}`);
  const send = async (text: string, page: string) => {
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } });
    fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until(`Exo's finished turn on ${JSON.stringify(text)}`, () => reply()?.textContent === `Exo (${f.setup.profile}): ${text}` && inView().includes(page));
    console.log(`sent ${JSON.stringify(text)}; Exo's turn finished, nothing scrolled, clicked or typed since`);
    console.log(`  pages in view (${String(inView().length)}): ${JSON.stringify(inView())}`);
    console.log(`  page strip pills: ${JSON.stringify(pills())}`);
    console.log(`  top down: ${order()}`);
  };
  try {
    await send('draw week: Week plan', 'Week plan');
    await send('draw garden: Garden plan', 'Garden plan');
    const topic = JSON.stringify(inView()) === '["Garden plan"]' && JSON.stringify(pills()) === '["Week plan"]' && order() === 'title > strip (hairline below) > Exo block > page "Garden plan"';
    await send('draw seeds: Seed list beside garden', 'Seed list');
    const beside = JSON.stringify(inView()) === '["Seed list"]' && pills().includes('Garden plan');
    if (!topic || !beside) throw new Error('one page failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #142 (bug #134; spec E1, E8): turns on Home that draw different pages (the week's, then the garden's, then a message on
// the garden page that draws nothing); then the earlier page opened from the page strip, and back to the latest. For each page
// opened: the message bubble and reply its Exo block shows, which must be that page's own.
async function exoBlockOwnPage() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => required(main(), "Expected demo element or value").querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '', reply = () => exoReply(required(main(), "Expected demo element or value"))?.textContent ?? '';
  const shown = (el: Element) => { for (let at: Element | null = el; at; at = at.parentElement) if (at.getAttribute('aria-hidden') === 'true' || getComputedStyle(at).display === 'none') return false; return true; };
  const inView = () => [...required(main(), "Expected demo element or value").querySelectorAll('section[data-surface]')].filter(shown).map(s => s.getAttribute('aria-label')).join(', ');
  const pills = () => [...required(main(), "Expected demo element or value").querySelectorAll('nav button[aria-pressed]')].filter(shown);
  const until = waiter(() => `in view ${inView()}; bubble ${JSON.stringify(said())}; reply ${JSON.stringify(reply())}`);
  const own: Record<string, string> = { 'Week plan': 'draw week: Week plan', 'Garden plan': 'and the roses by the fence' };
  let ok = true;
  const sendText = (text: string | undefined) => { fireEvent.change(required(input(), "Expected the message input"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); };
  const openWeek = async () => { await until('the kept week page as a pill', () => pills().some(b => b.textContent.startsWith('Week plan'))); fireEvent.click(required(pills().find(b => b.textContent.startsWith('Week plan')), "Expected the kept week page pill")); };
  const show = async (how: string, page: string) => {
    await until(`${page} in view with its own block`, () => inView() === page && said() === own[page] && reply() === `Exo (${f.setup.profile}): ${own[page]}`);
    const other = Object.entries(own).filter(([p]) => p !== page).some(([, t]) => required(required(main(), "Expected demo element or value").querySelector('section[aria-label="Exo"]'), "Expected demo element or value").textContent.includes(t));
    console.log(`${how}: page in view ${JSON.stringify(inView())}`);
    console.log(`  Exo block bubble: ${JSON.stringify(said())}`);
    console.log(`  Exo block reply:  ${JSON.stringify(reply())}`);
    console.log(`  another page's turn in the block: ${other ? 'SHOWN' : 'none'}`);
    // #297: the page in view carries its own answer (the page Exo drew in reply, its title on top) and nothing of another page's turn.
    const section = required(main(), "Expected demo element or value").querySelector('.exo-stage [data-surface]'), title = section?.querySelector('h1, h2, h3')?.textContent;
    const elsewhere = Object.entries(own).filter(([p]) => p !== page).some(([, t]) => !!section?.textContent.includes(t));
    console.log(`  page carries its own answer (titled ${JSON.stringify(title)}), another page's turn on it: ${elsewhere ? 'SHOWN' : 'none'}`);
    ok &&= !other && title === page && !elsewhere;
  };
  try {
    // acceptance-exo-block-own-page: a kept page Exo made in reply to one message; the person sends a message about
    // another topic, waits for Exo's finished turn, then opens the kept page from the page strip.
    for (const [text, page] of [['draw week: Week plan', 'Week plan'], ['draw garden: Garden plan', 'Garden plan'], ['and the roses by the fence', 'Garden plan']]) {
      await until('the input', () => !!input() && !control(input()).disabled);
      sendText(text);
      await until(`Exo's finished turn on ${JSON.stringify(text)}`, () => reply() === `Exo (${f.setup.profile}): ${text}` && inView() === page);
      console.log(`sent ${JSON.stringify(text)}; Exo's turn finished; page in view ${JSON.stringify(inView())}`);
      if (page === 'Week plan') {
        await until('Keep on the idle week page', () => !!input() && !control(input()).disabled && !!view.queryByRole('button', { name: 'Keep' }));
        fireEvent.click(view.getByRole('button', { name: 'Keep' }));
        await until('public canonical kept metadata', async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).delivery.checkpoint?.kept?.includes('week') === true);
        await until('week marked kept in the strip', () => !!view.queryByRole('button', { name: 'Week plan (kept)' }));
        console.log('pressed Keep on "Week plan"; canonical kept refs: [week]; the strip marks Week plan kept');
      }
    }
    await show('latest page', 'Garden plan');
    await openWeek();
    await show('kept page opened from the page strip', 'Week plan');
    fireEvent.click(view.getByRole('button', { name: 'Back to the current topic' }));
    await show('back to the current topic', 'Garden plan');
    // Exo withdraws the garden page (at the surface's current revision: Keep committed one too); the stage falls back to
    // the week page, and a message that draws nothing is on it.
    const withdraw = `call: ${JSON.stringify({ baseRevision: (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision, delete: ['garden'] })}`;
    sendText(withdraw);
    await until('the garden page withdrawn', () => !!(inView() === 'Week plan' && input() && !control(input()).disabled));
    console.log(`sent ${JSON.stringify(withdraw)}; Exo's turn finished; page in view ${JSON.stringify(inView())}`);
    const quiet = 'and the hedge along the path';
    sendText(quiet);
    own['Week plan'] = quiet;
    await show('after Exo withdrew the page in view, a message that draws nothing', 'Week plan');
    // #215: from that earlier page, a message about another topic: the new page Exo draws carries the exchange, and the
    // earlier page keeps its own.
    const topic = 'draw orchard: Orchard plan';
    await until('the input', () => !!input() && !control(input()).disabled);
    sendText(topic);
    own['Orchard plan'] = topic;
    await show('a new topic sent from the earlier page', 'Orchard plan');
    await openWeek();
    await show('the earlier page opened again from the page strip', 'Week plan');
    if (!ok) throw new Error('exo-block-own-page failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #187 (spec pages-and-activity E10, S3): the rendered surface view; Exo draws a kept page with a button, then a later page;
// the person opens the kept page from the page strip, sends a question about it, which Exo answers on it (#297), and presses
// the kept page's button, which draws nothing. Each page's Exo block, as the view shows it.
async function exoBlockSentPage() {
  const f = await liveFixture();
  // #297: the question about the kept page is answered on it (the scripted model adds a line to the plum page, no closing words).
  const question = 'which plums are ripe?', ripe = 'The two plums by the gate are ripe.';
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [question]: `note plum: ${ripe}` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => required(main(), "Expected demo element or value").querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '', reply = () => exoReply(required(main(), "Expected demo element or value"))?.textContent ?? '';
  const inView = () => [...required(main(), "Expected demo element or value").querySelectorAll('.exo-stage [data-surface]')].map(s => s.getAttribute('aria-label')).join(', ');
  const pills = () => [...required(main(), "Expected demo element or value").querySelectorAll('nav button[aria-pressed]')];
  const until = waiter(() => `in view ${inView()}; bubble ${JSON.stringify(said())}; reply ${JSON.stringify(reply())}`);
  const idle = () => !!input() && !control(input()).disabled && required(main(), "Expected demo element or value").querySelector('p.exo-status')?.getAttribute('data-busy') === 'false' && !required(main(), "Expected demo element or value").querySelector('section[aria-label="Exo"] [role="status"]');
  const answer = (text: string) => `Exo (${f.setup.profile}): ${text}`;
  const send = async (text: string, page: string) => {
    await until('the input', idle);
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    // A page command's words are drawn as page text (Markdown drops JSON's escapes): read them as the journal holds them.
    await until(`Exo's finished turn on ${JSON.stringify(text)}`, async () => inView() === page && (text.startsWith('call: ') ? (await f.rpc.exo_block({ threadId: 'primary' })).words === answer(text) && said() === text && !!reply() : reply() === answer(text)));
    console.log(`sent ${JSON.stringify(text.length > 60 ? text.slice(0, 57) + '...' : text)}; Exo's turn finished; page in view ${JSON.stringify(inView())}`);
  };
  let ok = true;
  const show = (what: string, page: string, bubble: string, words: string) => {
    const right = inView() === page && said() === bubble && reply() === (words ? answer(words) : '');
    console.log(`${what}: page in view ${JSON.stringify(inView())}`);
    console.log(`  Exo block bubble: ${JSON.stringify(said())}`);
    console.log(`  Exo block reply:  ${JSON.stringify(reply())}`);
    ok &&= right;
  };
  try {
    const snapshot = '- region "Plum plan" [ref=plum]:\n  - heading "Plum plan" [ref=title]\n  - button "Pick plums" [ref=pick] [action=pick]';
    await send(`call: ${JSON.stringify({ baseRevision: 0, snapshot })}`, 'Plum plan');
    await until('Keep on the idle drawn page', () => idle() && !!view.queryByRole('button', { name: 'Keep' }));
    fireEvent.click(view.getByRole('button', { name: 'Keep' }));
    await until('public canonical kept metadata', async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).delivery.checkpoint?.kept?.includes('plum') === true);
    await until('plum marked kept in the strip', () => !!view.queryByRole('button', { name: 'Plum plan (kept)' }));
    console.log('pressed literal Keep; canonical workspace delivery kept refs: [plum]; strip marks Plum plan kept');
    await send('draw pear: Pear plan', 'Pear plan');
    if (!view.queryByRole('button', { name: 'Plum plan (kept)' }) || !view.queryByRole('button', { name: 'Pear plan' })) throw new Error('kept and new page must both be listed');
    fireEvent.click(view.getByRole('button', { name: 'Plum plan (kept)' }));
    await until('the plum page in view', () => inView() === 'Plum plan');
    console.log('opened "Plum plan" from the page strip; "Pear plan" stays on stage');
    fireEvent.click(view.getByRole('button', { name: 'Settings' }));
    await until('settings opened', () => !!view.queryByRole('button', { name: 'Close' }));
    fireEvent.click(view.getByRole('button', { name: 'Close' }));
    fireEvent.click(required([...view.container.querySelectorAll('nav[aria-label="Surfaces"] > button')].find(button => button.textContent === 'New surface'), "Expected demo element or value"));
    await until('another surface opened', () => view.container.querySelector('nav[aria-label="Surfaces"] li button[aria-current="page"]')?.textContent !== 'Home');
    fireEvent.click(required([...view.container.querySelectorAll('nav[aria-label="Surfaces"] li button')].find(button => button.textContent === 'Home'), "Expected demo element or value"));
    await until('earlier selected page restored after away/back', () => inView() === 'Plum plan');
    console.log('Settings close and surface away/back preserve selected Plum plan, without changing the model stage');
    // #189: Pi journals an updated system prompt after the send's origin, before its user message.
    writeFileSync(join(f.optchatHome, 'system-prompt'), 'Keep the full surface conversation.');
    const originalSend = f.rpc.exo_send, payloads: Parameters<typeof originalSend>[0][] = [];
    f.rpc.exo_send = async (payload: Parameters<typeof originalSend>[0]) => { payloads.push(payload); return originalSend(payload); };
    try {
      await until('the input', idle);
      fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: question } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
      await until(`Exo's answer on the kept page`, async () => said() === question && inView() === 'Plum plan' && !!main()?.querySelector('.exo-stage [data-surface]')?.textContent.includes(ripe) && !(await f.rpc.exo_block({ threadId: 'primary' })).working);
      console.log(`sent ${JSON.stringify(question)}; Exo's turn finished; page in view ${JSON.stringify(inView())}`);
    } finally { f.rpc.exo_send = originalSend; }
    if (JSON.stringify(payloads) !== JSON.stringify([{ threadId: 'primary', text: question, page: 'plum' }])) throw new Error('selected-page send payload differs');
    const request = modelRequests(f).filter(r => r.profile === f.setup.profile).at(-1);
    const asked = modelRequests(f).filter(r => r.profile === f.setup.profile && JSON.stringify(r.started).includes(question)).at(-1);
    const user = required(asked, "Expected demo element or value").started.findIndex(message => message.role === 'user' && JSON.stringify(message.content).includes(question));
    if (user < 0 || !required(asked, "Expected demo element or value").started.slice(0, user).some(message => message.role === 'system')) throw new Error('Pi did not emit a system update before the question');
    const context = JSON.stringify(required(request, "Expected demo element or value").messages);
    if (!context.includes('Plum plan') || !context.includes('Pear plan')) throw new Error('model lost surface context');
    const selected = await f.rpc.exo_block({ threadId: 'primary', page: 'plum' }), newer = await f.rpc.exo_block({ threadId: 'primary', page: 'pear' });
    if (selected.said !== question || selected.words !== '' || newer.said !== 'draw pear: Pear plan' || newer.words !== answer('draw pear: Pear plan')) throw new Error('public page association differs');
    console.log('Pi public message_start: system update -> question; selected-page RPC payload and both page associations verified; full thread context retained');
    // #215: the page the question came from is made current before Exo's context is built, so the model's stage names it.
    const modelStage = [...context.matchAll(/EXOSURFACE revision \d+\. Stage: ([^.]+)\./g)].at(-1)?.[1];
    const nativeStage = (await f.rpc.workspace({ deployment: 'main', cursor: null })).delivery.checkpoint?.layout?.focus;
    console.log(`current page before Exo's context: model stage ${JSON.stringify(modelStage)}, native stage ${JSON.stringify(nativeStage)}`);
    ok &&= modelStage === 'plum' && nativeStage === 'plum';
    console.log(`  kept page carries the answer: ${main()?.querySelector('.exo-stage [data-surface]')?.textContent.includes(ripe) ? 'yes' : 'NO'}`);
    show('after the question (answered on the kept page)', 'Plum plan', question, '');
    await until('the page to take a press', idle);
    fireEvent.click(view.getByRole('button', { name: 'Pick plums' }));
    const line = '▸ Plum plan · Pick plums';
    await until('Exo\'s finished turn on the press', () => reply() === answer(line));
    console.log(`pressed "Pick plums" on "Plum plan" (draws nothing); Exo's turn finished; page in view ${JSON.stringify(inView())}`);
    show('after the press', 'Plum plan', 'Pick plums', line);
    // The later page keeps its own exchange: opened from the page strip.
    fireEvent.click(view.getByRole('button', { name: 'Pear plan' }));
    await until('the pear page in view', () => inView() === 'Pear plan' && said() === 'draw pear: Pear plan');
    show('later page opened from the page strip', 'Pear plan', 'draw pear: Pear plan', 'draw pear: Pear plan');
    if (!ok) throw new Error('exo-block-sent-page failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #297 (spec E11, acceptance-reply-through-page): Exo answers through the page. On a page, the person asks something the
// scripted model first answers only in words; the pages extension sends that ending back, and Exo answers on a page and ends
// with no words. Then a model that only ever answers in words: sent back twice, then its words show as a last resort and the
// activity records the miss. #350 (E11's second look, E8, acceptance-closing-remark): a page change ending with words goes
// back once; Exo either ends with no words (the page alone answers) or keeps words, shown once under the page title.
// The journal and the rendered view, as the person sees them.
async function replyThroughPage() {
  const f = await liveFixture();
  const week = 'What does the week look like?', garden = 'Where should the tomatoes go?', saturday = 'Is Saturday still free?';
  const words = 'Yes, Saturday still works: nothing else is booked that day.';
  const sunday = 'What about Sunday?', rain = 'And if it rains on Sunday?';
  const repeated = 'Sunday is free: nothing is booked.', kept = 'I can move the picnic indoors if you want.';
  // The fake model's scripted answers (test/mock-bb.ts): a page with no closing words; words first, then a page; words only.
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [week]: 'page: Week plan |  | Monday: dentist at 9 ; Friday: day off', [garden]: 'ask: Garden beds |  | Tomatoes along the south fence ; Basil between the tomatoes', [saturday]: `words: ${words}`, [sunday]: `page: Sunday | ${repeated} | ${repeated} | `, [rain]: `page: Rainy Sunday | ${kept} | Picnic moves to Monday if it rains` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = z.object({ error: z.object({ message: z.string() }).optional() }).parse(await host.start('primary')); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => main()?.querySelector('section[aria-label="Exo"] [data-exo-said]')?.textContent ?? '', reply = () => (main() ? exoReply(required(main(), "Expected demo element or value")) : null)?.textContent ?? '';
  const working = () => !!main()?.querySelector('section[aria-label="Exo"] [role="status"]');
  const inView = () => [...(main()?.querySelectorAll('.exo-stage [data-surface]') ?? [])].map(s => s.getAttribute('aria-label')).join(', ');
  const pageText = () => main()?.querySelector('.exo-stage [data-surface]')?.textContent ?? '';
  const until = waiter(() => `in view ${inView()}; bubble ${JSON.stringify(said())}; block ${JSON.stringify(reply())}`);
  const session = () => required(z.array(z.object({ profile: z.string(), sessionFile: z.string() })).parse(f.piRuns()).find(r => r.profile === f.setup.profile), 'Expected the primary Pi run').sessionFile;
  // The events of the person's latest message's turn in Pi's journal, in order: Exo's endings (its final words, none for no
  // words), its tool steps, and the pages extension's refusals and misses (spec E11). Each line Pi wrote is validated as the
  // record this demo reads; an incompatible one fails naming its line.
  type TurnEvent = { kind: 'ends'; words: string } | { kind: 'tool' } | { kind: 'tool result'; tool: string } | { kind: 'refused' } | { kind: 'miss' } | { kind: 'returned' };
  const turnLog = (message: string): TurnEvent[] => {
    const file = session(), entries = readFileSync(file, 'utf8').trim().split('\n').map((line, i) => {
      try { return journalEntry(line); } catch (e) { throw new Error(`Pi journal ${file} line ${String(i + 1)} is not a record this demo reads: ${e instanceof Error ? e.message : String(e)}`); }
    });
    const from = entries.map(e => e.type === 'message' && e.message.role === 'user' && JSON.stringify(e.message.content).includes(message)).lastIndexOf(true);
    return entries.slice(from + 1).flatMap((e): TurnEvent[] => {
      if (e.type === 'custom' || e.type === 'custom_message') return e.customType === 'exosurface-reply-refused' ? [{ kind: 'refused' }] : e.customType === 'exosurface-reply-miss' ? [{ kind: 'miss' }] : e.customType === 'exosurface-remark-returned' ? [{ kind: 'returned' }] : [];
      if (e.type !== 'message') return [];
      if (e.message.role === 'toolResult') return [{ kind: 'tool result', tool: e.message.toolName }];
      if (e.message.role !== 'assistant') return [];
      if (e.message.stopReason === 'toolUse') return [{ kind: 'tool' }];
      return [{ kind: 'ends', words: e.message.content.flatMap(c => c.type === 'text' && 'text' in c ? [c.text] : []).join('') }];
    });
  };
  const describe = (e: TurnEvent) => e.kind === 'ends' ? `Exo ends with ${e.words ? JSON.stringify(e.words) : 'no words'}` : e.kind === 'tool' ? 'Exo calls a tool' : e.kind === 'tool result' ? `${e.tool} result` : e.kind === 'returned' ? 'exosurface-remark-returned' : `exosurface-reply-${e.kind}`;
  const count = (log: TurnEvent[], kind: TurnEvent['kind']) => log.filter(e => e.kind === kind).length;
  const endings = (log: TurnEvent[]) => log.flatMap(e => e.kind === 'ends' ? [e.words] : []);
  const send = async (text: string, page: string) => {
    await until('the input', () => !!input() && !control(input()).disabled && !working());
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until(`Exo's finished turn on ${JSON.stringify(text)}`, async () => { const b = await f.rpc.exo_block({ threadId: 'primary' }); return said() === text && !working() && inView() === page && !b.working && reply().trim() === b.words.trim(); });
    console.log(`sent ${JSON.stringify(text)}; Exo's turn finished`);
    for (const event of turnLog(text)) console.log(`  journal: ${describe(event)}`);
    console.log(`  page in view: ${JSON.stringify(inView())}`);
    console.log(`  Exo block bubble: ${JSON.stringify(said())}`);
    console.log(`  Exo block words: ${reply() ? JSON.stringify(reply().trim()) : 'none'}`);
  };
  try {
    // Behaviour only (the journal's tool steps above are diagnostic): how many endings went back, which words were refused
    // and never shown, what the page in view carries, and the bounded miss.
    // The page in view renders its content after its title: wait for the answer on it, bounded, before reading the screen.
    const carries = async (text: string) => { try { await until(`${JSON.stringify(text)} on the page in view`, () => pageText().includes(text), 10000); return true; } catch { return false; } };
    await send(week, 'Week plan');
    const weekLog = turnLog(week), weekCarried = await carries('Monday: dentist at 9');
    let ok = reply() === '' && count(weekLog, 'refused') === 0 && count(weekLog, 'miss') === 0 && endings(weekLog).at(-1) === '' && weekCarried;
    await send(garden, 'Garden beds');
    const first = 'In words: Garden beds.';
    const sentBack = turnLog(garden), gardenCarried = await carries('Tomatoes along the south fence');
    console.log(`  words-only ending sent back: ${String(count(sentBack, 'refused'))} time(s); shown on screen: ${view.container.textContent.includes(first) ? 'YES' : 'no'}; page carries the answer: ${gardenCarried ? 'yes' : 'NO'}`);
    ok &&= count(sentBack, 'refused') === 1 && count(sentBack, 'miss') === 0 && endings(sentBack).at(0) === first && endings(sentBack).at(-1) === ''
      && reply() === '' && !view.container.textContent.includes(first) && gardenCarried;
    await send(saturday, 'Garden beds');
    const miss = turnLog(saturday);
    console.log(`  last resort: sent back ${String(count(miss, 'refused'))} time(s), miss recorded: ${miss.at(-1)?.kind === 'miss' ? 'yes' : 'NO'}`);
    ok &&= count(miss, 'refused') === 2 && count(miss, 'miss') === 1 && miss.at(-1)?.kind === 'miss' && endings(miss).length === 3 && endings(miss).every(w => w === words) && reply().trim() === words;
    // No send-back for the silent page changes above (E11's second look needs words).
    ok &&= count(weekLog, 'returned') === 0 && count(sentBack, 'returned') === 0 && count(miss, 'returned') === 0;
    // A page change that repeats itself in words: sent back once, Exo ends with no words; none of them show.
    const occurrences = (text: string) => (main()?.textContent ?? '').split(text).length - 1;
    const remark = () => main()?.querySelector('[data-exo-remark]') ?? null;
    await send(sunday, 'Sunday');
    const corrected = turnLog(sunday), sundayCarried = await carries(repeated);
    console.log(`  changed page with words: sent back ${String(count(corrected, 'returned'))} time(s); endings ${JSON.stringify(endings(corrected))}; shown ${String(occurrences(repeated))} time(s); remark under the title: ${remark() ? 'YES' : 'none'}`);
    ok &&= count(corrected, 'returned') === 1 && JSON.stringify(endings(corrected)) === JSON.stringify([repeated, '']) && sundayCarried && occurrences(repeated) === 1 && !remark() && reply() === '';
    // Words Exo keeps after its one send-back: no second send-back, shown once as its remark under the page title.
    await send(rain, 'Rainy Sunday');
    const retained = turnLog(rain), title = main()?.querySelector('.exo-stage [data-surface] h1') ?? null, under = !!title && !!remark() && !!(title.compareDocumentPosition(required(remark(), 'the remark')) & 4 /* following */);
    console.log(`  changed page, words kept: sent back ${String(count(retained, 'returned'))} time(s); endings ${JSON.stringify(endings(retained))}; remark ${JSON.stringify(remark()?.textContent.trim() ?? null)} under the title: ${under ? 'yes' : 'NO'}; shown ${String(occurrences(kept))} time(s)`);
    ok &&= count(retained, 'returned') === 1 && JSON.stringify(endings(retained)) === JSON.stringify([kept, kept]) && remark()?.textContent.trim() === kept && under && occurrences(kept) === 1;
    if (!ok) throw new Error('reply-through-page failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #80: the rendered surface view with a drawn page: where the input sits, what its width follows, and where the fade over the
// content beneath it starts. Read from computed styles (test/app-render.ts); jsdom does no layout, so true layout and paint
// are the owner's RDP walkthrough.
async function inputFloats() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), form = () => view.container.querySelector('form[aria-label="Message Exo"]');
  const input = () => form()?.querySelector('textarea'), reply = () => exoReply(view.container);
  const until = waiter();
  const name = (el: Element | null) => el === main() ? 'the scrolling surface (main "Exo")' : el?.matches('form') ? 'the input itself' : el ? `the page's column (max-width ${getComputedStyle(el).maxWidth})` : 'the window';
  try {
    await until('the input', () => !!input() && !required(input(), "Expected demo element or value").disabled);
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: 'draw: Week plan' } });
    fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log('sent: "draw: Week plan"');
    await until('the drawn page', () => !!(!!required(main(), "Expected demo element or value").querySelector('[data-surface]') && reply()?.textContent.startsWith('Exo (')));
    const page = required(main(), "Expected demo element or value").querySelector('[data-surface]'), held = pinnedToBottom(required(form(), "Expected demo element or value")), col = column(required(page, "Expected demo element or value")), own = column(required(form(), "Expected demo element or value"));
    const after = held && !!(required(page, "Expected demo element or value").compareDocumentPosition(held.pinned) & Node.DOCUMENT_POSITION_FOLLOWING);
    const start = held ? fadeStart(held.pinned) : null, middle = held ? centeredIn(required(form(), "Expected demo element or value"), held.pinned) : false;
    console.log('--- the input on the surface view ---');
    console.log(`pinned:  ${held ? `sticky at bottom ${getComputedStyle(held.pinned).bottom} of ${name(held.scroller)}, stays in view while the page scrolls` : 'NOT pinned'}`);
    console.log(`flow:    ${after ? 'after the page, in the same column: the page\'s last lines scroll clear above it' : 'NOT after the page'}`);
    console.log(`column:  the page sits in ${name(col)}; the input's width follows ${name(own)} (${own === col ? 'the same column, not the window' : 'NOT the page\'s column'})`);
    console.log(`fade:    ${start === null ? 'NONE' : `starts ${String(start * 100)}% down the floating box, clear to opaque at its bottom edge`}; the input ${middle ? 'is centred in that box, so the fade starts at the input\'s middle' : 'is NOT centred in it'}`);
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: 'plan the week, with Friday off' } });
    fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until('the second reply', () => !!(reply()?.textContent.endsWith(': plan the week, with Friday off')));
    console.log(`send:    still works; reply ${JSON.stringify(required(reply(), "Expected demo element or value").textContent)}, input value ${JSON.stringify(required(input(), "Expected demo element or value").value)}`);
    const ok = held?.scroller === main() && held.scroller.contains(page) && after && col && own === col && start === 0.5 && middle && required(input(), "Expected demo element or value").value === '';
    if (!ok) throw new Error('input-floats failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// PR #89 blocker: BB loads a reinstalled plugin's new app bundle into its long-lived window, whose custom element registry
// still holds the first bundle's A2UI elements. Two distinct builds of app.tsx in one jsdom window render the same page.
async function secondBundle() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  host.send('primary', 'draw week: Week plan'); await host.settled(['primary']);
  const first = await renderedApp(), second = await renderedApp({ window: first.window });
  const errors: string[] = [], consoleError = console.error;
  console.error = (...args) => { errors.push(args.map(a => a instanceof Error ? a.message : String(a)).join(' ')); };
  const render = async (bundle: Awaited<ReturnType<typeof renderedApp>>, name: string) => {
    let view;
    try { view = bundle.kit.renderSlot(required(bundle.app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc }); } catch (e) { errors.push(String(e)); return false; }
    const page = () => view.container.querySelector('section[data-surface]');
    for (let waited = 0; !page()?.textContent.includes('Week plan') && waited < 20000; waited += 50) await new Promise(r => setTimeout(r, 50));
    const root = page()?.firstElementChild, tag = root?.tagName.toLowerCase() ?? '', upgraded = !!root && !!customElements.get(tag) && root instanceof required(customElements.get(tag), 'Expected a registered custom element');
    const ok = page()?.getAttribute('aria-label') === 'Week plan' && required(page(), "Expected demo element or value").textContent.includes('Week plan') && upgraded;
    console.log(`${name} rendered page ${JSON.stringify(page()?.getAttribute('aria-label') ?? null)}: root <${tag || 'none'}> ${upgraded ? 'upgraded' : 'NOT upgraded'}, text ${JSON.stringify(page()?.textContent.trim() ?? '')}`);
    view.unmount(); return ok;
  };
  try {
    const one = await render(first, 'bundle 1'), two = await render(second, 'bundle 2');
    const collisions = errors.filter(e => e.includes('collision'));
    console.log(collisions.length ? `COLLISION: ${collisions[0]}` : 'no collision');
    if (!one || !two || collisions.length) throw new Error('second bundle failed');
  } finally {
    console.error = consoleError; first.close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #82: a new surface is "New surface" until the person's first message is sent; then, beside Exo's turn, the namer names it
// once. Rendered surface view (app.tsx: sidebar and the title at the top) on the real server RPCs; the namer is "namer" in the
// Exosurface local config (EXO_CONFIG); its model is the fixture's fake over HTTP (models.json in its agent folder). Exo's first
// turn is held (the fake Exo model answers a "hold:" message only on release), so the name is seen while Exo still works.
// An agent's and a system message come first and name nothing: only the person's first message does.
async function autoName() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const emit = inOrder(view); f.realtime.deliver = (channel, payload) => { void emit(channel, payload); };
  const sidebar = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const entries = () => [...(sidebar()?.querySelectorAll('li') ?? [])].map(li => li.textContent);
  const title = () => view.container.querySelector('main h1')?.textContent ?? null;
  const input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const boundaries = (id: string) => host.deltas(id).filter(d => d.kind === 'turn.boundary').length;
  const until = waiter(() => `sidebar ${entries().join(', ')}; title ${JSON.stringify(title())}`);
  const type = (text: string) => { fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); console.log(`sent: ${JSON.stringify(text)}`); };
  try {
    f.model.state.reply = 'Spring vegetable garden';
    await until('Home listed', () => entries().join('|') === 'Home');
    fireEvent.click(required([...required(sidebar(), "Expected demo element or value").querySelectorAll('button')].find(b => b.textContent === 'New surface' && !b.closest('li')), "Expected demo element or value"));
    await until('the new surface', () => entries().length === 2);
    const made = required((await f.rpc.thread_list(null)).threads[1], "Expected demo element or value").threadId;
    const started = await host.start(made, [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }]); if (started.error) throw new Error(started.error.message);
    const profile = required(f.piRuns().at(-1), 'a Pi run').profile;
    await until('the new surface ready', () => !!input() && !control(input()).disabled && boundaries(made) > 0 && title() === 'New surface');
    const config = z.object({ namer: z.unknown().optional() }).parse(JSON.parse(readFileSync(f.config, 'utf8')));
    console.log(`namer from the Exosurface local config ${f.config}: ${config.namer ? JSON.stringify(config.namer) : `"namer" absent (shipped ${SHIPPED.namer.model}, thinking ${SHIPPED.namer.thinking})`}`);
    const before = entries()[1], titleBefore = title();
    console.log(`before its first message: sidebar ${entries().join(', ')}; title at the top ${JSON.stringify(titleBefore)}`);
    // Only the person's messages name a surface: another thread's message (agent) and a system notice come first.
    const notices: [string, 'system' | { senderThreadId: string }, string][] = [['quiet: agent note about the cabin trip', { senderThreadId: 'thread-other' }, 'agent (another thread)'], ['quiet: system notice: a child thread finished', 'system', 'system']];
    for (const [text, from, who] of notices) {
      const at = boundaries(made); await f.tell(made, required(text, "Expected demo element or value"), from);
      await until(`Exo's turn on the ${who} message`, () => boundaries(made) > at, 30000);
      await settled(() => f.model.requests.length > 0 || title() !== 'New surface', 1500);
      console.log(`after a message from the ${who} and Exo's turn on it: sidebar ${entries().join(', ')}; title at the top ${JSON.stringify(title())}; namer asked ${String(f.model.requests.length)} times`);
    }
    const untouched = title() === 'New surface' && entries()[1] === 'New surface' && f.model.requests.length === 0;
    const turns = boundaries(made);
    type('hold: Help me plan a vegetable garden for spring');
    await until('the name in the sidebar and the title', () => entries()[1] !== 'New surface' && title() !== 'New surface', 30000);
    const running = boundaries(made) === turns, request = f.model.requests[0];
    console.log(`while Exo's turn is still running (${running ? 'its turn has not ended' : 'TURN ALREADY ENDED'}): sidebar ${entries().join(', ')}; title at the top ${JSON.stringify(title())}`);
    console.log(`  the model received: ${request?.path} model ${request?.body.model}, reasoning ${JSON.stringify(request?.body.reasoning ?? null)}; from the first message alone: ${String(!JSON.stringify(request?.body ?? '').includes('The reply:'))}`);
    for (const line of f.logs) console.log(`  log ${line}`);
    const named = entries()[1], titled = title();
    f.model.state.reply = 'Something else entirely';
    f.release(profile);
    await until('Exo\'s first turn to end', () => boundaries(made) > turns, 30000);
    // Exo would act within moments of the turn's end: a wall-clock bounded wait for a change that must not come.
    const changedAtEnd = await settled(() => f.model.requests.length > 1 || entries()[1] !== named || title() !== titled, 2000);
    console.log(`after Exo's first turn: sidebar ${entries().join(', ')}; title at the top ${JSON.stringify(title())} (${!changedAtEnd ? 'unchanged' : 'CHANGED or asked again'})`);
    const later = boundaries(made);
    type('Add tomatoes to the plan');
    await until('the later turn to end', () => boundaries(made) > later, 30000);
    const changed = await settled(() => f.model.requests.length > 1 || entries()[1] !== named || title() !== titled, 2000);
    const after = entries()[1], asked = f.model.requests.length;
    console.log(`after a later send:     sidebar ${entries().join(', ')}; title at the top ${JSON.stringify(title())} (${!changed ? 'unchanged' : 'CHANGED'}; namer asked ${String(asked)} time${asked === 1 ? '' : 's'} in all)`);
    const ok = before === 'New surface' && titleBefore === 'New surface' && untouched && running && named === 'Spring vegetable garden' && titled === named && !changedAtEnd && !changed && after === named && asked === 1 && entries()[0] === 'Home'
      && !config.namer && request?.path === '/v1/responses' && request.body.model === SHIPPED.namer.id && request.body.reasoning?.effort === 'none'; // the shipped namer (config/defaults.toml), thinking off
    if (!ok) throw new Error('auto-name failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    await f.model.close();
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #83: the person renames a surface from the rendered sidebar (its Rename action, type, Enter); Exo never names it again,
// and the title at the top follows. One surface Exo named, then renamed to Backyard, then a further turn; one renamed before
// its first turn, then once more from the title at the top (double-click, type, Enter). Home's title has no pencil.
async function rename() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const emit = inOrder(view); f.realtime.deliver = (channel, payload) => { void emit(channel, payload); };
  const sidebar = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const entries = () => [...(sidebar()?.querySelectorAll('li') ?? [])].map(li => li.textContent);
  const title = () => view.container.querySelector('main h1')?.textContent ?? null;
  const boundaries = (id: string) => host.deltas(id).filter(d => d.kind === 'turn.boundary').length;
  const until = waiter(() => `sidebar ${entries().join(', ')}; title ${JSON.stringify(title())}`);
  const name = async (id: string) => (await f.rpc.thread_list(null)).threads.find(t => t.threadId === id)?.title;
  // A turn, then a wall-clock bounded wait for Exo to touch the name or ask the namer, which must not come.
  const turn = async (id: string, text: string) => {
    const before = boundaries(id), asked = f.model.requests.length, listed = entries().join('|');
    await f.rpc.exo_send({ threadId: id, text }); console.log(`  sent: ${JSON.stringify(text)}`);
    await until('the turn to end', () => boundaries(id) > before, 30000);
    await settled(() => f.model.requests.length > asked || entries().join('|') !== listed, 1500);
  };
  const newOne = async () => {
    const count = entries().length;
    fireEvent.click(required([...required(sidebar(), "Expected demo element or value").querySelectorAll('button')].find(b => b.textContent === 'New surface' && !b.closest('li')), "Expected demo element or value"));
    await until('the new surface', () => entries().length === count + 1);
    const made = required((await f.rpc.thread_list(null)).threads[1], "Expected demo element or value").threadId;
    const started = await host.start(made, [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }]); if (started.error) throw new Error(started.error.message);
    await until('the new surface ready', () => boundaries(made) > 0);
    return made;
  };
  const renameTo = async (from: string, to: string) => {
    fireEvent.click(required(required(sidebar(), "Expected demo element or value").querySelector(`button[aria-label="Rename ${from}"]`), "Expected demo element or value")); // the most recently active such row (N9)
    const field = required(sidebar(), "Expected demo element or value").querySelector('input[aria-label="Surface name"]');
    fireEvent.change(required(field, "Expected demo element or value"), { target: { value: to } }); fireEvent.keyDown(required(field, "Expected demo element or value"), { key: 'Enter' });
    console.log(`  renamed in the sidebar: ${JSON.stringify(from)} -> ${JSON.stringify(to)}`);
    await until(`the sidebar and the title to show ${to}`, () => entries()[1] === to && title() === to);
  };
  const top = () => view.container.querySelector('main .exo-topline');
  const show = async (when: string, id: string) => { const n = await name(id); console.log(`  ${when.padEnd(30)} name ${JSON.stringify(n)}  title at the top ${JSON.stringify(title())}  sidebar: ${entries().join(', ')}  namer calls: ${String(f.model.requests.length)}`); return n === title() ? n : `${n} (title ${title()})`; };
  try {
    await until('Home listed', () => entries().join('|') === 'Home');
    const homeRpc = await f.rpc.thread_rename({ threadId: f.setup.threadId, name: 'My home' }).then(() => 'ACCEPTED', e => `refused (${e.message})`);
    console.log(`Home: rename action ${required(sidebar(), "Expected demo element or value").querySelector('button[aria-label^="Rename"]') ? 'SHOWN' : 'none'}; RPC: ${homeRpc}; title at the top ${JSON.stringify(title())}, its pencil ${top()?.querySelector('button[aria-label^="Rename"]') ? 'SHOWN' : 'none'}`);
    const homeTitle = title(), homePencil = !!top()?.querySelector('button[aria-label^="Rename"]');
    console.log('--- a surface Exo named, renamed to Backyard ---');
    f.model.state.reply = 'Spring vegetable garden';
    const one = await newOne();
    await turn(one, 'Help me plan a vegetable garden for spring');
    await settled(() => entries()[1] !== 'New surface' && title() !== 'New surface', 15000);
    const auto = await show('after auto-naming:', one), asked = f.model.requests.length;
    await renameTo(auto, 'Backyard');
    const renamed = await show('after the rename:', one);
    const emptyRpc = await f.rpc.thread_rename({ threadId: one, name: '  ' }).then(() => 'ACCEPTED', e => `refused (${e.message})`);
    console.log(`  empty name: ${emptyRpc}`);
    f.model.state.reply = 'Something else entirely';
    await turn(one, 'Add tomatoes along the fence');
    const further = await show('after a further turn:', one), againOne = f.model.requests.length - asked;
    console.log('--- a surface renamed before its first turn ---');
    f.model.state.reply = 'Exo would call it this';
    const two = await newOne(), before = f.model.requests.length;
    await until('the new surface\'s title', () => title() === 'New surface');
    await show('new:', two);
    await renameTo('New surface', 'Cabin trip');
    const early = await show('after the rename:', two);
    await turn(two, 'Book the cabin for June');
    const kept = await show('after its first turn:', two), againTwo = f.model.requests.length - before;
    console.log(`namer asked again: ${String(againOne)} (Backyard), ${String(againTwo)} (Cabin trip)`);
    console.log('--- renamed from the title at the top ---');
    const pencil = !!required(top(), "Expected demo element or value").querySelector('button[aria-label="Rename Cabin trip"]');
    fireEvent.doubleClick(required(required(top(), "Expected demo element or value").querySelector('h1'), "Expected demo element or value"));
    const field = required(top(), "Expected demo element or value").querySelector('input[aria-label="Surface name"]'), held = field instanceof HTMLInputElement ? field.value : null;
    console.log(`  double-click on the title "Cabin trip": a field holding ${JSON.stringify(held)}; pencil beside the title: ${pencil ? 'shown' : 'NONE'}`);
    fireEvent.change(required(field, "Expected demo element or value"), { target: { value: 'Lake cabin' } }); fireEvent.keyDown(required(field, "Expected demo element or value"), { key: 'Enter' });
    console.log('  typed "Lake cabin", Enter');
    await until('the title and the sidebar to show Lake cabin', () => title() === 'Lake cabin' && entries()[1] === 'Lake cabin');
    const header = await show('after the title rename:', two);
    const ok = auto === 'Spring vegetable garden' && renamed === 'Backyard' && further === 'Backyard' && !againOne && early === 'Cabin trip' && kept === 'Cabin trip' && !againTwo
      && pencil && held === 'Cabin trip' && header === 'Lake cabin' && homeTitle === 'Home' && !homePencil
      && entries().join('|') === 'Home|Lake cabin|Backyard' && homeRpc.startsWith('refused') && emptyRpc.startsWith('refused');
    if (!ok) throw new Error('rename failed');
  } finally {
    view.unmount(); close();
    for (const child of [host.child, ownerProcess]) { child.kill('SIGTERM'); if (child.exitCode === null) await new Promise(r => child.once('close', r)); }
    await new Promise(r => setTimeout(r, 1000));
    await f.model.close();
    rmSync(f.root, { recursive: true, force: true });
  }
}

// #108: update_exosurface calls carrying each argument-format error, then a well-formed one, from the (fake) model through
// the release owner's Pi; each tool result as Exo receives it, read from the Pi session. Plain words, never raw schema text.
async function badArguments() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const until = waiter(() => host.errors());
  const snapshot = '- region "Week plan" [ref=week]:\n  - heading "Week plan" [ref=title]';
  const calls: [string, unknown][] = [
    ['baseRevision missing', { snapshot }], ['baseRevision -1', { baseRevision: -1, snapshot }], ['baseRevision 1.5', { baseRevision: 1.5, snapshot }],
    ['edit op "bogus"', { baseRevision: 0, edits: [{ page: 'week', ref: 'title', op: 'bogus', lines: '- heading "Plan" [ref=title]' }] }],
    ['edit ref missing', { baseRevision: 0, edits: [{ page: 'week', op: 'remove' }] }], ['edit page missing', { baseRevision: 0, edits: [{ ref: 'title', op: 'remove' }] }],
    ['well-formed draw', { baseRevision: 0, snapshot }],
  ];
  const results = () => { const file = f.piRuns()[0]?.sessionFile; return file ? messages(file).filter(e => e.role === 'toolResult').filter(e => e.toolName === 'update_exosurface') : []; };
  try {
    let raw = 0;
    for (const [i, [name, args]] of calls.entries()) {
      const asked = host.send('primary', `call: ${JSON.stringify(args)}`);
      await until(`the result of ${name}`, () => results().length === i + 1 && host.ended(asked));
      const r = results()[i], text = required(r, "Expected demo element or value").content.map(c => c.text).join('');
      const isRaw = /Validation failed|Received arguments/.test(text); raw += isRaw ? 1 : 0;
      console.log(`${required(name, "Expected demo element or value").padEnd(20)} ${required(r, "Expected demo element or value").isError ? 'error ' : 'saved '} ${isRaw ? 'RAW SCHEMA TEXT ' : ''}${JSON.stringify(text)}`);
    }
    const page = await f.rpc.workspace({ deployment: 'main', cursor: null });
    console.log(`surface after the calls: revision ${String(page.revision)}`);
    if (raw || page.revision !== 1 || results().slice(0, -1).some(r => !r.isError) || required(results().at(-1), "Expected demo element or value").isError) throw new Error('bad-arguments failed');
  } finally {
    // The fixture's processes: the bridge, the owner and the Pi the owner started (its pid from the fake OptChat's record).
    // Each must be seen gone by a wall-clock deadline before the fixture is removed; else its state stays for diagnosis.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #84 (spec E9): a send Exo answers in several steps (fake model: reasoning headed "**Planning the garden**", a read of
// garden.md, reasoning with no bold headline, the reply; each step held until its line is seen). Prints each line the exo_block RPC reports while Exo works, then
// what it reports once the turn ends.
async function activityLine() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const t0 = Date.now(), at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  try {
    writeFileSync(join(f.vault, 'garden.md'), '# The garden\n');
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    const text = 'steps: garden', lines: string[] = [];
    console.log(`${at()}  sending: ${JSON.stringify(text)}`);
    const blocks = await stepsTurn(f, 'primary', 'garden', b => { if (b.working && b.activity && b.activity !== lines.at(-1)) { lines.push(b.activity); console.log(`${at()}  working, activity: ${JSON.stringify(b.activity)}`); } });
    const block = required(blocks.at(-1), 'Expected the completed steps turn block');
    console.log(`${at()}  turn ended: words ${JSON.stringify(block.words)}, activity: ${'activity' in block ? JSON.stringify(block.activity) : 'none'}`);
    if (lines.length < 2) throw new Error(`activity-line failed: the line never changed (${String(lines.length)} line(s))`);
    if ('activity' in block || block.words !== `Exo (${f.setup.profile}): ${text}`) throw new Error('activity-line failed: the line survived the reply, or no reply');
  } finally {
    // As bad-arguments: the bridge, the owner and its Pis seen gone by a wall-clock deadline, else the fixture is kept.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #85 (spec E9, amends E4): the same multi-step send from the rendered surface view. Prints the Exo block's text each time it
// changes while Exo works, then once the turn ends: no activity line, and the page in view carrying Exo's answer (#297).
async function activityBlock() {
  const f = await liveFixture();
  // #297: after its steps Exo answers on a page (the scripted model, test/mock-bb.ts) and ends with no words.
  const answer = 'Beds along the south fence', asked = 'when do I water them?', dusk = 'Water at dusk';
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ 'steps: garden': `page: Garden note |  | ${answer}`, [asked]: `note garden_note: ${dusk} | ` }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const t0 = Date.now(), at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const reply = () => exoReply(view.container), status = () => reply()?.querySelector('[role="status"]');
  const input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea'), until = waiter();
  const page = () => view.container.querySelector('.exo-stage [data-surface]')?.textContent ?? '';
  try {
    writeFileSync(join(f.vault, 'garden.md'), '# The garden\n');
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    const text = 'steps: garden';
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`${at()}  sent: ${JSON.stringify(text)}`);
    let last: string | undefined;
    const line = () => {
      const shown = reply()?.textContent ?? '';
      if (shown !== last) { last = shown; console.log(`${at()}  Exo block: ${JSON.stringify(shown)}${!status() ? '' : shown === 'Reading your message' ? ' (activity line: the first step, before any model event)' : ' (activity line)'}${status() ? `, shimmer: ${getComputedStyle(required(required(status(), "Expected demo element or value").firstElementChild ?? status(), "Expected demo element or value")).animation}` : ''}`); }
      return status() ? shown : undefined;
    };
    const lines = await stepsShown(f, 'garden', line, () => !status() && page().includes(answer));
    line();
    const after = reply()?.textContent ?? '', survived = !!status(), carried = page().includes(answer);
    console.log(`${at()}  turn ended: activity line: ${survived ? 'STILL SHOWN' : 'none'}; page in view carries the answer (${JSON.stringify(answer)}): ${carried ? 'yes' : 'NO'}; closing words: ${after ? JSON.stringify(after) : 'none'}`);
    if (new Set(lines).size < 2) throw new Error(`activity-block failed: the line never changed (${String(lines.length)} line(s))`);
    if (survived || !carried || after !== '') throw new Error('activity-block failed: the line survived the turn, or the page does not carry the answer');
    // #418: a message whose turn cannot start. BB hands it over while another turn runs, and Exo refuses it.
    const say = async (message: string) => {
      await until('the input', () => !!input() && !control(input()).disabled);
      fireEvent.change(required(input(), 'the input'), { target: { value: message } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
      await until(`${message} taken`, () => f.sends.at(-1)?.input[0]?.text === message);
      console.log(`${at()}  sent: ${JSON.stringify(message)}`);
    };
    await say('hold: quiet: count the beds'); await until('Exo at work', async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).streaming);
    await say('quiet: and the hedge?');
    await until('the refusal', () => host.deltas('primary').some(d => d.kind === 'item.textClose' && d.text?.startsWith('[Rejected]') === true));
    line(); f.release(f.setup.profile);
    await until('the block to stop saying Exo works', () => !status()); line();
    console.log(`${at()}  the second message's turn could not start; the Exo block says Exo works: no`);
    await say(asked); await until('the answer to the next message', () => !status() && page().includes(dusk));
    console.log(`${at()}  next message answered on the page: ${JSON.stringify(dusk)}`);
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #128: Exo is one BB tab named "Exo" and BB lists the plugin as "Exo" (package.json bb.name); the tab opens on the sidebar
// and Home with the input shown. Rendered app (package.json bb.app) on the real server RPCs; Home has a page Exo drew.
async function oneTab() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  host.send('primary', 'draw week: Week plan'); await host.settled(['primary']);
  const { kit, app, close } = await renderedApp();
  const titles = app.navPanels.map(p => p.title), name = z.object({ bb: z.object({ name: z.string() }) }).parse(JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))).bb.name;
  console.log(`nav panels: ${titles.map(t => JSON.stringify(t)).join(', ')} (${String(titles.length)})`);
  console.log(`plugin display name (package.json bb.name): ${JSON.stringify(name)}`);
  const panel = app.navPanels.find(p => p.title === 'Exo');
  if (!panel) { close(); throw new Error('no panel titled "Exo"'); }
  const view = kit.renderSlot(panel, { subPath: '' }, { rpc: f.rpc });
  const sidebar = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const entries = () => [...(sidebar()?.querySelectorAll('li') ?? [])].map(li => li.textContent);
  const inView = () => [...(sidebar()?.querySelectorAll('button[aria-current="page"]') ?? [])].map(b => b.textContent);
  const page = () => view.container.querySelector('section[data-surface]')?.getAttribute('aria-label') ?? null;
  const input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `sidebar ${entries().join(', ')}; in view ${inView().join(', ')}; page ${JSON.stringify(page())}; input ${input() ? 'shown' : 'none'}`);
  try {
    await until('the sidebar, Home and its input', () => !!(entries().join('|') === 'Home' && page() === 'Week plan' && input() && !control(input()).disabled), 20000);
    console.log(`Exo tab opened: sidebar ${entries().join(', ')}; in view ${inView().join(', ')}`);
    console.log(`  Home page: ${JSON.stringify(page())}`);
    console.log(`  input: ${input() && !control(input()).disabled ? 'shown' : 'NOT shown'}`);
    const ok = titles.join('|') === 'Exo' && name === 'Exo' && inView().join('|') === 'Home';
    if (!ok) throw new Error('one-tab failed');
  } finally {
    view.unmount(); close();
    // The fixture's processes, observed gone before its removal as in badArguments' teardown.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #129: the Exo tab on a set-up fixture; the person presses Settings (below the tree), reads what settings show, then closes
// them and the surface in view is back with its page. Rendered app (package.json bb.app) on the real server RPCs.
async function settings() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  host.send('primary', 'draw week: Week plan'); await host.settled(['primary']);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.title === 'Exo'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const shown = (el: Element) => { for (let at: Element | null = el; at; at = at.parentElement) if (at.getAttribute('aria-hidden') === 'true' || at.hasAttribute('hidden') || getComputedStyle(at).display === 'none') return false; return true; };
  const all = (selector: string) => [...view.container.querySelectorAll(selector)].filter(shown);
  const sidebar = () => all('nav[aria-label="Surfaces"]')[0];
  const panel = () => all('main[aria-label="Settings"]')[0];
  const inView = () => [...(sidebar()?.querySelectorAll('button[aria-current="page"]') ?? [])].map(b => b.textContent);
  const surface = () => all('main[aria-label="Exo"]').length;
  const page = () => all('main[aria-label="Exo"] section[data-surface]').map(s => s.getAttribute('aria-label'));
  const facts = () => [...(panel()?.querySelectorAll('dt') ?? [])].map(dt => [dt.textContent, dt.nextElementSibling?.textContent]);
  const press = (name: string, within: () => Element | null | undefined) => fireEvent.click(required([...required(within(), "Expected demo element or value").querySelectorAll('button')].find(b => (b.getAttribute('aria-label') ?? b.textContent) === name), "Expected demo element or value"));
  const until = waiter(() => `in view ${JSON.stringify(inView())}; surface shown ${String(surface())}; page ${JSON.stringify(page())}; settings ${JSON.stringify(facts())}`);
  try {
    await until('Home with its page', () => inView().join() === 'Home' && page().join() === 'Week plan');
    console.log(`Exo tab: in view ${inView().join(', ')}; page ${page().join(', ')}; sidebar buttons ${[...required(sidebar(), "Expected demo element or value").querySelectorAll('button')].map(b => JSON.stringify(b.textContent)).join(', ')}`);
    press('Settings', sidebar);
    await until('settings with the owner\'s status', () => facts().length === 4 && facts().every(([, v]) => v !== 'Loading…'));
    console.log(`pressed Settings: surface shown ${surface() ? 'yes' : 'no'}; settings show:`);
    for (const [term, value] of facts()) console.log(`  ${term}: ${value}`);
    const controls = [...required(panel(), "Expected demo element or value").querySelectorAll('button, a, [role="button"]')].map(b => b.textContent), inputs = all('input, textarea, select, [contenteditable="true"], [role="textbox"]').length;
    console.log(`  controls: ${controls.map(c => JSON.stringify(c)).join(', ')}; inputs in view: ${String(inputs)}`);
    const shownFacts = facts().map(([, v]) => v);
    if (shownFacts[0] !== 'Exo is set up' || shownFacts[2] !== 'Exo is running' || shownFacts[1] === 'Not reported yet' || surface()) throw new Error('settings do not show a set-up, running Exo in place of the surface');
    press('Close', panel);
    await until('the surface back', () => !panel() && surface() === 1);
    console.log(`closed settings: in view ${inView().join(', ')}; page ${page().join(', ')}`);
    if (inView().join() !== 'Home' || page().join() !== 'Week plan' || controls.join() !== 'Close' || inputs !== 0) throw new Error('settings failed');
  } finally {
    view.unmount(); close();
    // The fixture's processes, observed gone before its removal as in oneTab's teardown.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #130: the Exo tab on a fresh fixture, Exo installed and not set up: settings offering set-up; the person presses Set up
// Exo and, once set-up finishes, the tab shows the sidebar and Home with the input. Rendered app on the real server RPCs.
async function firstRun() {
  const f = await installedFixture();
  const { kit, app, close } = await renderedApp();
  const view = kit.renderSlot(required(app.navPanels.find(p => p.title === 'Exo'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const s = exoTab(view, kit.testing.fireEvent), until = waiter(s.describe);
  try {
    await until('settings offering set-up', () => s.fields().length === 4 && s.setUpButton() !== null);
    console.log(`Exo tab opened (not set up): settings ${s.settingsShown() ? 'shown' : 'NOT shown'}; sidebar ${s.sidebarShown() ? 'SHOWN' : 'none'}; surface ${s.surfaceShown() ? 'SHOWN' : 'none'}; input ${s.inputs() ? 'SHOWN' : 'none'}`);
    for (const line of s.text()) console.log(`  ${line}`);
    for (const [label, value, editable] of s.fields()) console.log(`  ${label.padEnd(10)} ${value}${editable ? '' : ' (fixed)'}`);
    console.log(`  button: ${s.setUpButton()}`);
    const first = s.settingsShown() === 1 && !s.sidebarShown() && !s.surfaceShown() && !s.inputs() && s.setUpButton() === 'Set up Exo';
    const t0 = Date.now(); s.press('Set up Exo'); console.log('pressed Set up Exo');
    await until('the sidebar and Home with the input', () => s.listed().join('|') === 'Home' && s.inView().join('|') === 'Home' && s.input() !== null, 60000);
    const status = await f.rpc.canonical_setup_status(null);
    console.log(`set-up finished in ${String(Date.now() - t0)} ms: stage ${status.stage}; BB conversations created ${String(f.spawns.length)}`);
    console.log(`Exo tab: sidebar ${s.listed().join(', ')}; in view ${s.inView().join(', ')}; settings ${s.settingsShown() ? 'SHOWN' : 'none'}; surface ${s.surfaceShown() ? 'shown' : 'NONE'}; input ${s.input() === '' ? 'shown, empty' : JSON.stringify(s.input())}`);
    if (!first || status.stage !== 'bound' || f.spawns.length !== 1 || s.input() !== '' || s.settingsShown() || s.surfaceShown() !== 1) throw new Error('first-run failed');
  } finally {
    view.unmount(); close();
    // Any Pi set-up started, observed gone before the fixture's removal.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    if (await settled(() => !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`Pi still running (${pis.filter(alive).join(', ')}); fixture kept at ${f.root}`); process.exitCode = 1; }
    await f.model.close();
  }
}

// #140 (acceptance-press-to-top, F6; owner ruling 2026-11-05 on #138: a press must not jump): on a drawn page, scrolled
// below the first screen, the person presses the page's Book button, then sends a message; each asks the surface's scroll
// container for the top through the one scroll a send uses, eased, then both again under reduced motion (instant).
// jsdom does no layout or animation: the scroll position and the requested scroll only; the visible easing is the owner's
// RDP re-check.
async function pressToTop() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close, browser } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const said = () => view.container.querySelector('section[aria-label="Exo"] [data-exo-said]'), reply = () => exoReply(view.container);
  const book = () => [...required(main(), "Expected demo element or value").querySelectorAll('[data-surface] button')].find(b => b.textContent.trim() === 'Book');
  const until = waiter(() => `page: ${main()?.textContent}`);
  const idle = () => !!(!!input() && !control(input()).disabled && reply()?.textContent !== 'Exo is working on this page…' && book() && !required(book(), "Expected demo element or value").closest('[inert]'));
  const sendText = async (text: string) => { fireEvent.change(required(input(), "Expected demo element or value"), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' })); await until(`the reply to ${JSON.stringify(text)}`, () => !!(said()?.textContent === text && reply()?.textContent.endsWith(`: ${text}`))); };
  // After a press and Exo's finished turn (#297, acceptance-press-to-top): the top of the page in view, the button's label as
  // the person's bubble, and Exo's answer to the press below it as part of the page (inside it, under its title).
  const answered: boolean[] = [];
  const press = async (who: string) => {
    fireEvent.input(required(required(main(), "Expected demo element or value").querySelector('[data-surface] input'), "Expected demo element or value"), { target: { value: who } }); fireEvent.click(required(book(), "Expected demo element or value"));
    await until(`the reply to the press (Who: ${who})`, () => !!reply()?.textContent.includes('▸') && required(reply(), "Expected demo element or value").textContent.includes(who));
    const page = required(main(), "Expected demo element or value").querySelector('.exo-stage [data-surface]'), heading = page?.querySelector('h1, h2, h3'), words = required(reply(), "Expected demo element or value");
    const right = said()?.textContent === 'Book' && required(main(), "Expected demo element or value").scrollTop === 0 && !!page?.contains(words) && !!heading && !!(heading.compareDocumentPosition(words) & Node.DOCUMENT_POSITION_FOLLOWING);
    console.log(`  after the press: bubble ${JSON.stringify(said()?.textContent)}, at the top: ${required(main(), "Expected demo element or value").scrollTop === 0 ? 'yes' : 'NO'}, Exo's answer drawn in the page under its title: ${page?.contains(words) ? 'yes' : 'NO'}`);
    answered.push(right);
  };
  // One step: scrolled below the first screen, act, then print what the surface asked its scroll container for.
  const results: string[] = [];
  const step = async (what: string, act: () => Promise<void>) => {
    await until('the page idle', idle);
    required(main(), "Expected demo element or value").scrollTop = 400; const was = required(main(), "Expected demo element or value").scrollTop, asked = browser.scrolls.length;
    await act();
    const requested = browser.scrolls.slice(asked), line = `${what.padEnd(28)} scrollTop ${String(was)} -> ${String(required(main(), "Expected demo element or value").scrollTop)}  requested ${requested.map(r => `top ${String(r.top)} behavior ${r.behavior}`).join('; ') || 'nothing'}`;
    console.log(line); results.push(JSON.stringify(requested));
  };
  try {
    await until('the input', () => !!input() && !control(input()).disabled);
    await sendText('draw: Week plan');
    await until('the drawn page with its Book button', () => !!book());
    console.log('--- on the drawn page "Week plan", scrolled down to its Book button ---');
    await step('press Book', () => press('Grace'));
    await step('send "and Saturday too"', () => sendText('and Saturday too'));
    browser.reducedMotion = true;
    console.log('--- the person asked their system for reduced motion ---');
    await step('press Book', () => press('Lin'));
    await step('send "and Sunday"', () => sendText('and Sunday'));
    const eased = '[{"top":0,"behavior":"smooth"}]', instant = '[{"top":0,"behavior":"auto"}]';
    const ok = results.join('|') === [eased, eased, instant, instant].join('|') && answered.length === 2 && answered.every(Boolean);
    console.log(`press and send through the one scroll to top: ${ok ? 'yes (smooth, then auto under reduced motion)' : 'NO'}`);
    if (!ok) throw new Error('press-to-top failed');
  } finally {
    view.unmount(); close();
    // As bad-arguments: the bridge, the owner and its Pi runs each seen gone by a wall-clock deadline, else the fixture stays.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #141 (acceptance-press-to-top, F6: a press shows as the person's bubble with the button's label): on a drawn page the
// person presses its button labelled "Keep — later · Book", a label holding the press line's own separators; after Exo's turn, the Exo block's bubble (its text, right-aligned as the person's) and Exo's
// reply to the press below it as plain text. Presentation from computed styles (test/app-render.ts); true layout: the
// owner's RDP walkthrough.
async function pressBubble() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const block = () => view.container.querySelector('section[aria-label="Exo"]'), said = () => block()?.querySelector('[data-exo-said]'), reply = () => exoReply(view.container);
  const label = 'Keep — later · Book', book = () => [...required(main(), "Expected demo element or value").querySelectorAll('[data-surface] button')].find(b => b.textContent.trim() === label);
  const until = waiter(() => `page: ${main()?.textContent}`);
  try {
    await until('the input', () => !!input() && !control(input()).disabled);
    const snapshot = `- region "Week plan" [ref=week]:\n  - textbox "Who" [ref=who]\n  - button ${JSON.stringify(label)} [ref=book] [action=book] [sends=who]`;
    host.send('primary', `call: ${JSON.stringify({ baseRevision: 0, snapshot })}`);
    await until('the drawn page with its button, idle', () => !!book() && !required(book(), "Expected demo element or value").closest('[inert]') && !!input() && !control(input()).disabled && !!reply()?.textContent.startsWith('Exo (exo-optchat): call: '));
    console.log(`--- on the drawn page "Week plan": Who "Ada", then press ${JSON.stringify(label)} ---`);
    fireEvent.input(required(required(main(), "Expected demo element or value").querySelector('[data-surface] input'), "Expected demo element or value"), { target: { value: 'Ada' } });
    fireEvent.click(required(book(), "Expected demo element or value"));
    await until('Exo\'s reply to the press', () => !!reply()?.textContent.includes('▸') && required(reply(), "Expected demo element or value").textContent.includes('Ada'));
    const bubble = required(said(), "Expected demo element or value").textContent, right = rightAligned(required(said(), "Expected demo element or value")), below = !!(required(said(), "Expected demo element or value").compareDocumentPosition(required(reply(), "Expected demo element or value")) & Node.DOCUMENT_POSITION_FOLLOWING), plain = !inBox(required(reply(), "Expected demo element or value"));
    console.log(`bubble ${JSON.stringify(bubble)}  (${right ? 'right-aligned as the person\'s' : 'NOT right-aligned'})`);
    console.log(`reply  ${JSON.stringify(required(reply(), "Expected demo element or value").textContent)}  (${below ? 'below the bubble' : 'NOT below the bubble'}, ${plain ? 'plain text, no box' : 'IN A BOX'})`);
    console.log(`bubble equals the button's label ${JSON.stringify(label)}: ${bubble === label ? 'yes' : 'NO'}`);
    if (!(bubble === label && right && below && plain)) throw new Error('press-bubble failed');
    // #414: Exo answered without changing the page; the same button, with the same value, goes in and is answered again.
    const drawn = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision, asked = modelRequests(f).length, sent = f.sends.length;
    await until('Exo idle', async () => !(await f.rpc.workspace({ deployment: 'main', cursor: null })).streaming && !required(book(), 'the button').closest('[inert]'));
    fireEvent.click(required(book(), 'the button'));
    await until('Exo\'s answer to the second press', async () => { const now = await f.rpc.exo_block({ threadId: 'primary' }); return f.sends.length === sent + 1 && modelRequests(f).length > asked && !now.working && now.said === label && now.words.includes('Ada') && !(await f.rpc.workspace({ deployment: 'main', cursor: null })).streaming; });
    const refusal = main()?.querySelector('[role="alert"]')?.textContent, kept = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
    console.log(`pressed again, the page unchanged since (revision ${String(drawn)}, then ${String(kept)}): ${refusal ? `REFUSED ${JSON.stringify(refusal)}` : 'answered again'}`);
    if (refusal || kept !== drawn) throw new Error('press-bubble failed: the second press');
  } finally {
    view.unmount(); close();
    // The bridge, the owner and the Pi the owner started, each seen gone by a wall-clock deadline before the fixture is
    // removed; else its state stays for diagnosis.
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #143 (#31; owner ruling 2026-11-06): the person types a long multiline note into a page's textbox and presses Apply;
// the note Exo received (the press message in its Pi session) against the note typed: lengths and the note's last words.
async function pressNotes() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const main = () => view.container.querySelector('main'), box = () => main()?.querySelector('[data-surface] textarea');
  const apply = () => [...(main()?.querySelectorAll('[data-surface] button') ?? [])].find(b => b.textContent.trim() === 'Apply');
  const until = waiter(() => `page: ${main()?.textContent.slice(0, 300)}`);
  const prompts = () => { const file = f.piRuns()[0]?.sessionFile; return file ? messages(file).filter(e => e.role === 'user').map(e => typeof e.content === 'string' ? e.content : e.content.filter(p => p.type === 'text').map(p => p.text).join('')) : []; };
  const note = [
    'Batch 2 review, carried tasks from C7. I went through each one with the calendar open and the inbox beside it.',
    'The dentist reschedule is done; I called on Tuesday and they moved it to the 14th at 9:30, so close that one and drop the reminder. The gutter quote from Hal is still waiting on him; he said end of the month, so leave it open but push the check-in to the 30th.',
    'Insurance renewal: the paperwork came in the mail and it is on the desk in the blue folder. I have not read it yet. Keep it active and put it at the top of next week, it needs an hour with no interruptions.',
    'The garden bed order can wait until spring. Archive it with a note that the cedar boards were the ones we liked, the 2x10 ones from the yard on Pine Street.',
    'Car registration was renewed online on the 3rd, receipt is in the email folder "car". Close it. The oil change is overdue by maybe 800 miles; make that a new task for this weekend.',
    'Mom\'s birthday: the gift is ordered and arrives Friday. Card still needs writing. Move "write card" to Thursday evening so it goes out with the Saturday mail.',
    'Library books are due on the 12th, two of them are not finished. Renew both online instead of returning them, and keep the task until the renewal shows on the account.',
    'Bank: the duplicate charge from the hotel was refunded, I saw it on the statement. Close it, but keep the hotel booking task open because the second night still shows as pending and I want that confirmed in writing.',
    'Taxes: the 1099 from the brokerage has not arrived. Leave it open with a check date of the 20th; if it is still missing then, write to them, and copy the accountant so she knows why the appointment may move.',
    'School forms for the field trip: signed and in the backpack. Close it. The permission slip for swimming is a separate form and has not come home yet; keep that one open until Wednesday and ask the teacher if it is still missing.',
    'Unticked items in this batch are not done just because I did not tick them. Keep active in C7 -- just because it isn\'t checked, doesn\'t mean you close it. Ask me about any you are unsure of before moving anything to the archive, once everything worked well.',
  ].join('\n\n'), last = 'once everything worked well.';
  try {
    const snapshot = '- region "Carried tasks" [ref=ct]:\n  - textbox "Batch 2 notes" [ref=note] [multiline]\n  - button "Apply" [ref=apply] [action=apply] [sends=note]';
    host.send('primary', `call: ${JSON.stringify({ baseRevision: 0, snapshot })}`);
    await until('the drawn page with its notes box and Apply', () => !!box() && !!apply() && !required(apply(), "Expected demo element or value").closest('[inert]') && !control(apply()).disabled);
    const asked = prompts().length;
    fireEvent.input(required(box(), "Expected demo element or value"), { target: { value: note } });
    console.log(`typed into "Batch 2 notes": ${String(note.length)} characters, ${String(note.split('\n').length)} lines, ending ${JSON.stringify(note.slice(-40))}`);
    fireEvent.click(required(apply(), "Expected demo element or value"));
    await until('the press to reach Exo', () => prompts().slice(asked).some(p => p.startsWith('▸')));
    const press = prompts().slice(asked).find(p => p.startsWith('▸')), open = required(press, "Expected demo element or value").indexOf('“'), received = required(press, "Expected demo element or value").slice(open + 1, required(press, "Expected demo element or value").lastIndexOf('”'));
    console.log(`Exo received: ${JSON.stringify(required(press, "Expected demo element or value").slice(0, open + 30))}… (${String(required(press, "Expected demo element or value").length)} characters in all)`);
    console.log(`typed ${String(note.length)}, received ${String(received.length)}: ${received.length === note.length ? 'equal' : 'NOT EQUAL'}`);
    console.log(`last words ${JSON.stringify(last)} in what Exo received: ${required(press, "Expected demo element or value").includes(last) ? 'found' : 'MISSING'}; cut mark "…" in the note: ${received.includes('…') ? 'YES' : 'none'}`);
    if (received !== note || !required(press, "Expected demo element or value").includes(last)) throw new Error('press-notes failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running (bridge ${ended(host.child) ? 'gone' : 'alive'}, owner ${ended(ownerProcess) ? 'gone' : 'alive'}, Pi ${pis.filter(alive).join(', ') || 'gone'}); fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #186 (spec N8, N9, T3): the Exo tab with several surfaces on the live entry points (their order from BB's createdAt and
// each surface's own Pi session journal); the sidebar's order before and after a send on the least recently active surface
// and after New surface; then, the list scrolled to its end, where New surface and the Settings gear sit, by computed style.
async function sidebarLayout() {
  const f = await liveFixture(), ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), "Expected demo element or value"), { subPath: '' }, { rpc: f.rpc });
  const emit = inOrder(view); f.realtime.deliver = (channel, payload) => { void emit(channel, payload); };
  const nav = () => view.container.querySelector('nav[aria-label="Surfaces"]');
  const entries = () => [...(nav()?.querySelectorAll('li') ?? [])].map(li => li.textContent);
  const until = waiter(() => `sidebar ${entries().join(', ')}`);
  const boundaries = (id: string) => host.deltas(id).filter(d => d.kind === 'turn.boundary').length;
  const ids = async () => (await f.rpc.thread_list(null)).threads.map(t => t.threadId);
  const newSurfaceButton = () => [...required(nav(), "Expected demo element or value").querySelectorAll('button')].find(b => b.textContent === 'New surface' && !b.closest('li'));
  const make = async (name: string) => {
    const before = await ids(), count = entries().length;
    fireEvent.click(required(newSurfaceButton(), "Expected demo element or value"));
    await until('the new surface listed', () => entries().length === count + 1);
    const made = (await ids()).find(id => !before.includes(id));
    const started = await host.start(required(made, "Expected demo element or value"), [{ type: 'text', text: required(f.spawns.at(-1), 'a spawned thread').prompt }]); if (started.error) throw new Error(started.error.message);
    await until('the new surface ready', () => boundaries(required(made, "Expected demo element or value")) > 0);
    await f.rpc.thread_rename({ threadId: made, name });
    return made;
  };
  const turn = async (id: string, text: string) => {
    const before = boundaries(id);
    await f.rpc.exo_send({ threadId: id, text });
    await until('the turn to end', () => boundaries(id) > before, 30000);
  };
  try {
    await until('Home listed', () => entries().join('|') === 'Home');
    const made: Record<string, string> = {};
    const surfaces: [string, string][] = [['Reading list', 'Books for the summer'], ['Kitchen remodel', 'Price new cabinets'], ['Weekend trip', 'Plan a weekend at the coast'], ['Garden plan', 'Lay out three raised beds']];
    for (const [name, text] of surfaces) {
      made[name] = required(await make(name), 'Expected a new surface id');
      await turn(required(made[name], "Expected demo element or value"), required(text, "Expected demo element or value"));
      console.log(`made ${JSON.stringify(name)}, sent ${JSON.stringify(text)}, Exo's turn finished`);
    }
    await until('four surfaces listed', () => entries().length === 5);
    const before = entries().join(' | ');
    console.log(`sidebar order before:            ${before}`);
    const least = required(entries().at(-1), 'Expected the least active surface');
    // Exo answers this send only once released: the order right after the send, while Exo's turn runs (N9: a send alone
    // is activity), then once the turn has ended.
    const held = boundaries(required(made[least], "Expected demo element or value"));
    await f.rpc.exo_send({ threadId: made[least], text: 'hold: Add two more novels' });
    await until(`${least} at the top while Exo works`, () => entries()[1] === least);
    const whileWorking = entries().join(' | '), working = boundaries(required(made[least], "Expected demo element or value")) === held;
    console.log(`right after a send on ${JSON.stringify(least)}, ${working ? 'before Exo\'s turn ended' : 'EXO\'S TURN ALREADY ENDED'}: ${whileWorking}`);
    for (const run of f.piRuns()) f.release(run.profile);
    await until('the turn to end', () => boundaries(required(made[least], "Expected demo element or value")) > held, 30000);
    const afterSend = entries().join(' | ');
    console.log(`after a send on ${JSON.stringify(least)}, Exo's turn finished: ${afterSend}`);
    await f.rpc.thread_rename({ threadId: made['Kitchen remodel'], name: 'Kitchen' });
    await until('the rename shown', () => entries().includes('Kitchen'));
    const afterRename = entries().join(' | ');
    console.log(`after renaming "Kitchen remodel" (not activity): ${afterRename}`);
    fireEvent.click(required(newSurfaceButton(), "Expected demo element or value"));
    await until('the new surface listed', () => entries().length === 6);
    const afterNew = entries().join(' | ');
    console.log(`after New surface:               ${afterNew}`);
    // Many more surfaces than fit; the person scrolls the list to its end.
    for (let i = 0; i < 30; i++) await f.rpc.thread_new(null);
    await view.emitRealtime('surface-activity', {});
    await until('35 surfaces listed', () => entries().length === 36);
    const style = (el: Element) => getComputedStyle(el), scrolls = (el: Element) => ['auto', 'scroll'].includes(style(el).overflowY) || ['auto', 'scroll'].includes(style(el).overflow);
    const regions = [required(nav(), "Expected sidebar"), ...required(nav(), "Expected demo element or value").querySelectorAll('*')].filter(scrolls), list = regions[0];
    required(list, "Expected demo element or value").scrollTop = required(list, "Expected demo element or value").scrollHeight;
    const settingsButton = required(nav(), "Expected demo element or value").querySelector('button[aria-label="Settings"]'), children = [...required(nav(), "Expected demo element or value").children];
    const where = (b: Element) => `child ${String(children.indexOf(b) + 1)} of ${String(children.length)} in the sidebar, ${required(list, "Expected demo element or value").contains(b) ? 'INSIDE' : 'outside'} the scrolling list, ${required(list, "Expected demo element or value").compareDocumentPosition(b) & Node.DOCUMENT_POSITION_PRECEDING ? 'above' : 'below'} it`;
    console.log(`scrolling regions in the sidebar: ${String(regions.length)} (${regions.map(r => `<${required(r, "Expected demo element or value").tagName.toLowerCase()}> overflow-y ${style(required(r, "Expected demo element or value")).overflowY}, flex-grow ${style(required(r, "Expected demo element or value")).flexGrow}, min-height ${style(required(r, "Expected demo element or value")).minHeight}`).join('; ')}); the sidebar itself: overflow-y ${style(required(nav(), "Expected demo element or value")).overflowY || 'visible'}, display ${style(required(nav(), "Expected demo element or value")).display} ${style(required(nav(), "Expected demo element or value")).flexDirection}`);
    console.log(`the list holds ${String([...required(list, "Expected demo element or value").querySelectorAll('li')].length)} of ${String(entries().length)} rows, first ${JSON.stringify(entries()[0])}, last ${JSON.stringify(entries().at(-1))}; scrolled to its end (scrollTop ${String(required(list, "Expected demo element or value").scrollTop)} of ${String(required(list, "Expected demo element or value").scrollHeight)}: jsdom does no layout)`);
    console.log(`New surface: ${where(required(newSurfaceButton(), "Expected demo element or value"))}`);
    console.log(`Settings (shown ${JSON.stringify(required(settingsButton, "Expected demo element or value").textContent)}, named ${JSON.stringify(required(settingsButton, "Expected demo element or value").getAttribute('aria-label'))}): ${where(required(settingsButton, "Expected demo element or value"))}`);
    const ok = before === 'Home | Garden plan | Weekend trip | Kitchen remodel | Reading list' && working && whileWorking === 'Home | Reading list | Garden plan | Weekend trip | Kitchen remodel' && afterSend === 'Home | Reading list | Garden plan | Weekend trip | Kitchen remodel'
      && afterRename === 'Home | Reading list | Garden plan | Weekend trip | Kitchen' && afterNew === 'Home | New surface | Reading list | Garden plan | Weekend trip | Kitchen'
      && regions.length === 1 && list !== nav() && children.indexOf(required(newSurfaceButton(), "Expected demo element or value")) === 0 && !required(list, "Expected demo element or value").contains(required(newSurfaceButton(), "Expected demo element or value")) && !required(list, "Expected demo element or value").contains(settingsButton)
      && !!(required(list, "Expected demo element or value").compareDocumentPosition(required(settingsButton, "Expected demo element or value")) & Node.DOCUMENT_POSITION_FOLLOWING) && [...required(list, "Expected demo element or value").querySelectorAll('li')].length === entries().length;
    console.log(ok ? 'sidebar-layout: ok' : 'sidebar-layout: FAILED');
    if (!ok) throw new Error('sidebar-layout failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    await f.model.close();
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #319 (spec pages-and-activity P9, acceptance-page-markdown): the person asks for a repair plan; the scripted model draws a
// page with **bold** and *em* in the text of every block (test/markdown-page.ts). Per block part of the rendered page: the
// formatted elements found (<strong>/<em>, with their words) against the page's literal expectations, and whether a literal
// * or _ marker remains; then the words of cells, bar values, the SVG drawing and the labels read aloud.
async function pageMarkdown() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${PAGE}"]`), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
  const marker = (text: string) => /\*|(^|\W)_|_(\W|$)/.test(text);
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const runs = (el: Element) => [...el.querySelectorAll('strong, em')].map(e => `<${e.tagName.toLowerCase()}>${e.textContent}</${e.tagName.toLowerCase()}>`);
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`sent ${JSON.stringify(ASK)}; the scripted model draws ${JSON.stringify(PAGE)} with **bold** and *em* in every block`);
    // The note's body formats asynchronously (the page renderer's promise): wait for every expected run (or the deadline).
    await until('the drawn page', () => !!page());
    const all = (sel: string) => [...required(page(), 'Expected the page').querySelectorAll(sel)];
    await settled(() => FORMATTED.every(([, , sel, expected]) => same(all(sel).map(runs), expected)), 20000);
    let ok = true;
    // Per block part, per element: its formatted runs (- for none), checked against the page's literal expectations.
    for (const [block, part, sel, expected] of FORMATTED) {
      const els = all(sel), found = els.map(runs), left = els.filter(el => marker(el.textContent)).map(el => JSON.stringify(el.textContent));
      const as = same(found, expected);
      console.log(`${`${block}, ${part}:`.padEnd(26)} ${found.map(r => r.join(' ') || '-').join(' | ') || 'NONE'}; as expected: ${as ? 'yes' : 'NO'}; literal markers: ${left.join(', ') || 'none'}`);
      ok &&= as && left.length === 0;
    }
    // The words the person reads where they matter: every word of a cell kept, a unit beside its value, SVG text and the
    // labels read aloud instead of the drawings.
    const words: [string, string[], string[]][] = [
      ['table, cell words:', all('.exo-table tbody :is(th,td)').map(c => c.textContent), CELL_WORDS],
      ['bar chart, value words:', all('.exo-bar-value').map(v => v.textContent), BAR_WORDS],
      ['line chart, SVG text:', all('.exo-line svg text').map(t => t.textContent), SVG_WORDS],
      ['charts, read aloud:', all('.exo-chart[aria-label], .exo-chart svg[aria-label]').map(e => e.getAttribute('aria-label') ?? ''), SUMMARIES],
    ];
    for (const [what, found, expected] of words) {
      console.log(`${what.padEnd(26)} ${JSON.stringify(found)}; as expected: ${same(found, expected) ? 'yes' : 'NO'}`);
      ok &&= same(found, expected);
    }
    const labels = all('[aria-label]').map(e => e.getAttribute('aria-label') ?? ''), whole = required(page(), 'Expected the page').textContent;
    console.log(`${'labels read aloud:'.padEnd(26)} literal markers: ${labels.filter(marker).map(l => JSON.stringify(l)).join(', ') || 'none'}`);
    console.log(`page text: literal markers: ${marker(whole) ? 'REMAIN' : 'none'}`);
    ok &&= !labels.some(marker) && !marker(whole);
    if (!ok) throw new Error('page-markdown failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

/** A flow node as painted: its node box, the box its text takes, whether its label or detail is cut short, and what it
 *  overlaps (screen pixels); per back edge, the nodes it runs through. What the painted page returns, parsed at that edge. */
const paintedBox = z.strictObject({ left: z.number(), top: z.number(), right: z.number(), bottom: z.number() });
const paintedFlow = z.array(z.strictObject({ caption: z.string(), back: z.array(z.strictObject({ hits: z.array(z.string()) })), nodes: z.array(z.strictObject({
  label: z.string(), detail: z.string(), outside: z.number(), cut: z.array(z.string()), overlaps: z.array(z.string()), node: paintedBox, text: paintedBox })) }));
const paintedPage = z.strictObject({ flows: paintedFlow, labels: z.array(z.strictObject({ words: z.string(), cut: z.array(z.string()), overlaps: z.array(z.string()) })) });
type Box = z.infer<typeof paintedBox>;
/** Runs in the painted page (headless Chrome): per flow on the page in view, per node, its node box (its foreignObject's
 *  box within the node's border) against the box its label and detail text takes; the label or detail cut short (hidden
 *  overflow, a line clamp or an ellipsis that cuts text), text past the node box, and what it overlaps (its label over its
 *  detail, another node); per back edge, the nodes its path runs through. */
async function paintedFlows(): Promise<z.infer<typeof paintedPage>> {
  await document.fonts.ready;
  const box = (r: DOMRect | Box): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  const meet = (a: Box, b: Box) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
  const union = (rs: Box[]): Box => ({ left: Math.min(...rs.map(r => r.left)), top: Math.min(...rs.map(r => r.top)), right: Math.max(...rs.map(r => r.right)), bottom: Math.max(...rs.map(r => r.bottom)) });
  const textOf = (el: Element | null): Box[] => { if (!el) return []; const r = document.createRange(); r.selectNodeContents(el); return [...r.getClientRects()].filter(q => q.width > 0 && q.height > 0).map(box); };
  const cutShort = (el: Element | null, what: string): string[] => {
    if (!el) return [];
    const s = getComputedStyle(el), hides = s.overflowX !== 'visible' || s.overflowY !== 'visible', over = el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1;
    const clamp = s.getPropertyValue('-webkit-line-clamp');
    return [...(hides && over ? [`${what} hidden past its box`] : []), ...(clamp && clamp !== 'none' && over ? [`${what} clamped to ${clamp} lines with an ellipsis`] : []), ...(s.textOverflow === 'ellipsis' && over ? [`${what} ellipsized`] : [])];
  };
  const stage = document.querySelector('.exo-stage section[data-surface]');
  const labels = [...(stage?.querySelectorAll('.exo-bar-label, .exo-line-label') ?? [])].map(el => {
    const words = textOf(el), frame = (el.closest('svg') ?? el).getBoundingClientRect();
    const cut = cutShort(el, 'label');
    if (!words.length || words.some(r => r.left < frame.left - 0.5 || r.right > frame.right + 0.5 || r.top < frame.top - 0.5 || r.bottom > frame.bottom + 0.5)) cut.push('outside frame');
    const neighbours = el.closest('figure')?.querySelectorAll('text, .exo-bar-label, .exo-bar-track, .exo-bar-value') ?? [];
    const overlaps = [...neighbours].filter(other => other !== el && words.some(r => meet(r, other.getBoundingClientRect()))).map(other => other.textContent || 'track');
    return { words: el.textContent, cut, overlaps };
  });
  const flows = [...(stage?.querySelectorAll('figure.exo-flow') ?? [])].map(figure => {
    const objects = [...figure.querySelectorAll('foreignObject')];
    const boxes = objects.map(fo => {
      const node = fo.querySelector('.exo-node'), s = node ? getComputedStyle(node) : undefined, scale = fo.getBoundingClientRect().width / fo.width.baseVal.value;
      const outer = box(fo.getBoundingClientRect()), inner = node ? box(node.getBoundingClientRect()) : outer;
      const visible = { left: Math.max(outer.left, inner.left), top: Math.max(outer.top, inner.top), right: Math.min(outer.right, inner.right), bottom: Math.min(outer.bottom, inner.bottom) };
      const b = s ? parseFloat(s.borderTopWidth) * scale : 0;
      return { left: visible.left + b, top: visible.top + b, right: visible.right - b, bottom: visible.bottom - b };
    });
    const nodes = objects.map((fo, i) => {
      const label = fo.querySelector('.exo-node-label'), detail = fo.querySelector('.exo-node-detail'), node = boxes[i] ?? box(fo.getBoundingClientRect());
      const words = [...textOf(label), ...textOf(detail)], text = words.length ? union(words) : node;
      const outside = Math.max(0, node.left - text.left, node.top - text.top, text.right - node.right, text.bottom - node.bottom);
      const labelBox = textOf(label), detailBox = textOf(detail);
      const overlaps = [...(labelBox.some(l => detailBox.some(d => meet(l, d))) ? ['its label over its detail'] : []),
        ...boxes.flatMap((other, j) => j !== i && (meet(other, node) || meet(other, text)) ? [`node ${String(j + 1)}`] : [])];
      return { label: label?.textContent ?? '', detail: detail?.textContent ?? '', node, text, outside, cut: [...cutShort(fo.querySelector('.exo-node'), 'node'), ...cutShort(label, 'label'), ...cutShort(detail, 'detail')], overlaps };
    });
    const back = [...figure.querySelectorAll<SVGPathElement>('path.exo-edge-back')].map(path => {
      const m = path.getScreenCTM(), hits = new Set<string>(), length = path.getTotalLength();
      for (let at = 0; m && at <= length; at += 1) {
        const p = new DOMPoint(path.getPointAtLength(at).x, path.getPointAtLength(at).y).matrixTransform(m);
        boxes.forEach((n, j) => { if (p.x > n.left + 1 && p.x < n.right - 1 && p.y > n.top + 1 && p.y < n.bottom - 1) hits.add(`node ${String(j + 1)}`); });
      }
      return { hits: [...hits] };
    });
    return { caption: figure.querySelector('figcaption')?.textContent ?? '', nodes, back };
  });
  return { flows, labels };
}
/** The headless Chromium shell to paint in: the qc contract's [browser] pin where a drive sets PLAYWRIGHT_BROWSERS_PATH,
 *  else agent-browser's Playwright shells on this box, newest first; undefined when there is none. */
function headlessChrome() {
  const shells = process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? join(homedir(), '.cache', 'ms-playwright');
  return (existsSync(shells) ? readdirSync(shells) : []).filter(d => d.startsWith('chromium_headless_shell-')).sort().reverse()
    .flatMap(d => readdirSync(join(shells, d)).map(sub => join(shells, d, sub, 'chrome-headless-shell'))).find(p => existsSync(p));
}

/** Paints the document jsdom holds now in headless Chrome with BB's own stylesheet (bb-app's), animations off, and runs
 *  `measure` there, then `inspect` with the open page; with `capture`, keeps the page and its screenshot there as
 *  <name>.html and <name>.png. */
async function painted<T>(chromeShell: string, measure: () => Promise<T>, capture?: { dir: string; name: string }, inspect?: (client: CDP.Client) => Promise<void>): Promise<unknown> {
  const assets = join(import.meta.dirname, '..', '..', '..', 'node_modules', 'bb-app', 'app', 'dist', 'assets');
  const sheet = readdirSync(assets).find(n => /^index-.*\.css$/.test(n));
  if (!sheet) throw new Error(`no BB stylesheet in ${assets} (just setup)`);
  const dir = mkdtempSync(join(tmpdir(), 'exo-paint-')), page = join(dir, 'page.html');
  // The sheets the page adopted (Exo's look, the A2UI basic catalog's) are in the document as <style data-adopted>
  // (test/app-render.ts); the browser adopts them itself, in the same order, with no <style> left in the page.
  const adopt = `document.adoptedStyleSheets=[...document.querySelectorAll('style[data-adopted]')].map(style=>{const sheet=new CSSStyleSheet();sheet.replaceSync(style.textContent);style.remove();return sheet;})`;
  writeFileSync(page, '<!doctype html>' + document.documentElement.outerHTML.replace('<head>', `<head><meta charset="utf-8"><link rel="stylesheet" href="${pathToFileURL(join(assets, sheet)).href}"><style>*,*::before,*::after{animation:none!important}</style>`).replace(/<\/body>(?![\s\S]*<\/body>)/, () => `<script>${adopt}</script></body>`));
  const chrome = spawn(chromeShell, ['--no-sandbox', '--hide-scrollbars', '--allow-file-access-from-files', '--remote-debugging-port=0', `--user-data-dir=${join(dir, 'profile')}`, '--window-size=1000,1400', 'about:blank'], { stdio: 'ignore' });
  const exited = new Promise(r => chrome.once('exit', r));
  try {
    const portFile = join(dir, 'profile', 'DevToolsActivePort');
    if (!await settled(() => existsSync(portFile) && readFileSync(portFile, 'utf8').includes('\n'), 15000)) throw new Error('headless Chrome did not start');
    const client = await CDP({ port: Number(z.string().regex(/^\d+$/).parse(readFileSync(portFile, 'utf8').split('\n')[0])) });
    try {
      await client.Emulation.setDeviceMetricsOverride({ width: 1000, height: 1400, deviceScaleFactor: 1, mobile: false });
      await client.Page.navigate({ url: pathToFileURL(page).href });
      const loaded = async () => (await client.Runtime.evaluate({ expression: 'document.readyState', returnByValue: true })).result.value === 'complete';
      if (!await settled(loaded, 15000)) throw new Error('the painted page did not load');
      const r = await client.Runtime.evaluate({ expression: `(${measure.toString()})()`, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(`in the painted page: ${JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)}`);
      await inspect?.(client);
      if (capture) {
        const { cssContentSize } = await client.Page.getLayoutMetrics();
        const shot = await client.Page.captureScreenshot({ format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1000, height: Math.ceil(cssContentSize.height), scale: 1 } });
        writeFileSync(join(capture.dir, `${capture.name}.png`), Buffer.from(shot.data, 'base64'));
        writeFileSync(join(capture.dir, `${capture.name}.html`), readFileSync(page));
      }
      return r.result.value;
    } finally { await client.close(); }
  } finally {
    chrome.kill('SIGTERM'); if (chrome.exitCode === null && chrome.signalCode === null) await exited;
    rmSync(dir, { recursive: true, force: true });
  }
}

// #320 (spec pages-and-activity P10, acceptance-page-text-whole): the person asks for a hall booking plan; the scripted model
// draws a page with two flows, one left to right and one top-down, whose node labels and details run past one line at the
// node's width, each with a step that loops back (test/flow-page.ts). The rendered page is painted in headless Chrome with
// BB's stylesheet; per node, its text box against its node box, what is cut short, and what it overlaps; per back edge, the
// nodes it runs through. Exits non-zero on any clipped, overlapped or ellipsized node or a back edge through a node.
// PAGE_TEXT_CAPTURE=<dir> keeps the painted page and its screenshot there (page-text-whole.html, .png). Exit 77 with no
// headless Chromium shell to paint in.
async function pageTextWhole() {
  // Without a browser this demo cannot paint: a step it needs could not run here (exit 77), not a failed check.
  const chromeShell = headlessChrome();
  if (!chromeShell) { console.error(`page-text-whole needs a headless Chromium shell: none in ${process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? '~/.cache/ms-playwright'}`); process.exitCode = 77; return; }
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(FLOW_ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${FLOW_PAGE}"]`), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
  const expected = [FLOW_NODES.right, FLOW_NODES.down], directions = ['right', 'down'];
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: FLOW_ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`sent ${JSON.stringify(FLOW_ASK)}; the scripted model draws ${JSON.stringify(FLOW_PAGE)} with a flow right and a flow down`);
    await until('both flows drawn', () => (page()?.querySelectorAll('.exo-node').length ?? 0) === expected.flat().length);
    const dir = process.env['PAGE_TEXT_CAPTURE'];
    const { flows, labels } = paintedPage.parse(await painted(chromeShell, paintedFlows, dir ? { dir, name: 'page-text-whole' } : undefined));
    const px = (n: number) => n.toFixed(1), size = (b: Box) => `${px(b.right - b.left)}x${px(b.bottom - b.top)}`;
    const expectedLabels = [BAR, ...MONTHS];
    let ok = flows.length === expected.length && labels.length === expectedLabels.length;
    labels.forEach(({ words, cut, overlaps }, i) => {
      const whole = words === expectedLabels[i] && !cut.length && !overlaps.length;
      console.log(`chart label ${JSON.stringify(words)}: ${whole ? 'whole' : 'NOT WHOLE'}; cut: ${cut.join(', ') || 'none'}; overlaps: ${overlaps.join(', ') || 'none'}`);
      ok &&= whole;
    });
    flows.forEach((flow, i) => {
      console.log(`flow ${directions[i] ?? '?'} ${JSON.stringify(flow.caption)}: ${String(flow.nodes.length)} nodes, ${String(flow.back.length)} back edge(s)`);
      flow.nodes.forEach((n, j) => {
        const [label, detail] = expected[i]?.[j] ?? ['', ''], words = n.label === label && n.detail === detail;
        const whole = n.outside <= 0.5 && n.cut.length === 0 && n.overlaps.length === 0 && words;
        console.log(`  node ${String(j + 1)} ${JSON.stringify(n.label)}: text ${size(n.text)} in node ${size(n.node)}; ${whole ? 'whole' : 'NOT WHOLE'}; past the box: ${n.outside > 0.5 ? `${px(n.outside)}px` : 'none'}; cut short: ${n.cut.join(', ') || 'none'}; overlaps: ${n.overlaps.join(', ') || 'none'}; words as written: ${words ? 'yes' : 'NO'}`);
        ok &&= whole;
      });
      flow.back.forEach((b, j) => { console.log(`  back edge ${String(j + 1)}: ${b.hits.length ? `RUNS THROUGH ${b.hits.join(', ')}` : 'clear of every node'}`); ok &&= b.hits.length === 0; });
      ok &&= flow.nodes.length === (expected[i]?.length ?? -1) && flow.back.length > 0;
    });
    if (dir) console.log(`captured: ${join(dir, 'page-text-whole.png')}`);
    console.log(ok ? 'page-text-whole: ok' : 'page-text-whole: FAILED');
    if (!ok) throw new Error('page-text-whole failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #321 (#287 items 3 and 4): the scripted model draws a timeline whose times Exo wrote in double quotes ([when="Thu AM"], as
// gpt v4 and v6 repair-plan did) and a table it highlights by column index (as gpt v5 comparison did). Prints each time,
// label and the highlighted column as the page shows them against test/quirks-page.ts.
async function pageQuirks() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(QUIRK_ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${QUIRK_PAGE}"]`), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `page text ${JSON.stringify(page()?.textContent ?? null)}`);
  const all = (sel: string) => [...required(page(), 'Expected the page').querySelectorAll(sel)];
  const quotes = (s: string) => (s.match(/["“”]/g) ?? []).length;
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: QUIRK_ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`sent ${JSON.stringify(QUIRK_ASK)}; the scripted model draws ${JSON.stringify(QUIRK_PAGE)}: timeline times in double quotes, a table with [highlight=${String(QUIRK_HIGHLIGHT)}]`);
    await until('the timeline and table drawn', () => (page()?.querySelectorAll('.exo-tl-when').length ?? 0) === QUIRK_ITEMS.length && !!page()?.querySelector('.exo-table'));
    let ok = true;
    const whens = all('.exo-tl-when').map(e => e.textContent), labels = all('.exo-tl-label').map(e => e.textContent), states = all('.exo-tl-state').map(e => e.textContent);
    QUIRK_ITEMS.forEach(([when, label, state], i) => {
      const shown = whens[i] ?? '', word = states[i] ?? '', read = (labels[i] ?? '').slice(0, -word.length || undefined), fine = shown === when && read === label && word === state;
      console.log(`timeline item ${String(i + 1)}: time ${JSON.stringify(shown)}, label ${JSON.stringify(read)}, state ${word}; quote characters Exo did not mean: ${String(Math.max(0, quotes(shown) - quotes(when)) + Math.max(0, quotes(read) - quotes(label)))}; as Exo meant: ${fine ? 'yes' : 'NO'}`);
      ok &&= fine;
    });
    const head = all('.exo-table thead th'), marked = head.flatMap((th, i) => th.classList.contains('exo-hl') ? [i] : []);
    const cellsOff = all('.exo-table tbody tr').flatMap(tr => [...tr.children].flatMap((c, j) => c.classList.contains('exo-hl') && j !== QUIRK_HIGHLIGHT ? [j] : []));
    const named = QUIRK_COLUMNS[QUIRK_HIGHLIGHT], as = marked.length === 1 && marked[0] === QUIRK_HIGHLIGHT && cellsOff.length === 0;
    console.log(`table: Exo named column ${String(QUIRK_HIGHLIGHT)} ${JSON.stringify(named)}; marked: ${marked.map(i => `${String(i)} ${JSON.stringify(head[i]?.textContent ?? '')}`).join(', ') || 'none'}; body cells marked in another column: ${String(cellsOff.length)}; as Exo named: ${as ? 'yes' : 'NO'}`);
    ok &&= as;
    const meant = QUIRK_ITEMS.reduce((n, [when]) => n + quotes(when), 0), shownQuotes = quotes(required(page(), 'Expected the page').textContent);
    console.log(`page text: ${String(shownQuotes)} quote characters, ${String(meant)} meant`);
    ok &&= shownQuotes === meant;
    console.log(ok ? 'page-quirks: ok' : 'page-quirks: FAILED');
    if (!ok) throw new Error('page-quirks failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #337 (spec pages-and-activity E12, acceptance-exo-block-markdown): the person asks for a summary; the scripted model draws
// a page and ends its turn with words holding a heading, a bulleted list, a link and a table (test/exo-block-markdown.ts).
// What the Exo block shows of them, as elements, against the fixture's literal expectations, and any Markdown mark left.
async function exoBlockMarkdown() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(WORDS_ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const block = () => view.container.querySelector('section[aria-label="Exo"]'), words = () => exoReply(view.container), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `Exo's words ${JSON.stringify(words()?.innerHTML ?? null)}`);
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: WORDS_ASK } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    console.log(`sent ${JSON.stringify(WORDS_ASK)}; the scripted model draws ${JSON.stringify(WORDS_PAGE)} and ends its turn with Markdown words`);
    await until('the turn to end with its words drawn', () => block()?.querySelector('[role="status"]') === null && !!words()?.querySelector('table'));
    const shown = required(words(), "Expected Exo's words"), found = readWords(shown);
    console.log(`bubble: ${JSON.stringify(block()?.querySelector('[data-exo-said]')?.textContent ?? null)}`);
    let ok = true;
    for (const key of ['heading', 'items', 'link', 'table'] as const) {
      const as = JSON.stringify(found[key]) === JSON.stringify(WORDS_EXPECTED[key]);
      console.log(`${`${key}:`.padEnd(9)} ${JSON.stringify(found[key])}; as expected: ${as ? 'yes' : 'NO'}`);
      ok &&= as;
    }
    const left = wordsMarked(shown.textContent);
    console.log(`Exo's words: ${JSON.stringify(shown.textContent)}; Markdown marks shown: ${left ? 'SOME' : 'none'}`);
    ok &&= !left;
    console.log(ok ? 'exo-block-markdown: ok' : 'exo-block-markdown: FAILED');
    if (!ok) throw new Error('exo-block-markdown failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #339 (spec page-messages, acceptance-new-page-headings and acceptance-stored-current): the person asks Exo for a page with a
// heading and bold words, then asks for a change (test/current-page.ts). What the new page shows, drawn by the official A2UI
// 1.0 renderer, and every page message Pi's session stores for both versions, checked against the published A2UI 1.0 schema
// and Exo's catalog.
const storedDelta = z.object({ type: z.literal('message'), message: z.object({ role: z.literal('toolResult'), toolName: z.literal('update_exosurface'), isError: z.literal(false), details: z.object({ revision: z.number(), delta: z.object({ messages: z.array(z.unknown()) }) }) }) });
async function currentPage() {
  const f = await liveFixture();
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify(CURRENT_ANSWERS));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const page = () => view.container.querySelector(`.exo-stage section[data-surface][aria-label="${CURRENT_PAGE}"]`), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const working = () => !!view.container.querySelector('section[aria-label="Exo"] [role="status"]');
  const until = waiter(() => `page ${JSON.stringify(page()?.textContent ?? null)}`);
  const send = async (text: string, shows: string) => {
    await until('the input', () => !!input() && !control(input()).disabled && !working());
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: text } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until(`Exo's finished turn on ${JSON.stringify(text)}`, () => !working() && (page()?.textContent ?? '').includes(shows) && (page()?.querySelectorAll('strong').length ?? 0) >= CURRENT_BOLD.length);
    console.log(`sent ${JSON.stringify(text)}; Exo's turn finished`);
  };
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    await send(CURRENT_ASK, 'Plant');
    const shown = required(page(), 'Expected the page');
    const headings = [...shown.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => `<${h.tagName.toLowerCase()}>${h.textContent.trim()}`), bold = [...shown.querySelectorAll('strong')].map(b => b.textContent);
    console.log(`new page ${JSON.stringify(CURRENT_PAGE)}: headings ${JSON.stringify(headings)}; bold ${JSON.stringify(bold)}; text ${JSON.stringify(shown.textContent)}`);
    let ok = headings.length === 1 && headings[0]?.endsWith(`>${CURRENT_HEADING}`) === true && JSON.stringify(bold) === JSON.stringify(CURRENT_BOLD) && !currentMarked(shown.textContent);
    console.log(`heading as a heading, bold words in bold, no Markdown marks: ${ok ? 'yes' : 'NO'}`);
    await send(CURRENT_CHANGE, 'next');
    const file = required(z.array(z.object({ profile: z.string(), sessionFile: z.string() })).parse(f.piRuns()).find(r => r.profile === f.setup.profile), 'Expected the primary Pi run').sessionFile;
    const versions = readFileSync(file, 'utf8').trim().split('\n').flatMap(line => { const d = storedDelta.safeParse(JSON.parse(line)); return d.success ? [d.data.message.details] : []; });
    for (const v of versions) {
      const result = currentChecked(v.delta.messages), kinds = v.delta.messages.map(m => typeof m === 'object' && m !== null ? `${String((m as Record<string, unknown>)['version'])} ${Object.keys(m).filter(k => k !== 'version').join()}` : String(m));
      console.log(`stored version ${String(v.revision)}: ${JSON.stringify(kinds)}; valid A2UI 1.0 for Exo's catalog: ${JSON.stringify(result)}`);
      ok &&= result.every(r => r === 'ok') && kinds.every(k => k.startsWith('1.0 '));
    }
    ok &&= versions.length === 2;
    console.log(`page versions stored: ${String(versions.length)}`);
    console.log(ok ? 'current-page: ok' : 'current-page: FAILED');
    if (!ok) throw new Error('current-page failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #340 (spec page-messages, acceptance-value-fidelity): the person types into a multiline input on a page, with two spaces at
// each end, a backslash followed by n and a line break; the scripted model (test/mock-bb.ts "rewrite <ref>") reads the page with
// read_exosurface and writes back exactly the snapshot text it read. What Exo read and wrote, and what the input holds after.
const rewriteCall = z.object({ type: z.literal('message'), message: z.object({ role: z.literal('assistant'), content: z.array(z.union([
  z.object({ type: z.literal('toolCall'), name: z.literal('update_exosurface'), arguments: z.object({ snapshot: z.string() }) }), z.object({ type: z.string() })])) }) });
async function literalInput() {
  const f = await liveFixture(), ask = 'Tidy my notes page', typed = '  Line one ends with \\n literally\nLine two  ';
  writeFileSync(join(f.optchatHome, 'answers.json'), JSON.stringify({ [ask]: 'rewrite notes' }));
  const ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  let view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const box = () => view.container.querySelector('.exo-stage [data-surface] textarea'), input = () => view.container.querySelector('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `input ${JSON.stringify(box() ? control(box()).value : null)}; Exo's words ${JSON.stringify(exoReply(view.container)?.textContent ?? null)}`);
  const journal = () => { const file = f.piRuns()[0]?.sessionFile; return file && existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : []; };
  try {
    const start = await host.start('primary'); if (start.error) throw new Error(start.error.message);
    host.send('primary', `call: ${JSON.stringify({ baseRevision: 0, snapshot: '- region "Trip notes" [ref=notes]:\n  - textbox "Notes" [ref=box] [multiline]' })}`);
    await until('the drawn notes input', () => !!box() && !control(box()).closest('[inert]'));
    fireEvent.input(required(box(), 'Expected the notes input'), { target: { value: typed } });
    console.log(`typed: ${JSON.stringify(typed)}`);
    await until('the typed value saved', () => journal().some(l => l.includes('"canvas-edit"')));
    await until('the input', () => !!input() && !control(input()).disabled);
    fireEvent.change(required(input(), 'Expected the message input'), { target: { value: ask } }); fireEvent.click(view.getByRole('button', { name: 'Send' }));
    await until('the rewrite and its words', () => exoReply(view.container)?.textContent.includes('Rewritten as read.') === true && journal().some(l => l.includes('"toolName":"update_exosurface"') && l.includes('Surface revision')));
    const read = messages(required(f.piRuns()[0]?.sessionFile, 'Expected the Pi journal')).flatMap(m => m.role === 'toolResult' && m.toolName === 'read_exosurface' ? m.content.map(c => c.text ?? '') : []).join('');
    const wrote = journal().flatMap(l => { const e = rewriteCall.safeParse(JSON.parse(l)); return e.success ? e.data.message.content.flatMap(c => 'arguments' in c ? [c.arguments.snapshot] : []) : []; }).at(-1);
    const line = (s: string | undefined) => s?.split('\n').find(l => l.includes('textbox')) ?? null, unchanged = wrote !== undefined && read.slice(read.indexOf('\n') + 1) === wrote;
    console.log(`Exo read:  ${JSON.stringify(line(read))}`);
    console.log(`Exo wrote: ${JSON.stringify(line(wrote))}; the snapshot it read, unchanged: ${unchanged ? 'yes' : 'NO'}`);
    // The panel opened afresh after the rewrite shows the committed page, not a field the person last typed into.
    view.unmount(); view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
    await until('the rewritten page, opened afresh', () => !!box());
    const shown = control(box()).value, exact = shown === typed;
    console.log(`input after the rewrite: ${JSON.stringify(shown)}`);
    console.log(`leading spaces: ${shown.startsWith('  L') ? 'kept' : 'LOST'}; trailing spaces: ${shown.endsWith('two  ') ? 'kept' : 'LOST'}; backslash then n: ${shown.includes('\\n literally') ? 'kept' : 'LOST'}; line break: ${shown.split('\n').length === 2 ? 'kept' : 'LOST'}`);
    console.log(`exactly the characters typed: ${exact ? 'yes' : 'NO'}`);
    console.log(unchanged && exact ? 'literal-input: ok' : 'literal-input: FAILED');
    if (!unchanged || !exact) throw new Error('literal-input failed');
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    if (await settled(() => ended(host.child) && ended(ownerProcess) && !pis.some(alive), 15000)) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

// #416 (acceptance-press-to-top, acceptance-exo-block-latest, acceptance-live-activity-ends): on a drawn page after an earlier turn,
// the person presses Book, then sends a message, the provider's first attach held 1.5 s each time. The screen is looked at every
// 5 ms from the click; each change is printed. Fails when a look shows the earlier turn, or a live page, before the turn ended.
async function turnAtOnce() {
  const s = await drawnSurface();
  try {
    let ok = true;
    for (const [what, press, act, go] of [
      ['press "Book" (Who: Grace)', true, { said: 'Book', answer: 'Grace' }, s.press],
      ['send "and Saturday too"', false, { said: 'and Saturday too', answer: 'and Saturday too' }, () => { s.send('and Saturday too'); }],
    ] as const) {
      const before = s.held; await s.again(1500); if (press) s.type('Grace');
      const { seen, accepted } = await s.watch(act, go), wrong = faults(seen, { ...act, press, accepted }), held = s.held - before === 1;
      console.log(`--- ${what}, first attach held 1.5 s: ${held ? 'yes' : 'NO'}; accepted ${String(accepted)} ms after the click ---`);
      for (const line of story(seen)) console.log(line);
      console.log(`shown as working from its acceptance until its turn ended, no earlier turn and no live page in between: ${wrong.length ? 'NO' : 'yes'}`);
      for (const line of wrong) console.log(`  ${line}`);
      ok &&= held && !wrong.length;
    }
    console.log(ok ? 'turn-at-once: ok' : 'turn-at-once: FAILED');
    if (!ok) throw new Error('turn-at-once failed');
  } finally { await s.end(); }
}

const SCENARIOS: Record<string, () => Promise<void>> = { 'model-routing': modelRouting, 'model-release': modelRelease, 'model-release-compact': modelReleaseCompact, 'sidebar-layout': sidebarLayout, 'first-run': firstRun, settings, 'one-tab': oneTab, 'press-notes': pressNotes, 'press-bubble': pressBubble, 'press-to-top': pressToTop, 'turn-at-once': turnAtOnce, 'bad-arguments': badArguments, 'parallel-threads': parallelThreads, 'new-surface': newSurface, 'exo-block': exoBlock, parallel, opening, 'one-page': onePage, 'exo-block-own-page': exoBlockOwnPage, 'exo-block-sent-page': exoBlockSentPage, 'second-bundle': secondBundle, 'input-floats': inputFloats, 'auto-name': autoName, rename, 'activity-line': activityLine, 'activity-block': activityBlock, 'activity-compacting': activityCompacting, 'reply-through-page': replyThroughPage, 'page-markdown': pageMarkdown, 'page-text-whole': pageTextWhole, 'page-quirks': pageQuirks, 'exo-block-markdown': exoBlockMarkdown, 'literal-input': literalInput, 'current-page': currentPage, 'earlier-pages': earlierPages, 'earlier-actions': earlierActions, 'version-read': versionRead, 'protected-binding': protectedBinding, 'memory-focus': memoryFocus, 'memory-native': memoryNative, 'memory-navigation': memoryNavigation, 'memory-resume': memoryResume, 'compaction-point': compactionPoint, 'compaction-override': compactionOverride, 'compaction-unlisted': compactionUnlisted, 'activity-original': activityOriginal,
  'accessible-page': () => accessiblePage(headlessChrome(), async (shell, inspect, capture) => paintedPage.parse(await painted(shell, paintedFlows, capture, inspect))), 'snapshot-roundtrip': snapshotRoundtrip, drawing };
const scenario = SCENARIOS[process.argv[2] ?? ''];
if (!scenario) { console.error(`usage: demo/surfaces <${Object.keys(SCENARIOS).join('|')}>`); process.exit(2); }
try { await scenario(); } catch (e) { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; }
