// #375 (spec model-routing: acceptance-release, unlisted): one installation whose provider lists are written per vendor.
// Between restarts only the models.main.model line changes, to releases Pi's catalog does not list: on a named API
// (Studio, Anthropic Messages) and on Pi's own openai provider with its existing login (Travel), each first in its
// vendor's list. Prints the line, what the stand-in server received, the serving provider and the borrowed-capabilities line.
import assert from 'node:assert/strict';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { mainModelHttp } from '../test/fake-model-http.ts';
import { bridge, liveFixture, owner } from '../test/mock-bb.ts';
import { settled } from '../test/wait.ts';

const THINKING = 'low';
const effort = z.object({ effort: z.string() });
/** The thinking level a request carries: a managed-effort model's closing entry, else its request-level field. */
const managed = z.union([
  z.object({ role: z.literal('system'), output_config: effort }).transform(v => v.output_config.effort),
  z.object({ type: z.literal('configuration_update'), reasoning: effort }).transform(v => v.reasoning.effort),
]);
const received = z.object({ model: z.string(), messages: z.array(z.unknown()).optional(), input: z.array(z.unknown()).optional(),
  output_config: effort.optional(), reasoning: effort.optional() }).transform(body => ({ model: body.model,
  text: JSON.stringify(body.messages ?? body.input),
  thinking: managed.safeParse((body.messages ?? body.input)?.at(-1)).data ?? body.output_config?.effort ?? body.reasoning?.effort }));

interface Release { line: string; id: string; provider: 'Studio' | 'Travel'; closest?: string; lists?: string }
const RELEASES: readonly Release[] = [
  // A bare listed ID, as existing settings write it: its vendor's list applies.
  { line: 'claude-opus-5-5', id: 'claude-opus-5-5', provider: 'Studio' },
  // The same generation, then a new one, on each kind of provider.
  { line: 'anthropic/claude-opus-5-6', id: 'claude-opus-5-6', provider: 'Studio', closest: 'claude-opus-5-5' },
  { line: 'anthropic/claude-opus-6', id: 'claude-opus-6', provider: 'Studio', closest: 'claude-opus-5-5' },
  { line: 'openai/gpt-6.4-nova', id: 'gpt-6.4-nova', provider: 'Travel', closest: 'gpt-6.3-astra' },
  { line: 'openai/gpt-7', id: 'gpt-7', provider: 'Travel', closest: 'gpt-6.3-astra' },
  // An older generation: a dated ID (claude-opus-4-5-20251101) is no newer than claude-opus-4-8.
  { line: 'anthropic/claude-opus-4-9', id: 'claude-opus-4-9', provider: 'Studio', closest: 'claude-opus-4-8' },
  // The model's own list overrides its vendor's.
  { line: 'anthropic/claude-opus-5-6', id: 'claude-opus-5-6', provider: 'Studio', closest: 'claude-opus-5-5',
    lists: 'anthropic = ["Spare"]\n"anthropic/claude-opus-5-6" = ["Studio"]' },
];

export async function modelRelease() {
  const f = await liveFixture(), studio = await mainModelHttp(), spare = await mainModelHttp();
  const at = { Studio: studio, Travel: f.model };
  studio.state.reply = 'Studio answer'; f.model.state.reply = 'Travel answer';
  // Past where a 128,000 window would compact, under every vendor's shipped point.
  studio.state.inputTokens = 150_000; f.model.state.inputTokens = 150_000;
  // Pi keeps only the last message when it compacts, so these tiny messages would show a compaction.
  const agent = join(f.home, 'pi-config'); mkdirSync(agent, { recursive: true });
  writeFileSync(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, keepRecentTokens: 1 } }));
  const named = (name: string, url: string) => `[providers.${name}]\napi = "anthropic-messages"\napi_key_env = "STUDIO"\nbase_url = "${url}"\n`;
  try {
    for (const { line, id, provider, closest, lists } of RELEASES) {
      const changed = `model = "${line}"`;
      writeFileSync(join(f.root, '.config/exo/exosurface.toml'), `[models.main]\n${changed}\nthinking = "${THINKING}"\n[models.routes]\n` +
        (lists ?? 'anthropic = ["Studio", "Spare"]\nopenai = ["Travel"]') + '\n' +
        named('Studio', studio.url) + named('Spare', spare.url) + '[providers.Travel]\npi_provider = "openai"\n');
      const service = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
      try {
        const started = await host.start('primary');
        assert.equal(started.error, undefined);
        const before = { Studio: studio.requests.length, Travel: f.model.requests.length };
        for (const prompt of ['first on ' + id, 'second on ' + id]) {
          host.lines.length = 0;
          host.send('primary', prompt);
          await host.settled(['primary']);
          const replies = host.turn('primary').replies.join(' ');
          const statuses: Partial<Record<string, string>> = (await f.rpc.overview(null)).threads.find(t => t.id === 'primary')?.feedback.statuses ?? {};
          assert.ok(replies.includes(provider + ' answer'), line + ': ' + replies + ' ' + JSON.stringify(statuses));
          assert.equal(statuses['exo-provider'], provider, line);
          assert.equal(statuses['exo-model'], closest && `Pi does not list ${id} for ${provider === 'Studio' && !lists ? 'Studio, Spare' : provider}; using the capabilities of ${closest}`, line);
          if (prompt.startsWith('first')) console.log(`${changed}\n  diagnostics: provider ${provider}${statuses['exo-model'] ? '\n  diagnostics: ' + statuses['exo-model'] : ''}`);
        }
        const other = provider === 'Studio' ? 'Travel' : 'Studio';
        assert.equal(at[other].requests.length, before[other], line + ': only the first provider is asked');
        // A compaction starts as the turn ends: wait until requests stop, then none may be Pi's summarization.
        await settled(async () => { const n = at[provider].requests.length; await new Promise(r => setTimeout(r, 500)); return at[provider].requests.length === n; }, 15000);
        assert.doesNotMatch(JSON.stringify(at[provider].requests.slice(before[provider])),
          /context summarization assistant|compacted into the following summary/, line + ': compacted at a placeholder window');
        const requests = at[provider].requests.slice(before[provider]).map(r => received.parse(r.body));
        assert.ok(requests.length >= 2 && requests.at(-1)?.text.includes('second on ' + id));
        for (const r of requests) assert.deepEqual([r.model, r.thinking], [id, THINKING], line);
        console.log(`  received by ${provider}: ${String(requests.length)} requests, model ${id}, thinking ${THINKING}, none compacted at 150,000 tokens`);
      } finally {
        for (const child of [host.child, service]) {
          child.kill('SIGTERM');
          assert.ok(await settled(() => child.exitCode !== null || child.signalCode !== null, 15000));
        }
      }
    }
    assert.equal(spare.requests.length, 0);
    console.log('model-release: ok');
  } finally {
    await Promise.all([studio.close(), spare.close(), f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  }
}
