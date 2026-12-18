// #345 (spec page-messages, acceptance-read-round-trip): demo/surfaces snapshot-roundtrip. Through the plugin (real server.ts,
// host.ts bridge, release owner and Pi; BB and the model faked at the boundary by test/mock-bb.ts): Exo draws page "every", a
// page with every block it can write (test/all-blocks.ts); with Exosurface stopped, page "older", the same blocks stored in
// A2UI v0.9.1, joins the session journal; after a restart, for each page: the person presses Send, Exo reads the page with
// read_exosurface and writes back exactly what it read (the scripted "rewrite <ref>"), the person presses Send again, then Exo
// edits the page by its original refs. Prints what the person sees and what each press sends, before and after.
import { type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveFixture, owner, bridge } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { PAGES, PRESS, STORED_V091, edited, edits as editsOf, page } from '../test/all-blocks.ts';

// Pi journal entries this demo reads: every entry's id; a tool result's name and text; an assistant message's end and calls.
const entry = z.object({ id: z.string().optional(), type: z.string(), message: z.object({ role: z.string(), toolName: z.string().optional(), stopReason: z.string().optional(),
  content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional(), name: z.string().optional(), arguments: z.object({ snapshot: z.string().optional() }).loose().optional() }))]).optional() }).optional() });
const run = z.array(z.object({ profile: z.string(), sessionFile: z.string(), pid: z.number() }));
// A press as the page renderer sends it to the server (rpc action): the action named and the values sent.
const pressed = z.object({ event: z.object({ action: z.object({ name: z.string(), surfaceId: z.string(), context: z.record(z.string(), z.unknown()) }) }) });

export async function snapshotRoundtrip() {
  const f = await liveFixture();
  let ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  // What each press sends, as the server receives it.
  const presses: z.infer<typeof pressed>['event']['action'][] = [], action = f.rpc.action;
  f.rpc.action = async input => { presses.push(pressed.parse(input).event.action); return action(input).catch((e: unknown) => { console.log(`press refused: ${e instanceof Error ? e.message : String(e)}`); throw e; }); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  let view: ReturnType<typeof kit.renderSlot> | undefined;
  const runs = () => run.parse(f.piRuns()).filter(r => r.profile === f.setup.profile);
  const file = () => required(runs().at(-1), 'Expected the primary Pi run').sessionFile;
  const journal = () => existsSync(file()) ? readFileSync(file(), 'utf8').trim().split('\n').map(l => entry.parse(JSON.parse(l))) : [];
  const said = (e: z.infer<typeof entry>) => typeof e.message?.content === 'string' ? e.message.content : (e.message?.content ?? []).map(c => c.text ?? '').join('');
  const results = (tool: string) => journal().filter(e => e.message?.role === 'toolResult' && e.message.toolName === tool).map(said);
  const container = () => required(view, 'Expected the panel').container;
  const until = waiter(() => `presses ${String(presses.length)}; alerts ${JSON.stringify([...container().querySelectorAll('[role="alert"]')].map(a => a.textContent))}; page ${JSON.stringify(container().querySelector('.exo-stage section[data-surface]')?.textContent ?? null)}; journal tail ${JSON.stringify(journal().slice(-2))}`);
  // Exo's turn has ended: the last message journaled is its answer (a press journals a custom entry after it).
  const idle = () => journal().filter(e => e.message).at(-1)?.message?.stopReason === 'stop';
  const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
  const stop = async () => {
    const pids = f.piRuns().map(r => r.pid); for (const pid of pids) reapOnExit(pid);
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    return settled(() => ended(host.child) && ended(ownerProcess) && !pids.some(alive), 15000);
  };
  const start = async () => { const s = await host.start('primary'); if (s.error) throw new Error(s.error.message); };
  /** No turn of the primary thread is open on the bridge: the last turn delta it sent is a turn's boundary. */
  const quiet = () => { const turns = host.deltas('primary').filter(d => d.kind === 'turn.open' || d.kind === 'turn.boundary'); return turns.at(-1)?.kind !== 'turn.open'; };
  const revision = async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
  /** Exo's turn on `text`, changing the page when `changes`; resolves once the turn has ended, to the change's result. */
  const turn = async (text: string, changes = true) => {
    const before = journal().length, made = results('update_exosurface').length;
    // Sent once, when BB would let the person send: every turn the bridge opened has reached its boundary (the thread is idle).
    // BB's answer to the send and Exo's journal must both show it taken; a message refused or dropped fails the scenario.
    await until('the thread idle', quiet);
    const asked = host.send('primary', text), answered = () => host.lines.find(l => l.value.id === asked)?.value;
    await until(`BB's answer to sending ${JSON.stringify(text.slice(0, 40))}`, () => !!answered());
    const answer = answered();
    if (answer?.error !== undefined) throw new Error(`Exo did not take ${JSON.stringify(text.slice(0, 40))}: ${JSON.stringify(answer.error)}`);
    const sentAt = host.lines.length;
    const sent = waiter(() => `BB answered ${JSON.stringify(answer)}; bridge since: ${JSON.stringify(host.lines.slice(sentAt).map(l => l.delta ? l.delta.deltas.map(d => d.kind) : l.value.method ?? l.value.id))}; journal tail ${JSON.stringify(journal().slice(-3).map(e => [e.type, e.message?.role, said(e).slice(0, 60)]))}`);
    await sent(`Exo's journal holding ${JSON.stringify(text.slice(0, 40))} (else it was dropped)`, () => journal().slice(before).some(e => e.message?.role === 'user' && said(e).includes(text)));
    await until(`Exo's turn on ${JSON.stringify(text.slice(0, 40))}`, () => journal().length > before && idle() && (!changes || results('update_exosurface').length > made));
    const result = changes ? required(results('update_exosurface').at(-1), 'the change') : '';
    if (changes && !result.startsWith('Surface revision')) throw new Error(`Exo's change failed: ${result}`);
    return result;
  };
  const section = (ref: string) => container().querySelector<HTMLElement>(`.exo-stage section[data-surface="${ref}"]`);
  /** The page `ref` in a freshly opened panel (the committed page, not one a turn is still settling), brought into view from
   *  the page strip when another page is. */
  const inView = async (ref: string, title: string) => {
    view?.unmount(); view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
    const strip = () => [...container().querySelectorAll('nav[aria-label="Earlier in this conversation"] button')];
    const entry = () => strip().find(b => (b.getAttribute('aria-label') ?? b.textContent).startsWith(title));
    await until(`${title} on stage or in the page strip`, () => !!section(ref) || !!entry());
    if (!section(ref)) fireEvent.click(required(strip().find(b => (b.getAttribute('aria-label') ?? b.textContent).startsWith(title)), `${title} in the page strip ${JSON.stringify(strip().map(b => b.getAttribute('aria-label') ?? b.textContent))}`));
    await until(`${title} in view`, () => !!section(ref) && !section(ref)?.closest('[inert]'));
  };
  /** What the person sees of page `ref`: its drawn blocks (Exo's words on the page left out) and every input's value. */
  const seen = (ref: string) => {
    const s = required(section(ref), ref).cloneNode(true) as HTMLElement;
    for (const words of s.querySelectorAll('[data-exo-remark], [data-exo-reply]')) words.remove();
    const values = [...required(section(ref), ref).querySelectorAll<HTMLInputElement>('input, textarea')].map(i => i.type === 'checkbox' || i.type === 'radio' ? String(i.checked) : i.value);
    // The renderer numbers its element ids per draw (a2ui-n<k>); the person sees none of them.
    return { html: s.innerHTML.replace(/a2ui-n\d+/g, 'a2ui-n'), text: s.textContent, values };
  };
  /** Exo reads page `ref` and writes back exactly what it read (the scripted "rewrite <ref>"): what it read and wrote. */
  const rewrite = async (ref: string) => {
    const reads = results('read_exosurface').length;
    await turn(`rewrite ${ref}`);
    const got = required(results('read_exosurface')[reads], 'Exo\'s read');
    const wrote = journal().flatMap(e => typeof e.message?.content === 'string' ? [] : (e.message?.content ?? []).flatMap(c => c.name === 'update_exosurface' && c.arguments?.snapshot !== undefined ? [c.arguments.snapshot] : [])).at(-1);
    return { text: got.slice(got.indexOf('\n') + 1), wrote };
  };
  /** What the person sees once the page has finished drawing: the same twice, a beat apart. */
  const steady = async (ref: string) => {
    let last = JSON.stringify(seen(ref));
    for (let i = 0; i < 40; i++) { await settled(() => false, 250); const now = JSON.stringify(seen(ref)); if (now === last) return seen(ref); last = now; }
    throw new Error(`page ${ref} kept changing`);
  };
  /** The person presses Send on page `ref`; resolves to what the press sent once Exo has answered it. */
  const press = async (ref: string) => {
    const before = presses.length, n = journal().length, send = () => [...section(ref)?.querySelectorAll('button') ?? []].find(b => b.textContent.trim() === PRESS.label);
    await until('the Send button, live, Exo idle', () => { const b = send(); return !!b && !b.disabled && !b.closest('[inert]') && container().querySelector('p.exo-status')?.getAttribute('data-busy') === 'false'; });
    fireEvent.click(required(send(), 'the Send button'));
    await until('Exo\'s answer to the press', () => presses.length > before && journal().length > n && idle());
    const p = required(presses.at(-1), 'the press');
    return { action: p.name, page: p.surfaceId, values: p.context };
  };
  const expectedPress = (ref: string) => JSON.stringify({ action: PRESS.action, page: ref, values: PRESS.values });
  let ok = true;
  try {
    await start();
    await turn(`call: ${JSON.stringify({ baseRevision: 0, snapshot: page('every', 'Every block') })}`);
    // With Exosurface stopped, page "older" as stored in A2UI v0.9.1 joins the session journal (test/all-blocks.ts).
    if (!(await stop())) throw new Error('Exosurface did not stop');
    const stored = JSON.stringify({ type: 'custom', customType: 'exosurface-composition-commit', id: 'v0910older', parentId: journal().at(-1)?.id ?? null, timestamp: '2026-03-02T09:00:00.000Z',
      data: { source: 'generic-observer', delta: { baseRevision: 1, revision: 2, messages: STORED_V091 } } });
    writeFileSync(file(), readFileSync(file(), 'utf8').replace(/\n?$/, '\n') + stored + '\n');
    ownerProcess = await owner(f); host = bridge(f); await start();
    console.log('page "older" stored in A2UI v0.9.1 (revision 2); Exosurface restarted');
    for (const { ref, title, stored: form, note } of PAGES) {
      console.log(`--- page ${ref}, stored in A2UI ${form}`);
      await inView(ref, title);
      const shown = await steady(ref), first = await press(ref);
      console.log(`before: ${String(required(section(ref), ref).querySelectorAll('*').length)} elements; values ${JSON.stringify(shown.values)}; Send sends ${JSON.stringify(first)}`);
      const { text, wrote } = await rewrite(ref);
      console.log(`Exo read ${String(text.split('\n').length)} lines and wrote back the snapshot it read, unchanged: ${wrote === text ? 'yes' : 'NO'}`);
      await inView(ref, title);
      const again = await steady(ref), same = again.html === shown.html && JSON.stringify(again.values) === JSON.stringify(shown.values), second = await press(ref);
      if (JSON.stringify(again.values) !== JSON.stringify(shown.values)) console.log(`values ${JSON.stringify(again.values)}`);
      console.log(`after: same content, order, nesting, labels, connections and values on screen: ${same ? 'yes' : 'NO'}`);
      const sends = JSON.stringify(first) === expectedPress(ref) && JSON.stringify(second) === expectedPress(ref);
      console.log(`Send sends ${JSON.stringify(second)}`);
      console.log(`the same two values to the same action before and after: ${sends ? 'yes' : 'NO'}`);
      await turn(`call: ${JSON.stringify({ baseRevision: await revision(), edits: editsOf(note).map(e => ({ page: ref, ...e })) })}`);
      await inView(ref, title);
      // On screen (tab Two's insertion is behind its tab), then what Exo reads of the page.
      const words = (await steady(ref)).text, onScreen = ['Deep text, edited', 'Check', 'Remember the water.'].every(w => words.includes(w)) && !['Review', 'Remember the snacks.'].some(w => words.includes(w)) && ['Plan', 'Do'].every(w => words.includes(w));
      const after = (await rewrite(ref)).text, edits = onScreen && after === edited(ref, title, note);
      console.log(`Exo edits by the original refs ${editsOf(note).map(e => e.ref).join(', ')} (the note's ${note}${note === 'n1' ? ', also a flow step\'s' : ''})`);
      console.log(`edits on screen: ${onScreen ? 'yes' : 'NO'}`);
      console.log(`Exo then reads exactly those blocks changed, the flow steps untouched: ${after === edited(ref, title, note) ? 'yes' : 'NO'}`);
      if (!edits) console.log(`${words.replace(/\s+/g, ' ')}\n${after}`);
      ok &&= wrote === text && same && sends && edits;
    }
    const kept = readFileSync(file(), 'utf8').split('\n').includes(stored);
    console.log(`the v0.9.1 journal entry stays exactly as stored: ${kept ? 'yes' : 'NO'}`);
    ok &&= kept;
    console.log(ok ? 'snapshot-roundtrip: ok' : 'snapshot-roundtrip: FAILED');
    if (!ok) throw new Error('snapshot-roundtrip failed');
  } finally {
    view?.unmount(); close();
    if (await stop()) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}
