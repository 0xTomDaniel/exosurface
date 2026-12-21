// #370 (spec model-routing: acceptance-compact-point, compact-agents): a stand-in for Opus 5.5 behind a named API provider
// (test/fake-model-http.ts, Anthropic Messages wire) that reports whatever context usage the test sets. Its Pi catalog window
// is 1,000,000 tokens, so Pi alone would compact near 983,616; the shipped point in config/defaults.toml is 367,000. On the
// primary surface and on a new bound surface, through the BB plugin, the owner and the real Pi CLI, the person sends three
// messages: the first reports usage under the point, the second over it, the third continues. Shared by
// test/compaction-point.test.ts and demo/surfaces compaction-point.
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { z } from 'zod';
import { mainModelHttp } from './fake-model-http.ts';
import { bridge, liveFixture, owner } from './mock-bb.ts';
import { settled } from './wait.ts';

const MODEL = 'claude-opus-5-5';
/** The shipped point, read from the tracked defaults the product reads: the test asserts against the configuration. */
export const POINT = z.strictObject({ compaction: z.record(z.string(), z.number()) }).loose()
  .parse(parse(readFileSync(new URL('../../../config/defaults.toml', import.meta.url), 'utf8'))).compaction['anthropic/' + MODEL];
/** Usage the stand-in reports for each message: under the point, over it, then small after compaction. */
export const USAGE = { under: 300_000, over: 370_000, after: 2_000 } as const;
const SUMMARY = 'context summarization assistant', COMPACTED = 'The conversation history before this point was compacted';
/** Compaction entries Pi wrote to every session under the fixture's Pi session folder. */
const compactions = (dir: string) => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(n => n.endsWith('.jsonl'))
  .flatMap(n => readFileSync(join(dir, n), 'utf8').split('\n')).filter(l => l.startsWith('{') && z.object({ type: z.string() }).loose().parse(JSON.parse(l)).type === 'compaction').length;

export interface SurfaceRun {
  surface: string;
  /** For each of the three messages: the compactions in the surface's Pi session once that message's turn ended. */
  compactionsAfter: number[];
  /** Whether the third message reached the model in the same history, behind Pi's summary of the first two. */
  continued: boolean;
  /** Whether each message got its reply on the same surface. */
  replied: boolean[];
}

export async function run(): Promise<SurfaceRun[]> {
  if (POINT === undefined) throw new Error('config/defaults.toml ships no point for anthropic/' + MODEL);
  const f = await liveFixture(), studio = await mainModelHttp();
  // Pi keeps only the last message when it compacts (the fixture's messages are tiny); its trigger stays Pi's default.
  const agent = join(f.home, 'pi-config'); mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, keepRecentTokens: 1 } }));
  writeFileSync(join(f.root, '.config/exo/exosurface.toml'), `[models.routes]\n"${MODEL}" = ["Studio"]\n` +
    `[providers.Studio]\napi = "anthropic-messages"\napi_key_env = "STUDIO"\nbase_url = "${studio.url}"\n`);
  const service: ChildProcess = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
  const text = (i: number) => JSON.stringify(studio.requests[i]?.body ?? '');
  const summaries = () => compactions(join(f.optchatHome, 'pi-sessions'));
  try {
    const runs: SurfaceRun[] = [];
    const surface = async (thread: string) => {
      const base = summaries(), compactionsAfter: number[] = [], replied: boolean[] = [];
      let continued = false;
      for (const [step, tokens] of [['under', USAGE.under], ['over', USAGE.over], ['after', USAGE.after]] as const) {
        studio.state.inputTokens = tokens; studio.state.reply = `Reply ${step} on ${thread}`;
        const before = studio.requests.length;
        host.lines.length = 0;
        host.send(thread, `Message ${step} on ${thread}`);
        await host.settled([thread], 60000);
        replied.push(host.turn(thread).replies.join(' ').includes(`Reply ${step} on ${thread}`));
        // A compaction Pi starts as the turn ends reaches the model before the next message: wait until requests stop.
        await settled(async () => { const n = studio.requests.length; await new Promise(r => setTimeout(r, 1000)); return studio.requests.length === n; }, 30000);
        compactionsAfter.push(summaries() - base);
        if (step === 'after') {
          const last = studio.requests.slice(before).map((_, i) => text(before + i)).filter(t => !t.includes(SUMMARY)).at(-1) ?? '';
          continued = last.includes(COMPACTED) && last.includes(`Message after on ${thread}`);
        }
      }
      runs.push({ surface: thread, compactionsAfter, continued, replied });
    };
    const started = await host.start('primary'); if (started.error) throw new Error(started.error.message);
    await surface('primary');
    const fresh = (await f.rpc.thread_new(null)).threadId;
    if (!(await host.start(fresh, [{ type: 'text', text: f.spawns.at(-1)?.prompt }])).result) throw new Error('New surface did not start');
    if (!(await settled(() => host.deltas(fresh).some(d => d.kind === 'turn.boundary'), 30000))) throw new Error('New surface first turn did not end');
    await surface(fresh);
    return runs;
  } finally {
    for (const c of [host.child, service]) c.kill('SIGTERM');
    const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
    await settled(() => ended(host.child) && ended(service), 15000);
    await Promise.all([studio.close(), f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  }
}
