// #370 (spec model-routing: acceptance-compact-point, compact-agents): a stand-in model behind a named API provider
// (test/fake-model-http.ts) that reports whatever context usage the test sets, its point the one config/defaults.toml ships
// for its vendor (#376). Two stand-ins, each with a Pi catalog window above that point: Sonnet 5.5 on the Anthropic Messages
// wire (1,000,000-token window, so Pi alone compacts near 983,616) and GPT-6.2 Sol on the OpenAI Responses wire (272,000,
// near 255,616). On the
// primary surface and on a new bound surface, through the BB plugin, the owner and the real Pi CLI, the person sends three
// messages: the first reports usage under the point (above 111,616, where a 128,000 window would compact), the second over
// it but under where Pi alone would compact, the third continues. Shared by test/compaction-point.test.ts and
// demo/surfaces compaction-point. #371 runs it with personal settings and a restart for each (Options.personal), or a
// stand-in with no point (UNLISTED): test/compaction-override.test.ts, test/compaction-unlisted.test.ts, demo/surfaces
// compaction-override and compaction-unlisted. #376 runs it with a model Pi does not list (RELEASE):
// test/compaction-release.test.ts, demo/surfaces model-release-compact.
import type { ChildProcess } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getBuiltinModels, getBuiltinProviders } from '@earendil-works/pi-ai/providers/all';
import { DEFAULT_COMPACTION_SETTINGS } from '@earendil-works/pi-coding-agent';
import { parse } from 'smol-toml';
import { z } from 'zod';
import { mainModelHttp } from './fake-model-http.ts';
import { bridge, liveFixture, owner } from './mock-bb.ts';
import { required } from './required.ts';
import { settled } from './wait.ts';

/** The shipped points by vendor, read from the tracked defaults the product reads. */
const POINTS = z.strictObject({ compaction: z.record(z.string(), z.number()) }).loose()
  .parse(parse(readFileSync(new URL('../../../config/defaults.toml', import.meta.url), 'utf8'))).compaction;
/** The usage a stand-in reports for each message: under the point, over it, then small after compaction. */
interface Usage { under: number; over: number; after: number }
/** Each stand-in: its vendor/model key, how personal settings write it (the key, or its bare ID), the API its named
 *  provider speaks, and its usage. */
export interface StandIn { key: string; bare?: true; api: 'anthropic-messages' | 'openai-responses'; usage: Usage }
const split = (key: string) => ({ vendor: key.slice(0, key.indexOf('/')), model: key.slice(key.indexOf('/') + 1) });
/** Listed models no shipped setting names, so only their vendor's point can apply; bare, as existing settings write them. */
export const STAND_INS: readonly StandIn[] = [
  { key: 'anthropic/claude-sonnet-5-5', bare: true, api: 'anthropic-messages', usage: { under: 300_000, over: 370_000, after: 2_000 } },
  { key: 'openai/gpt-6.2-sol', bare: true, api: 'openai-responses', usage: { under: 230_000, over: 245_000, after: 2_000 } },
];
export const pointOf = (s: StandIn) => POINTS[split(s.key).vendor];
const listed = (key: string) => getBuiltinProviders().filter(p => p === split(key).vendor).flatMap(p => getBuiltinModels(p)).find(m => m.id === split(key).model);
/** Where Pi alone compacts a catalog model on Exo's named API route: its window less Pi's default reserve. */
export const piPoint = (key: string) => required(listed(key), 'Pi catalog model ' + key).contextWindow - DEFAULT_COMPACTION_SETTINGS.reserveTokens;
/** #376: a release Pi's catalog does not list, of a vendor with a shipped point. Under: past 111,616, where the 128,000
 *  placeholder window would compact; over: past the vendor's point, under Pi's own (983,616 at the borrowed window). */
export const RELEASE: StandIn = { key: 'anthropic/claude-opus-5-6', api: 'anthropic-messages', usage: { under: 300_000, over: 370_000, after: 2_000 } };
/** #371: a listed stand-in whose vendor ships no point (Pi catalog window 1,000,000). Under: past every shipped point; over:
 *  past Pi's own point, under the window. */
const NO_POINT = 'minimax/MiniMax-M4';
export const UNLISTED: StandIn = { key: NO_POINT, api: 'anthropic-messages',
  usage: { under: Math.max(...Object.values(POINTS)) + 3_000, over: piPoint(NO_POINT) + 5_000, after: 2_000 } };
/** Personal [compaction] lines, and the usage the stand-in reports once the owner has restarted with them. */
export interface Personal { lines: string; usage: Usage }
/** #371, #376: the stand-in Opus with a personal point for its vendor, then with one for the model beside it. Each over passes
 *  its own point and not the shipped one; the model's under also passes the vendor's point, so only the override holds. */
export const PERSONAL = {
  stand: { key: 'anthropic/claude-opus-5-5', api: 'anthropic-messages', usage: { under: 150_000, over: 250_000, after: 2_000 } } satisfies StandIn,
  vendor: { lines: 'anthropic = 200000', usage: { under: 150_000, over: 250_000, after: 2_000 } } satisfies Personal,
  model: { lines: 'anthropic = 200000\n"anthropic/claude-opus-5-5" = 280000', usage: { under: 250_000, over: 300_000, after: 2_000 } } satisfies Personal,
};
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
  /** Exo's compaction diagnostics for the surface once it started: its feedback status (overview RPC), if any. */
  diagnostic: string | undefined;
  /** What Exo borrowed for a model Pi does not list (the exo-model feedback status), if anything. */
  borrowed: string | undefined;
  /** Every compaction point extension path the surface's Pi was launched with (-e). */
  extensions: string[];
  /** The Options.personal entry the owner had last restarted with before this surface's messages, if any. */
  personal: Personal | undefined;
}
export interface Options {
  /** The stand-ins to run, in turn; default STAND_INS. */
  stands?: readonly StandIn[];
  /** Personal points: after the primary surface's messages the owner restarts with each in turn written, and the primary
   *  gets the messages again; a new surface gets them after the last. */
  personal?: readonly Personal[];
}
const DIAGNOSTICS = 'exo-compaction';

/** Each stand-in in turn on one installation (legacy/primary reads its local config once per process): personal settings
 *  choose it as the main model behind the named provider Studio, then Exo starts, and the primary surface and a new one
 *  each get the three messages. */
export async function run(options: Options = {}): Promise<{ stand: StandIn; runs: SurfaceRun[] }[]> {
  const f = await liveFixture(), studio = await mainModelHttp();
  // Pi keeps only the last message when it compacts (the fixture's messages are tiny); its trigger stays Pi's default.
  const agent = join(f.home, 'pi-config'); mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, keepRecentTokens: 1 } }));
  const text = (i: number) => JSON.stringify(studio.requests[i]?.body ?? '');
  const summaries = () => compactions(join(f.optchatHome, 'pi-sessions'));
  const results: { stand: StandIn; runs: SurfaceRun[] }[] = [];
  try {
    for (const stand of options.stands ?? STAND_INS) {
      const { vendor, model } = split(stand.key);
      const settings = (own?: Personal) => { writeFileSync(join(f.root, '.config/exo/exosurface.toml'), `[models.main]\nmodel = "${stand.bare ? model : stand.key}"\n[models.routes]\n${vendor} = ["Studio"]\n` +
        `[providers.Studio]\napi = "${stand.api}"\napi_key_env = "STUDIO"\nbase_url = "${studio.url}"\n` + (own ? `[compaction]\n${own.lines}\n` : '')); };
      settings();
      let service: ChildProcess = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f), personal: Personal | undefined;
      try {
        const runs: SurfaceRun[] = [];
        const surface = async (thread: string) => {
          const base = summaries(), compactionsAfter: number[] = [], replied: boolean[] = [];
          let continued = false;
          const status = async (key: string) => (await f.rpc.overview(null)).threads.find(t => t.id === thread)?.feedback.statuses[key];
          const diagnostic = (await settled(async () => (await status(DIAGNOSTICS)) !== undefined, 5000)) ? await status(DIAGNOSTICS) : undefined;
          for (const step of ['under', 'over', 'after'] as const) {
            studio.state.inputTokens = (personal?.usage ?? stand.usage)[step]; studio.state.reply = `Reply ${step} on ${thread} by ${model}`;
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
          runs.push({ surface: thread, compactionsAfter, continued, replied, diagnostic, borrowed: await status('exo-model'), extensions: required(f.piRuns().at(-1), 'the surface\'s Pi').compactionPoints, personal });
        };
        const started = await host.start('primary'); if (started.error) throw new Error(started.error.message);
        await surface('primary');
        for (const own of options.personal ?? []) {
          // The owner's restart reads the personal settings anew: the same primary surface, then a new one.
          for (const c of [host.child, service]) { c.kill('SIGTERM'); await settled(() => c.exitCode !== null || c.signalCode !== null, 15000); }
          settings(own);
          service = await owner(f, { STUDIO: 'fixture-key' }); host = bridge(f); personal = own;
          const resumed = await host.start('primary'); if (resumed.error) throw new Error(resumed.error.message);
          await surface('primary');
        }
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
