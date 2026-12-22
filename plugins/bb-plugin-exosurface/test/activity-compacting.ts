// #372 (spec pages-and-activity E9, acceptance-live-activity-compacting): the Exo block's activity line while Pi compacts the
// surface's working context, for both triggers. A stand-in for Opus 5.5 behind a named API provider (test/fake-model-http.ts,
// Anthropic Messages wire) reports the context usage the run sets; through the rendered app (test/app-render.ts), server.ts,
// host.ts, the release owner and the real Pi CLI (test/mock-bb.ts), the person sends two messages from the input:
// - past Exo's compaction point (src/compaction-point.ts: 370,000 of a shipped 367,000): Exo replies, then Pi compacts as the
//   turn ends;
// - past Pi's own trigger (990,000 of a 1,000,000 window, over Pi's 983,616): Exo reads a note, then Pi compacts before its next
//   model call, then Exo answers.
// Pi's summary request is held until the compacting line is on screen, and the answer after it until the step line is back,
// so no line is missed under load. Shared by test/live-activity-compacting.test.ts and demo/surfaces activity-compacting.
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mainModelHttp } from './fake-model-http.ts';
import { bridge, liveFixture, owner } from './mock-bb.ts';
import { exoReply, renderedApp } from './app-render.ts';
import { reapOnExit } from './reap.ts';
import { required } from './required.ts';
import { settled, waiter } from './wait.ts';

const MODEL = 'claude-opus-5-5', SUMMARY = 'context summarization assistant';
/** Usage the stand-in reports: past Exo's shipped point, past Pi's own trigger for a 1,000,000 window, and after compaction. */
export const USAGE = { exoPoint: 370_000, piOwn: 990_000, after: 2_000 } as const;

interface CompactingTurn {
  /** Each activity line the rendered Exo block showed, in order, from the send until the turn and any compaction ended. */
  lines: string[];
  /** The Exo block's text once everything ended, and whether it still showed an activity line. */
  after: string; lineAfter: boolean;
}
export interface CompactingRun { exoPoint: CompactingTurn; piOwn: CompactingTurn }

export async function run(log: (line: string) => void = () => { /* quiet */ }): Promise<CompactingRun> {
  const f = await liveFixture(), studio = await mainModelHttp();
  // Pi keeps only the last message when it compacts (the fixture's messages are tiny); its trigger stays Pi's default.
  const agent = join(f.home, 'pi-config'); mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, keepRecentTokens: 1 } }));
  writeFileSync(join(f.root, '.config/exo/exosurface.toml'), `[models.main]\nmodel = "${MODEL}"\n[models.routes]\n"${MODEL}" = ["Studio"]\n` +
    `[providers.Studio]\napi = "anthropic-messages"\napi_key_env = "STUDIO"\nbase_url = "${studio.url}"\n`);
  writeFileSync(join(f.vault, 'garden.md'), '# The garden\n');
  const service: ChildProcess = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
  f.provider.deliver = (threadId, text) => { host.send(threadId, text); };
  const { kit, app, close } = await renderedApp(), { fireEvent } = kit.testing;
  const view = kit.renderSlot(required(app.navPanels.find(p => p.path === 'surface'), 'the surface panel'), { subPath: '' }, { rpc: f.rpc });
  const reply = () => exoReply(view.container), status = () => reply()?.querySelector('[role="status"]') ?? null;
  const input = () => view.container.querySelector<HTMLTextAreaElement>('form[aria-label="Message Exo"] textarea');
  const until = waiter(() => `Exo block: ${JSON.stringify(reply()?.textContent)}`);
  const summaries = () => studio.requests.filter(r => JSON.stringify(r.body).includes(SUMMARY)).length;
  const t0 = Date.now(), at = () => `${String(Date.now() - t0).padStart(6)}ms`;
  try {
    const started = await host.start('primary'); if (started.error) throw new Error(started.error.message);
    /** Sends `text` from the input, then samples the activity line on screen every 25 ms; `step` acts on each new line and
     *  says whether everything the turn does has ended. */
    const turn = async (text: string, step: (line: string | undefined) => boolean): Promise<CompactingTurn> => {
      await until('the input to take a message', () => !!input() && !required(input(), 'the input').disabled);
      fireEvent.change(required(input(), 'the input'), { target: { value: text } });
      fireEvent.click(view.getByRole('button', { name: 'Send' }));
      log(`${at()}  sent: ${JSON.stringify(text)}`);
      const lines: string[] = [];
      let shown: string | undefined, done = false;
      for (const end = Date.now() + 90000; !done;) {
        if (Date.now() > end) throw new Error(`the turn did not end on screen; lines seen: ${JSON.stringify(lines)}; model requests ${String(studio.requests.length)}, summaries ${String(summaries())}`);
        const now = status()?.textContent ?? undefined;
        if (now !== shown) {
          shown = now; log(`${at()}  Exo block: ${JSON.stringify(reply()?.textContent ?? '')}${now === undefined ? '' : ' (activity line)'}`);
          if (now !== undefined) lines.push(now);
        }
        done = step(now);
        await new Promise(r => setTimeout(r, 25));
      }
      const after = reply()?.textContent ?? '', lineAfter = status() !== null;
      log(`${at()}  ended: Exo block ${JSON.stringify(after)}; activity line: ${lineAfter ? 'STILL SHOWN' : 'none'}`);
      return { lines, after, lineAfter };
    };
    // Past Exo's point: the reply, then Pi's summary held until the compacting line shows; done once that line is gone.
    const isSummary = (body: unknown) => JSON.stringify(body).includes(SUMMARY);
    studio.state.inputTokens = USAGE.exoPoint; studio.state.reply = 'Reply past the point'; studio.state.hold = isSummary;
    let released = false;
    const exoPoint = await turn('Tell me about the garden', line => {
      if (!released && summaries() > 0 && line !== undefined && line !== 'Reading your message') { released = true; studio.state.inputTokens = USAGE.after; studio.release(); }
      return released && line === undefined && !!reply()?.textContent;
    });
    // Settle Exo's compaction before the next send: no request in flight for a second.
    await settled(async () => { const n = studio.requests.length; await new Promise(r => setTimeout(r, 1000)); return studio.requests.length === n; }, 30000);
    // Past Pi's own trigger: a read, Pi's summary held until the compacting line shows, the answer held until the read's line is
    // back; done once the turn has ended.
    const base = summaries();
    studio.state.inputTokens = USAGE.piOwn; studio.state.toolUse = { name: 'read', input: { path: 'garden.md' } }; studio.state.reply = 'Reply after the read';
    studio.state.hold = isSummary;
    let phase: 'reading' | 'compacting' | 'answered' = 'reading';
    const piOwn = await turn('Read the garden note', line => {
      if (phase === 'reading' && summaries() > base && line !== undefined && line !== 'Reading your message' && line !== 'Reading the garden note') {
        // Pi may ask for more than one summary per compaction: hold only the answer after it.
        phase = 'compacting'; studio.state.inputTokens = USAGE.after; studio.release(); studio.state.hold = body => !isSummary(body);
      } else if (phase === 'compacting' && line === 'Reading the garden note') { phase = 'answered'; studio.release(); }
      return phase === 'answered' && line === undefined && !!reply()?.textContent;
    });
    return { exoPoint, piOwn };
  } finally {
    view.unmount(); close();
    const pis = f.piRuns().map(r => r.pid); for (const pid of pis) reapOnExit(pid);
    for (const c of [host.child, service]) c.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return !(e instanceof Error && 'code' in e && e.code === 'ESRCH'); } };
    await settled(() => ended(host.child) && ended(service) && !pis.some(alive), 15000);
    await Promise.all([studio.close(), f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  }
}
