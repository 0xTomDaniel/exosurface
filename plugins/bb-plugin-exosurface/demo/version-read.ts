// #343 (spec page-messages, acceptance-read-earlier-version, -read-edited-version, -version-identity): demo/surfaces
// version-read. Through the plugin (real server.ts, host.ts bridge, release owner and Pi; BB and the model faked at the
// boundary by test/mock-bb.ts): Exo draws page trip; with Exosurface stopped, two later versions of it stored in A2UI v0.9.1
// are added to its session journal (test/version-history.ts); after a restart Exo draws page garden and edits it twice, and
// edits trip twice. Exo then reads trip's v0.9.1 version 3 and the version garden's first edit made, by identity (page ref,
// revision), edits trip again, Exosurface restarts, and Exo reads trip's version 3 again. Prints what Exo received each time
// and the page on screen before and after the reads.
import { type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';
import { liveFixture, owner, bridge } from '../test/mock-bb.ts';
import { renderedApp } from '../test/app-render.ts';
import { waiter, settled } from '../test/wait.ts';
import { reapOnExit } from '../test/reap.ts';
import { required } from '../test/required.ts';
import { GARDEN, GARDEN_AFTER_FIRST_EDIT, GARDEN_EDITS, STORED_V091, TRIP, TRIP_AT_3 } from '../test/version-history.ts';

// Pi journal entries this demo reads: every entry's id; a tool result's name and text; an assistant message's end.
const entry = z.object({ id: z.string().optional(), type: z.string(), message: z.object({ role: z.string(), toolName: z.string().optional(), stopReason: z.string().optional(), isError: z.boolean().optional(),
  content: z.union([z.string(), z.array(z.object({ type: z.string(), text: z.string().optional() }))]).optional() }).optional() });
const run = z.array(z.object({ profile: z.string(), sessionFile: z.string(), pid: z.number() }));

export async function versionRead() {
  const f = await liveFixture();
  let ownerProcess = await owner(f), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp();
  let view: ReturnType<typeof kit.renderSlot> | undefined;
  const runs = () => run.parse(f.piRuns()).filter(r => r.profile === f.setup.profile);
  const file = () => required(runs().at(-1), 'Expected the primary Pi run').sessionFile;
  const journal = () => existsSync(file()) ? readFileSync(file(), 'utf8').trim().split('\n').map(l => entry.parse(JSON.parse(l))) : [];
  const said = (e: z.infer<typeof entry>) => typeof e.message?.content === 'string' ? e.message.content : (e.message?.content ?? []).map(c => c.text ?? '').join('');
  const reads = () => journal().filter(e => e.message?.role === 'toolResult' && e.message.toolName === 'read_exosurface').map(said);
  const until = waiter(() => `journal tail ${JSON.stringify(journal().slice(-2)).slice(0, 600)}`);
  const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
  const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
  const stop = async () => {
    const pids = f.piRuns().map(r => r.pid); for (const pid of pids) reapOnExit(pid);
    for (const child of [host.child, ownerProcess]) child.kill('SIGTERM');
    return settled(() => ended(host.child) && ended(ownerProcess) && !pids.some(alive), 15000);
  };
  let provider: string | undefined;
  const start = async () => { const s = await host.start('primary', undefined, provider); if (s.error) throw new Error(s.error.message); provider = s.result?.providerThreadId; };
  const restart = async () => { if (!(await stop())) throw new Error('Exosurface did not stop'); ownerProcess = await owner(f); host = bridge(f); await start(); console.log('Exosurface restarted; the conversation resumed'); };
  /** Exo's change through update_exosurface at the surface's revision; resolves once it is committed as the next one. */
  const change = async (args: object) => {
    const revision = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision, wanted = `Surface revision ${String(revision + 1)}:`;
    host.send('primary', `call: ${JSON.stringify({ baseRevision: revision, ...args })}`);
    await until(wanted, () => journal().some(e => e.message?.role === 'toolResult' && said(e).startsWith(wanted)) && journal().at(-1)?.message?.role === 'assistant');
    console.log(`${wanted} ${JSON.stringify(said(required([...journal()].reverse().find(e => said(e).startsWith(wanted)), 'Expected the result')).slice(wanted.length).trim())}`);
  };
  /** Exo reads a version by its identity; resolves to exactly what Exo received. */
  const read = async (page: string, version: number) => {
    const before = reads().length;
    host.send('primary', `read ${page}@${String(version)}`);
    await until(`Exo's read of ${page}@${String(version)}`, () => reads().length > before && journal().at(-1)?.message?.stopReason === 'stop');
    const got = required(reads().at(-1), 'Expected the read'), body = got.slice(got.indexOf('\n') + 1);
    console.log(`Exo read ${page} version ${String(version)} and received:\n${got}`);
    return body;
  };
  const panel = () => required(view, 'Expected the panel').container.querySelector('.exo-stage section[data-surface]');
  const onScreen = () => `${panel()?.getAttribute('data-surface') ?? 'none'}: ${JSON.stringify(panel()?.textContent ?? '')}`;
  try {
    await start();
    await change({ snapshot: TRIP });
    // With Exosurface stopped, two later versions of trip stored in A2UI v0.9.1 join its session journal (the fixture).
    if (!(await stop())) throw new Error('Exosurface did not stop');
    let parent = journal().at(-1)?.id ?? null;
    const stored = STORED_V091.map((e, i) => { const line = JSON.stringify({ ...e, id: `v091000${String(i + 2)}`, parentId: parent }); parent = `v091000${String(i + 2)}`; return line; });
    writeFileSync(file(), readFileSync(file(), 'utf8').replace(/\n?$/, '\n') + stored.join('\n') + '\n');
    console.log('stored in A2UI v0.9.1: trip versions 2 (Exo\'s redraw) and 3 (the person\'s edit)');
    ownerProcess = await owner(f); host = bridge(f); await start(); console.log('Exosurface restarted; the conversation resumed');
    // Exo's first turn after the restart also hears of the person's stored edit (the pages extension's note).
    await read('trip', 2);
    await change({ snapshot: GARDEN });
    for (const e of GARDEN_EDITS) await change({ edits: [e] });
    await change({ edits: [{ page: 'trip', ref: 'intro', op: 'replace', lines: '- text [ref=intro]: Four days in **Lisbon** and **Porto**.' }], focus: 'trip' });
    await change({ edits: [{ page: 'trip', ref: 'budget', op: 'remove' }] });
    view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'Expected the surface panel'), { subPath: '' }, { rpc: f.rpc });
    // The page on stage with the last turn's closing words (the scripted model echoes its call) settled under its title.
    await until('the page on screen', () => panel()?.getAttribute('data-surface') === 'trip' && (panel()?.textContent ?? '').includes('Porto') && (panel()?.textContent ?? '').includes('"op":"remove"'));
    const screenBefore = onScreen(), revisionBefore = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
    console.log(`on screen before the reads (revision ${String(revisionBefore)}) ${screenBefore}`);
    const earlier = await read('trip', 3), edited = await read('garden', 5);
    const ok1 = earlier === TRIP_AT_3 && !earlier.includes('Porto'), ok2 = edited === GARDEN_AFTER_FIRST_EDIT;
    await settled(() => false, 500);
    // Only what the versions read hold and the current pages do not: the earlier intro and the removed meter.
    const whole = required(view, 'Expected the panel').container.textContent, shown = ['Three days', 'Budget', '€900'].filter(t => whole.includes(t));
    const screenAfter = onScreen(), revisionAfter = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision;
    const unseen = panel()?.getAttribute('data-surface') === screenBefore.split(':')[0] && revisionAfter === revisionBefore && !shown.length;
    console.log(`on screen after the reads (revision ${String(revisionAfter)}) ${screenAfter}; anywhere in the Exo tab from the versions read: ${JSON.stringify(shown)}`);
    console.log(`earlier v0.9.1 version 3, complete with its blocks, labels and values, none of the later edits: ${ok1 ? 'yes' : 'NO'}`);
    console.log(`version garden's first edit made, the complete page, not the edit: ${ok2 ? 'yes' : 'NO'}`);
    console.log(`no screen shows the versions read (same page on stage, same revision, none of their content in the Exo tab): ${unseen ? 'yes' : 'NO'}`);
    await change({ edits: [{ page: 'trip', ref: 'who', op: 'replace', lines: '- textbox "Traveller" [ref=who]: Grace' }] });
    view.unmount(); view = undefined;
    await restart();
    const again = await read('trip', 3), ok3 = again === earlier;
    console.log(`trip version 3 after the edit and the restart, the same complete page as the first time: ${ok3 ? 'yes' : 'NO'}`);
    const kept = stored.every(l => readFileSync(file(), 'utf8').split('\n').includes(l));
    console.log(`the v0.9.1 journal entries stay exactly as stored: ${kept ? 'yes' : 'NO'}`);
    // Director ruling on M9: every committed change is a version, even one that reads the same; other pages keep theirs.
    await change({ edits: [{ page: 'trip', ref: 'who', op: 'replace', lines: '- textbox "Traveller" [ref=who]: Grace' }] });
    const at9 = await read('trip', 9), at10 = await read('trip', 10), garden = await read('garden', 10);
    const ok4 = at9 === at10 && at9.includes('Grace') && garden === 'No version 10 of page garden; its versions: 4, 5, 6';
    console.log(`an equal-looking committed change is its own version (trip 9 and 10 both read, the same page), garden keeps its versions 4, 5, 6: ${ok4 ? 'yes' : 'NO'}`);
    // An oversized change is refused whole: the surface stays at its revision and every version reads as before.
    const refusedBefore = journal().filter(e => e.message?.toolName === 'update_exosurface' && e.message.isError === true).length;
    host.send('primary', `call: ${JSON.stringify({ baseRevision: 10, snapshot: `- region "Big" [ref=big]:\n  - text [ref=a]: ${'x'.repeat(41000)}` })}`);
    await until('the oversized change refused', () => journal().filter(e => e.message?.toolName === 'update_exosurface' && e.message.isError === true).length > refusedBefore && [...journal()].reverse().find(e => e.message)?.message?.role === 'assistant');
    const revisionRefused = (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision, stillAt3 = await read('trip', 3);
    const ok5 = revisionRefused === 10 && stillAt3 === earlier;
    console.log(`an oversized change refused, the surface still at revision ${String(revisionRefused)}, trip version 3 reads as before: ${ok5 ? 'yes' : 'NO'}`);
    // The explicit clear wins: no version before it reads, after Exo draws trip again and after a restart.
    host.send('primary', '/workspace-clear');
    await until('the surface cleared', async () => (await f.rpc.workspace({ deployment: 'main', cursor: null })).revision === 11);
    console.log('surface cleared (workspace-clear) at revision 11');
    await change({ snapshot: TRIP });
    const cleared = 'No version 3 of page trip; its versions: 12', afterClear = await read('trip', 3);
    await restart();
    const afterClearRestart = await read('trip', 3), ok6 = afterClear === cleared && afterClearRestart === cleared;
    console.log(`after the clear and a new draw of trip, and again after a restart, trip version 3 no longer reads: ${ok6 ? 'yes' : 'NO'}`);
    const ok = ok1 && ok2 && ok3 && unseen && kept && ok4 && ok5 && ok6;
    console.log(ok ? 'version-read: ok' : 'version-read: FAILED');
    if (!ok) throw new Error('version-read failed');
  } finally {
    view?.unmount(); close();
    if (await stop()) rmSync(f.root, { recursive: true, force: true });
    else { console.error(`fixture processes still running; fixture kept at ${f.root}`); process.exitCode = 1; }
  }
}
