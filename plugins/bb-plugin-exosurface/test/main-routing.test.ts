import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { fakeModelHttp } from './fake-model-http.ts';
import { PiRpc } from '../legacy/primary/src/pi-rpc.ts';
import { resolveMain } from '../legacy/primary/src/main-settings.ts';
import { settled } from './wait.ts';

void test('Pi RPC: named API to Pi login on 429, recovery, refusal, partial and exhaustion', async t => {
  const home = mkdtempSync(join(tmpdir(), 'exo-route-pi-'));
  const studio = await fakeModelHttp(), travel = await fakeModelHttp();
  const model = 'gpt-6.3-astra';
  const main = resolveMain('[models.main]\nmodel="gpt-6.3-astra"\nthinking="medium"',
    '[models.routes]\n"gpt-6.3-astra"=["Missing","Studio","Travel account"]\n' +
    '[providers.Missing]\napi="openai-responses"\napi_key_env="ABSENT"\nbase_url="' + travel.url + '"\n' +
    '[providers.Studio]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + studio.url + '"\n' +
    '[providers."Travel account"]\npi_provider="fixture-login"');
  const fixture = join(home,'login.mjs');
  writeFileSync(fixture,     'export default pi => pi.registerProvider("fixture-login", {api:"openai-responses",baseUrl:"' + travel.url + '",' +
    'oauth:{name:"Fixture",login(){throw Error()},refreshToken(){throw Error()},getApiKey(c){return c.access}},' +
    'models:[{id:"gpt-6.3-astra",name:"Fixture",reasoning:true,input:["text"],contextWindow:128000,maxTokens:8192,' +
    'cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]})');
  writeFileSync(join(home,'auth.json'), JSON.stringify({ 'fixture-login': { type: 'oauth', access: 'fake-access', refresh: 'fake-refresh', expires: Date.now()+600000 } }));
  const path = (name: string) => fileURLToPath(new URL('../'+name, import.meta.url));
  const events: unknown[] = [];
  const pi = new PiRpc(path('node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js'),
    ['--offline','--no-extensions','--no-tools','--no-mcp','--no-context-files','--no-skills','--no-prompt-templates',
      '-e',fixture,'-e',path('dist/live.js'),'--provider','exo-main','--model',model,'--thinking','medium'], home,
    { HOME: home, PATH: process.env['PATH'], PI_CODING_AGENT_DIR: home, EXO_MAIN_ROUTE: JSON.stringify(main), STUDIO: 'fake-key' },
    (event: unknown) => events.push(event), () => { /* RPC loss fails outstanding commands. */ });
  t.after(async () => {
    await pi.close(); await studio.close(); await travel.close(); rmSync(home, { recursive: true, force: true });
  });
  const state = z.object({ model: z.object({ id: z.string(), provider: z.string() }), thinkingLevel: z.string() });
  const end = z.object({ type: z.literal('agent_settled') });
  const assistant = z.object({ type: z.literal('message_end'), message: z.object({ role: z.literal('assistant'), stopReason: z.string(), errorMessage: z.string().optional() }) });
  async function turn(message: string, counts: number[], expected: RegExp) {
    events.length = 0;
    assert.deepEqual(state.parse(await pi.send('get_state')), { model: { provider: 'exo-main', id: model }, thinkingLevel: 'medium' });
    await pi.send('prompt', { message });
    assert.ok(await settled(() => events.some(e => end.safeParse(e).success), 15000, 20));
    const replies = events.flatMap(e => assistant.safeParse(e).data?.message ?? []);
    assert.equal(replies.length, 1, JSON.stringify(replies));
    const diagnostics = JSON.stringify(events.filter(e => z.object({ type: z.literal('extension_ui_request') }).safeParse(e).success));
    const result = replies[0]?.errorMessage ?? diagnostics;
    assert.doesNotMatch(result, /secret-marker|fake-access|fake-key/);
    assert.match(result, expected);
    assert.deepEqual([studio.requests.length, travel.requests.length], counts);
    for (const request of [...studio.requests,...travel.requests]) {
      z.object({ model: z.literal(model), reasoning: z.object({ effort: z.literal('medium') }) }).parse(request.body);
    }
    t.diagnostic(message + ': Studio,Travel totals ' + counts.join(',') + ' at gpt-6.3-astra medium; ' + (replies[0]?.errorMessage ?? 'served'));
  }
  studio.state.fail = 429; studio.state.failure = 'limit secret-marker';
  await turn('rate limited', [1,1], /Missing: credentials unavailable; Studio: limited; Travel account/);
  delete studio.state.fail;
  await turn('recovered', [2,1], /Studio/);
  assert.match(JSON.stringify(studio.requests[1]?.body), /rate limited/);
  studio.state.fail = 403; studio.state.failure = 'policy refusal secret-marker';
  await turn('refused', [3,1], /Studio: request rejected/);
  delete studio.state.fail; studio.state.partial = true;
  await turn('partial', [4,1], /Studio: interrupted/);
  studio.state.partial = false; studio.state.fail = 503; studio.state.failureType = 'overloaded_error'; studio.state.failure = 'busy'; travel.state.fail = 429; travel.state.failure = 'quota';
  await turn('exhausted', [5,2], /Missing: credentials unavailable; Studio: unavailable; Travel account: limited/);
  await pi.send('set_thinking_level', { level: 'low' });
  events.length = 0;
  await pi.send('prompt', { message: 'unconfirmed effort' });
  assert.ok(await settled(() => events.some(e => end.safeParse(e).success), 15000, 20));
  assert.match(JSON.stringify(events), /Unconfirmed main model or thinking/);
  assert.deepEqual([studio.requests.length, travel.requests.length], [5,2]);
  t.diagnostic('Pi mismatch: low instead of medium, zero additional HTTP requests');
  await pi.send('set_thinking_level', { level: 'medium' });
  studio.state.hold = true;
  events.length = 0;
  await pi.send('prompt', { message: 'cancel this turn' });
  assert.ok(await settled(() => studio.requests.length === 6, 5000, 20));
  await pi.send('abort');
  studio.release();
  assert.ok(await settled(() => events.some(e => end.safeParse(e).success), 10000, 20));
  assert.deepEqual([studio.requests.length, travel.requests.length], [6,2]);
  t.diagnostic('cancelled during request: no retry or fallback');
});
