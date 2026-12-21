// #370 (spec model-routing: acceptance-compact-point, compact-agents): a stand-in model behind a named API provider
// (test/fake-model-http.ts) that reports whatever context usage the test sets, its point the one config/defaults.toml ships.
// Two stand-ins, each with a Pi catalog window above its point: Opus 5.5 on the Anthropic Messages wire (1,000,000-token
// window, so Pi alone compacts near 983,616) and GPT-6.3 Astra on the OpenAI Responses wire (272,000, near 255,616). On the
// primary surface and on a new bound surface, through the BB plugin, the owner and the real Pi CLI, the person sends three
// messages: the first reports usage under the point (above 111,616, where a 128,000 window would compact), the second over
// it but under where Pi alone would compact, the third continues. Shared by test/compaction-point.test.ts and
// demo/surfaces compaction-point.
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'smol-toml';
import { z } from 'zod';
import { mainModelHttp } from './fake-model-http.ts';
import { bridge, liveFixture, owner } from './mock-bb.ts';
import { settled } from './wait.ts';

/** The shipped points, read from the tracked defaults the product reads: the test asserts against the configuration. */
const POINTS = z.strictObject({ compaction: z.record(z.string(), z.number()) }).loose()
  .parse(parse(readFileSync(new URL('../../../config/defaults.toml', import.meta.url), 'utf8'))).compaction;
/** Each stand-in: its vendor/model key, the API its named provider speaks, and the usage it reports for each message
 *  (under the point, over it, then small after compaction). */
export const STAND_INS = [
  { key: 'anthropic/claude-opus-5-5', api: 'anthropic-messages', usage: { under: 300_000, over: 370_000, after: 2_000 } },
  { key: 'openai/gpt-6.3-astra', api: 'openai-responses', usage: { under: 230_000, over: 245_000, after: 2_000 } },
] as const;
export type StandIn = (typeof STAND_INS)[number];
export const pointOf = (s: StandIn) => POINTS[s.key];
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

/** Each stand-in in turn on one installation (legacy/primary reads its local config once per process): personal settings
 *  choose it as the main model behind the named provider Studio, then Exo starts, and the primary surface and a new one
 *  each get the three messages. */
export async function run(): Promise<{ stand: StandIn; runs: SurfaceRun[] }[]> {
  const f = await liveFixture(), studio = await mainModelHttp();
  // Pi keeps only the last message when it compacts (the fixture's messages are tiny); its trigger stays Pi's default.
  const agent = join(f.home, 'pi-config'); mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, keepRecentTokens: 1 } }));
  const text = (i: number) => JSON.stringify(studio.requests[i]?.body ?? '');
  const summaries = () => compactions(join(f.optchatHome, 'pi-sessions'));
  const results: { stand: StandIn; runs: SurfaceRun[] }[] = [];
  try {
    for (const stand of STAND_INS) {
      if (pointOf(stand) === undefined) throw new Error('config/defaults.toml ships no point for ' + stand.key);
      const model = stand.key.slice(stand.key.indexOf('/') + 1);
      writeFileSync(join(f.root, '.config/exo/exosurface.toml'), `[models.main]\nmodel = "${model}"\n[models.routes]\n"${model}" = ["Studio"]\n` +
        `[providers.Studio]\napi = "${stand.api}"\napi_key_env = "STUDIO"\nbase_url = "${studio.url}"\n`);
      const service: ChildProcess = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
      try {
        const runs: SurfaceRun[] = [];
        const surface = async (thread: string) => {
          const base = summaries(), compactionsAfter: number[] = [], replied: boolean[] = [];
          let continued = false;
          for (const step of ['under', 'over', 'after'] as const) {
            studio.state.inputTokens = stand.usage[step]; studio.state.reply = `Reply ${step} on ${thread} by ${model}`;
            const before = studio.requests.length;
            host.lines.length = 0;
            host.send(thread, `Message ${step} on ${thread} to ${model}`);
            await host.settled([thread], 60000);
            replied.push(host.turn(thread).replies.join(' ').includes(`Reply ${step} on ${thread} by ${model}`));
            // A compaction Pi starts as the turn ends reaches the model before the next message: wait until requests stop.
            await settled(async () => { const n = studio.requests.length; await new Promise(r => setTimeout(r, 1000)); return studio.requests.length === n; }, 30000);
            compactionsAfter.push(summaries() - base);
            if (step === 'after') {
              const last = studio.requests.slice(before).map((_, i) => text(before + i)).filter(t => !t.includes(SUMMARY)).at(-1) ?? '';
              continued = last.includes(COMPACTED) && last.includes(`Message after on ${thread} to ${model}`) && !last.includes(`Message under on ${thread} to ${model}`);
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
        results.push({ stand, runs });
      } finally {
        for (const c of [host.child, service]) c.kill('SIGTERM');
        const ended = (c: ChildProcess) => c.exitCode !== null || c.signalCode !== null;
        await settled(() => ended(host.child) && ended(service), 15000);
      }
    }
    return results;
  } finally {
    await Promise.all([studio.close(), f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  }
}
