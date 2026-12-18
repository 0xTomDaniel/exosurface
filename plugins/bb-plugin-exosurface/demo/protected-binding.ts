// #346 (spec page-messages, acceptance-read-only, -loss-refused): demo/surfaces protected-binding. Through the plugin (real
// server.ts, host.ts bridge, release owner and Pi; BB and the model faked at the boundary by test/mock-bb.ts): Exo draws page
// notes; with Exosurface stopped, page trip stored in A2UI v0.9.1 (test/protected-binding.ts: a tab whose title follows the
// Traveller input, and a paragraph) joins the session journal; after a restart Exo reads trip, edits only its paragraph, the
// person types a new name and the tab title follows; Exo reads trip again, then submits a rewrite that would replace the tab
// title by its current value and is refused; the page, its revision and its versions stay, and the title still follows.
import { type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveFixture, owner, bridge } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { BOUND_V091, LABELS_V091, LOSSY_TABS, PARAGRAPH_EDIT, boundRead, labelsRead } from '../test/protected-binding.ts';

// Pi journal entries this demo reads: every entry's id; a tool result's name, error flag and text; an assistant message's end.
const entry = z.object({ id: z.string().optional(), type: z.string(), message: z.object({ role: z.string(), toolName: z.string().optional(), isError: z.boolean().optional(), stopReason: z.string().optional(),
  content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]).optional() }).optional() });
const run = z.array(z.object({ profile: z.string(), sessionFile: z.string(), pid: z.number() }));
const page = (e: { surface: string; ref: string; op: string; lines: string }) => ({ page: e.surface, ref: e.ref, op: e.op, lines: e.lines });

export async function protectedBinding() {
  const f = await liveFixture();
  let ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  let view: ReturnType<typeof kit.renderSlot> | undefined;
  const runs = () => run.parse(f.piRuns()).filter(r => r.profile === f.setup.profile);
  const file = () => required(runs().at(-1), 'Expected the primary Pi run').sessionFile;
  const journal = () => existsSync(file()) ? readFileSync(file(), 'utf8').trim().split('\n').map(l => entry.parse(JSON.parse(l))) : [];
  const said = (e: z.infer<typeof entry>) => typeof e.message?.content === 'string' ? e.message.content : (e.message?.content ?? []).map(c => c.text ?? '').join('');
  const results = (tool: string) => journal().filter(e => e.message?.role === 'toolResult' && e.message.toolName === tool);
  const until = waiter(() => `journal tail ${JSON.stringify(journal().slice(-2))}`);
  const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
  const stop = async () => {
    const pids = f.piRuns().map(r => r.pid); for (const pid of pids) reapOnExit(pid);
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    return settled(() => ended(host.child) && ended(ownerProcess) && !pids.some(alive), 15000);
  };
  const revision = async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
  // The turn ended: Exo's closing message follows the last tool result (a refused call's own journal note may come after it).
  const turnEnded = () => { const j = journal(), last = j.map(e => e.message?.role).lastIndexOf('toolResult'); return j.slice(last + 1).some(e => e.message?.stopReason === 'stop'); };
  /** Exo's change through update_exosurface at the surface's revision; resolves to the tool result Exo received. */
  const change = async (args: object) => {
    const before = results('update_exosurface').length;
    host.send('primary', `call: ${JSON.stringify({ baseRevision: await revision(), ...args })}`);
    await until('the change and the end of the turn', () => results('update_exosurface').length > before && turnEnded());
    return required(results('update_exosurface').at(-1), 'Expected the result');
  };
  /** Exo reads a page at a version by its identity; resolves to exactly the page text Exo received. */
  const read = async (version: number, ref = 'trip') => {
    const before = results('read_exosurface').length;
    host.send('primary', `read ${ref}@${String(version)}`);
    await until(`Exo's read of ${ref}@${String(version)}`, () => results('read_exosurface').length > before && turnEnded());
    const got = said(required(results('read_exosurface').at(-1), 'Expected the read'));
    console.log(`Exo read ${ref} version ${String(version)} and received:\n${got}`);
    return got.slice(got.indexOf('\n') + 1);
  };
  const panel = () => required(view, 'Expected the panel').container.querySelector('.exo-stage section[data-surface="trip"]');
  // Tab titles are the page's only text naming the traveller (the input's value is not text).
  const titleShows = (name: string) => (panel()?.textContent ?? '').includes(name);
  const type = async (name: string) => {
    const box = control(panel()?.querySelector('input'));
    const edits = journal().filter(e => e.type === 'custom').length;
    fireEvent.input(box, { target: { value: name } });
    await until(`the typed name ${name} saved and shown`, () => journal().filter(e => e.type === 'custom').length > edits && titleShows(name));
    console.log(`the person typed ${JSON.stringify(name)} into Traveller; tab title on screen: ${JSON.stringify(name)}`);
  };
  try {
    const start = async () => { const s = await host.start('primary'); if (s.error) throw new Error(s.error.message); };
    await start();
    await change({ snapshot: '- region "Notes" [ref=notes]:\n  - text [ref=n]: Pack light.' });
    // With Exosurface stopped, page trip stored in A2UI v0.9.1 joins the session journal (the fixture), as revision 2.
    if (!(await stop())) throw new Error('Exosurface did not stop');
    const stored = JSON.stringify({ type: 'custom', customType: 'exosurface-composition-commit', timestamp: '2026-03-02T09:00:00.000Z', id: 'v0910002', parentId: journal().at(-1)?.id ?? null,
      data: { source: 'generic-observer', delta: { baseRevision: 1, revision: 2, messages: [...BOUND_V091, ...LABELS_V091] } } });
    writeFileSync(file(), readFileSync(file(), 'utf8').replace(/\n?$/, '\n') + stored + '\n');
    console.log('stored in A2UI v0.9.1, revision 2: page trip, its first tab titled by the Traveller input; page card, whose paragraph, checkbox, option and button labels follow its Traveller input');
    ownerProcess = await owner(f); host = bridge(f); await start(); console.log('Exosurface restarted; the conversation resumed');
    const first = await read(2), readOnly = first === boundRead('Ada', 'Three days in Lisbon.'), labels = await read(2, 'card') === labelsRead('Ada');
    const edited = await change({ edits: [page(PARAGRAPH_EDIT)], focus: 'trip' });
    console.log(`Exo edited only the paragraph: ${JSON.stringify(said(edited))}`);
    view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
    await until('page trip on screen', () => titleShows('Ada') && titleShows('Four days'));
    console.log('tab title on screen after the paragraph edit: "Ada"');
    await type('Grace');
    const after = await revision(), second = await read(after), follows = second === boundRead('Grace', 'Four days in Lisbon.');
    console.log(`Exo reads the title, the input it follows and the read-only limit: ${readOnly ? 'yes' : 'NO'}`);
    console.log(`Exo reads card's paragraph, checkbox, option and button labels with the input each follows, read-only: ${labels ? 'yes' : 'NO'}`);
    console.log(`after the paragraph edit, changing the input still changes the tab title (on screen and as read): ${follows ? 'yes' : 'NO'}`);
    // Exo rewrites the tabs with the first title written as its current value: refused, nothing committed.
    const refused = await change({ edits: [page({ ...LOSSY_TABS, lines: LOSSY_TABS.lines.replace('"Ada"', '"Grace"') })] }), error = said(refused);
    console.log(`Exo's rewrite replacing the followed title by its value; Exo received (error: ${String(refused.message?.isError)}):\n${error}`);
    const named = refused.message?.isError === true && error.includes('Page trip: tab "Grace" (tab 1 of block tabs) has a title that follows input who, a read-only relationship Exo cannot write.') && error.includes('nothing was changed');
    const same = await revision() === after && await read(after) === second;
    const noNew = await (async () => { const before = results('read_exosurface').length; host.send('primary', `read trip@${String(after + 1)}`); await until('the read of a version that does not exist', () => results('read_exosurface').length > before && turnEnded()); return results('read_exosurface').at(-1)?.message?.isError === true; })();
    const card = await change({ edits: [{ page: 'card', ref: 'greet', op: 'replace', lines: '- text [ref=greet]: Ada' }] }), cardError = said(card);
    console.log(`Exo's rewrite replacing card's followed paragraph by its value; Exo received (error: ${String(card.message?.isError)}):\n${cardError}`);
    const cardNamed = card.message?.isError === true && cardError.includes('Page card: text "Ada" (block greet) has text that follows input who, a read-only relationship Exo cannot write.') && await revision() === after;
    await type('Linus');
    console.log(`the error names the block and the relationship: ${named ? 'yes' : 'NO'}`);
    console.log(`card's paragraph rewrite is refused the same way, revision unchanged: ${cardNamed ? 'yes' : 'NO'}`);
    console.log(`the page and its version stay (revision ${String(after)}, the same page read, no version ${String(after + 1)}): ${same && noNew ? 'yes' : 'NO'}`);
    console.log('after the refusal the tab title still follows the input: yes');
    const ok = readOnly && labels && follows && named && cardNamed && same && noNew;
    console.log(ok ? 'protected-binding: ok' : 'protected-binding: FAILED');
    if (!ok) throw new Error('protected-binding failed');
  } finally {
    view?.unmount(); close();
    if (await stop()) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}

function control(value: Element | null | undefined) {
  if (value instanceof HTMLInputElement) return value;
  throw new Error('Expected the Traveller input');
}
