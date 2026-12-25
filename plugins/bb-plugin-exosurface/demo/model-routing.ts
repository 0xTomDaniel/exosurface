import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { mainModelHttp } from '../test/fake-model-http.ts';
import { bridge, liveFixture, owner } from '../test/mock-bb.ts';
import { SHIPPED } from '../test/shipped.ts';
import { settled } from '../test/wait.ts';

const managed = z.strictObject({ role: z.literal('system'), content: z.tuple([]), output_config: z.strictObject({ effort: z.string() }) });
// A thread's cursor as the owner saves it: how far into its session file the turns are recorded as seen.
const cursor = z.strictObject({ sessionFile: z.string(), offset: z.number() });

// One installation, including its Pi history, across owner and bridge restarts.
export async function modelRouting() {
  const f = await liveFixture(), studio = await mainModelHttp(), desk = await mainModelHttp();
  const file = join(f.root, '.config/exo/exosurface.toml'), saved = join(f.home, 'main-model.json');
  const { model: shipped, id: main, thinking } = SHIPPED.main, sol = 'gpt-6.2-sol';
  const definitions =
    '[providers.Missing]\napi="openai-responses"\napi_key_env="ABSENT"\nbase_url="' + desk.url + '"\n' +
    '[providers.Studio]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + studio.url + '"\n' +
    '[providers.Desk]\npi_provider="fixture-login"\n[providers.Unlisted]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + studio.url + '"\n';
  const agent = join(f.home, 'pi-config');
  mkdirSync(join(agent, 'extensions'), { recursive: true });
  function login(api: 'openai-responses' | 'openai-completions' | 'anthropic-messages', supportsReasoningEffort: boolean | null = true, template?: boolean, samplingParams?: { reasoning_effort: string }, provider = 'fixture-login') {
    const format = template === undefined ? 'thinkingFormat:"qwen"' : 'thinkingFormat:"baseten",chatTemplateArgs:{enable_thinking:' + String(template) + '}';
    const compat = api === 'openai-completions' ? 'compat:{' + format + (supportsReasoningEffort === null ? '' : ',supportsReasoningEffort:' + String(supportsReasoningEffort)) + '},' : '';
    writeFileSync(join(agent, 'extensions/login.js'),
    'export default pi => pi.registerProvider("' + provider + '", {api:"' + api + '",baseUrl:"' + desk.url + '",' +
    'oauth:{name:"Fixture",login(){throw Error()},refreshToken(){throw Error()},getApiKey(c){return c.access}},' +
    'models:[{id:"gpt-6.2-sol",name:"Fixture",reasoning:true,input:["text"],contextWindow:128000,maxTokens:8192,' + compat +
    (samplingParams ? 'samplingParams:' + JSON.stringify(samplingParams) + ',' : '') + 'cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]})');
    writeFileSync(join(agent, 'auth.json'), JSON.stringify({ [provider]: { type: 'oauth', access: 'fixture-access', refresh: 'fixture-refresh', expires: Date.now()+600000 } }));
  }
  login('openai-responses');
  studio.state.reply = 'Studio answer'; desk.state.reply = 'Desk answer';
  const legacy = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(f.config, 'utf8')));
  writeFileSync(f.config, JSON.stringify({ ...legacy, models: { main: { model: 'ignored', thinking: 'low' } } }));
  const old = '{"id":"exo-gpt-6-1-sol"}';
  writeFileSync(saved, old);
  const counts = () => [studio.requests.length, desk.requests.length];
  // Cursors short of their session's end: a turn the owner has not recorded as seen, which the next attach would replay.
  function unseen() {
    const primary = join(f.home, 'owner/projection.json'), others = join(f.home, 'owner/projection');
    const files = [primary, ...(existsSync(others) ? readdirSync(others).filter(name => name.endsWith('.json')).map(name => join(others, name)) : [])];
    return files.map(path => ({ path, ...cursor.parse(JSON.parse(readFileSync(path, 'utf8'))) }))
      .map(c => ({ ...c, end: statSync(c.sessionFile).size })).filter(c => c.offset !== c.end);
  }
  async function session(settings: string, run: (host: ReturnType<typeof bridge>) => Promise<void>, providers = definitions) {
    writeFileSync(file, settings + '\n' + providers);
    const service = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
    try {
      const started = await host.start('primary');
      assert.equal(started.error, undefined);
      await run(host);
      // The host shows a turn's end before it tells the owner the turn was seen: stop it only once the owner has recorded that.
      if (!(await settled(() => unseen().length === 0, 15000))) assert.fail('Owner did not record the last turn as seen: ' + JSON.stringify(unseen()));
      assert.equal(readFileSync(saved, 'utf8'), old);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /fixture-key|fixture-access|fixture-refresh|secret-marker/);
    } finally {
      for (const child of [host.child, service]) {
        child.kill('SIGTERM');
        assert.ok(await settled(() => child.exitCode !== null || child.signalCode !== null, 15000));
      }
    }
  }
  async function status(thread: string) {
    const { threads } = await f.rpc.overview(null);
    const current = threads.find(t => t.id === thread);
    assert.ok(current, 'Thread missing from overview: ' + thread);
    return current.feedback.statuses['exo-provider'];
  }
  async function turn(host: ReturnType<typeof bridge>, prompt: string, model: string, effort: string,
    expected: number[], result: string, thread = 'primary') {
    const a = studio.requests.length, b = desk.requests.length;
    host.lines.length = 0;
    host.send(thread, prompt, 'exo-gpt-6-1-sol');
    if (studio.state.hold) {
      try {
        assert.ok(await settled(() => studio.requests.length > a, 5000));
        assert.ok(await settled(async () => (await status(thread)) === undefined, 5000), 'prior provider still shown during a new request');
      } finally { studio.release(); }
    }
    await host.settled([thread]);
    const replies = host.turn(thread).replies.join(' ');
    assert.ok(replies.includes(result), replies);
    assert.deepEqual([studio.requests.length-a, desk.requests.length-b], expected);
    const inputs = [studio, desk].map(endpoint =>
      endpoint.requests.slice(endpoint === studio ? a : b).map(request => {
        const { body } = request;
        assert.equal(request.authorization, 'thinking' in body ? 'fixture-key' : endpoint === studio ? 'Bearer fixture-key' : 'Bearer fixture-access');
        const input = 'messages' in body ? body.messages : body.input;
        assert.equal(body.model, model);
        if ('thinking' in body) {
          assert.equal(body.thinking.type, 'adaptive');
          assert.equal(body.max_tokens, 128000);
          // A managed-effort model's level is the closing system entry (its request field stays low), any other's the request field.
          assert.equal((managed.safeParse(body.messages.at(-1)).data ?? body).output_config?.effort, effort);
        } else if ('messages' in body) {
          assert.equal(body.enable_thinking ?? body.chat_template_args?.enable_thinking, true);
          assert.equal(body.reasoning_effort, effort);
        } else assert.equal(body.reasoning.effort, effort);
        assert.ok(JSON.stringify(input).includes(prompt));
        return input;
      }));
    const diagnostic = await status(thread);
    assert.ok(diagnostic);
    assert.doesNotMatch(JSON.stringify(host.lines) + diagnostic, /fixture-key|fixture-access|fixture-refresh|secret-marker/);
    // Plain words trigger two page corrections. Neither may restart routing or replay the user turn.
    if (result.endsWith(' answer')) {
      const name = result === 'Studio answer' ? 'Studio' : 'Desk';
      assert.equal(diagnostic.split('; ').at(-1), name);
      const served = inputs[name === 'Studio' ? 0 : 1];
      assert.ok(served);
      for (const [index, input] of served.entries()) {
        if (index) assert.ok(input.length > (served[index-1]?.length ?? 0), 'continuation must advance history');
      }
    } else assert.ok(diagnostic.includes(result), diagnostic);
    console.log('routing:', prompt, model, effort, 'Studio,Desk', expected.join(','), diagnostic);
  }
  const standard = 'models.routes."' + main + '"=["Studio"]';
  const choice = 'models.main.model="gpt-6.2-sol"\nmodels.main.thinking="medium"\nmodels.routes."gpt-6.2-sol"=';
  try {
    await session(standard, async host => {
      await turn(host, 'original history', main, thinking, [3,0], 'Studio answer');
      console.log('shipped: config/defaults.toml models.main', shipped, 'thinking', thinking, 'answered:', host.turn('primary').replies.at(-1));
    });
    await session('models.main.thinking="low"\n' + standard, host => turn(host, 'override', main, 'low', [3,0], 'Studio answer'));
    await session(choice + '["Desk","Studio"]', async host => {
      await turn(host, 'resume', sol, 'medium', [0,3], 'Desk answer');
      assert.match(JSON.stringify(desk.requests.at(-1)?.body), /original history/);
      const fresh = (await f.rpc.thread_new(null)).threadId;
      assert.ok((await host.start(fresh, [{ type: 'text', text: f.spawns.at(-1)?.prompt }])).result);
      assert.ok(await settled(() => host.deltas(fresh).some(d => d.kind === 'turn.boundary'), 15000));
      await turn(host, 'new surface', sol, 'medium', [0,3], 'Desk answer', fresh);
    });
    await session(choice + '["Studio","Desk"]', async host => {
      const send = (prompt: string, expected: number[], result: string) => turn(host, prompt, sol, 'medium', expected, result);
      await send('reordered', [3,0], 'Studio answer');
      studio.state.fail = 429; studio.state.failureType = 'rate_limit_error';
      await send('unconfirmed limit', [1,0], 'Studio: request rejected');
      studio.state.failureCode = 'rate_limit_exceeded';
      await send('limited', [1,3], 'Desk answer');
      assert.equal(await status('primary'), 'Studio: limited; Desk');
      delete studio.state.fail;
      await send('recovered', [3,0], 'Studio answer');
      assert.equal(await status('primary'), 'Studio');
      assert.match(JSON.stringify(studio.requests.at(-1)?.body), /limited/);
      studio.state.fail = 429;
      await send('limited again', [1,3], 'Desk answer');
      studio.state.hold = true; studio.state.fail = 403; studio.state.failure = 'policy refusal secret-marker';
      await send('refused', [1,0], 'Studio: request rejected');
      assert.equal(await status('primary'), 'Studio: request rejected or unconfirmed');
      studio.state.fail = 429; studio.state.failureType = 'rate_limit_error'; studio.state.failure = 'rate limit after partial generation';
      studio.state.usage = { input_tokens: 124, output_tokens: 27 };
      await send('limit after generation', [1,0], 'Studio: interrupted');
      delete studio.state.failure;
      await send('limit with usage', [1,0], 'Studio: interrupted');
      delete studio.state.usage;
      studio.state.failure = 'upstream response lost';
      await send('limit with uncertain outcome', [1,0], 'Studio: request rejected');
      delete studio.state.failureCode;
      studio.state.failureType = 'moderation_blocked'; studio.state.failure = 'blocked by moderation';
      await send('moderation', [1,0], 'Studio: request rejected');
      delete studio.state.failure;
      await send('moderation code only', [1,0], 'Studio: request rejected');
      delete studio.state.fail;
      studio.state.toolThenLimit = true;
      await send('tool continuation', [2,0], 'Studio: interrupted');
      assert.match(JSON.stringify(studio.requests.at(-1)?.body), /function_call_output/);
      delete studio.state.failureCode;
      studio.state.fail = 529; studio.state.failureType = 'overloaded_error'; studio.state.failure = 'upstream response lost';
      await send('overload after lost response', [1,0], 'Studio: interrupted');
      delete studio.state.failureType;
      for (const code of [503, 529]) {
        studio.state.fail = code;
        await send('uncertain ' + String(code), [1,0], 'Studio: interrupted');
      }
      studio.state.fail = 503; studio.state.failureType = 'service_unavailable';
      await send('gateway outage', [1,0], 'Studio: interrupted');
      delete studio.state.failureType;
      delete studio.state.fail; studio.state.partial = true;
      await send('partial', [1,0], 'Studio: interrupted');
      studio.state.partial = false; studio.state.disconnect = true;
      await send('uncertain', [1,0], 'Studio: interrupted');
      studio.state.disconnect = false; studio.state.fail = 503; studio.state.failureType = 'service_unavailable_error';
      studio.state.failureCode = 'server_is_overloaded';
      await send('overload with uncertain outcome', [1,0], 'Studio: interrupted');
      delete studio.state.failure;
      desk.state.fail = 429; desk.state.failureType = 'insufficient_quota'; desk.state.failureCode = 'credit_balance_exhausted';
      await send('exhausted', [1,1], 'Studio: unavailable; Desk: limited; No provider available');
      delete studio.state.fail; delete studio.state.failureType; delete desk.state.fail;
      const a = studio.requests.length, b = desk.requests.length;
      studio.state.hold = true;
      try {
        host.send('primary', 'cancel this turn');
        assert.ok(await settled(() => studio.requests.length > a, 5000));
        const current = async () => (await f.rpc.overview(null)).threads.find(t => t.id === 'primary')?.status;
        assert.equal(await current(), 'running');
        assert.equal((await host.interrupt('primary')).error, undefined);
        assert.ok(await settled(async () => (await current()) === 'idle', 5000));
      } finally { studio.release(); }
      assert.deepEqual(counts(), [a+1,b]);
      console.log('routing: cancelled during request Studio,Desk 1,0');
    });
    await session('models.main.model="gpt-6.3-astra"\nmodels.routes."gpt-6.3-astra"=["Missing","Studio"]', async host => {
      await turn(host, 'model only', 'gpt-6.3-astra', thinking, [3,0], 'Studio answer');
      assert.equal(await status('primary'), 'Missing: credentials unavailable; Studio');
    });
    await session(standard, host => turn(host, 'removed', main, thinking, [3,0], 'Studio answer'));
    await session('', async host => {
      const listing = await host.models();
      const models = z.strictObject({
        models: z.array(z.strictObject({
          id: z.string(), model: z.string(), displayName: z.string(), description: z.string(), isDefault: z.boolean(),
          defaultReasoningEffort: z.string(), supportedReasoningEfforts: z.array(z.strictObject({ reasoningEffort: z.string(), description: z.string() })),
        })), selectedOnlyModels: z.array(z.unknown()),
      }).parse(listing.result);
      assert.deepEqual(models.models.map(m => [m.displayName, m.defaultReasoningEffort]), [['Exo: ' + main, thinking]]);
      await turn(host, 'missing', main, thinking, [0,0], 'Configure models.routes for ' + main);
    });
    await session('models.routes."' + main + '"=["Desk","Studio"]', host => turn(host, 'mismatch', main, thinking, [0,0], 'Desk: Pi cannot confirm ' + main));
    studio.state.fail = 429; studio.state.failureType = 'rate_limit_error'; studio.state.failureCode = 'rate_limit_exceeded';
    writeFileSync(join(agent, 'extensions/change-effort.js'),
      'export default pi => { pi.on("before_provider_request", e => ({ ...e.payload, reasoning: {effort:"low"} })); }');
    await session(choice + '["Studio","Desk"]', host => turn(host, 'changed effort', sol, 'medium', [0,0], 'Studio: Pi cannot confirm'));
    rmSync(join(agent, 'extensions/change-effort.js'));
    login('openai-completions');
    await session(choice + '["Desk","Studio"]', host => turn(host, 'qwen control', sol, 'medium', [0,3], 'Desk answer'));
    writeFileSync(join(agent, 'extensions/disable-thinking.js'),
      'export default pi => { pi.on("before_provider_request", e => { if ("enable_thinking" in e.payload) e.payload.enable_thinking = false; }); }');
    await session(choice + '["Desk","Studio"]', host => turn(host, 'qwen changed', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'));
    await session(choice + '["Studio","Desk"]', host => turn(host, 'qwen changed on fallback', sol, 'medium', [1,0], 'Desk: Pi cannot confirm'));
    rmSync(join(agent, 'extensions/disable-thinking.js'));
    login('openai-completions', false);
    await session(choice + '["Desk","Studio"]', host => turn(host, 'qwen no effort control', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'));
    login('openai-completions', false, undefined, { reasoning_effort: 'medium' });
    await session(choice + '["Desk","Studio"]', host => turn(host, 'unsupported sampled effort', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'));
    login('openai-completions', null, undefined, { reasoning_effort: 'medium' }, 'nvidia');
    await session(choice + '["Desk","Studio"]', host => turn(host, 'inferred unsupported sampled effort', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'),
      definitions.replace('pi_provider="fixture-login"', 'pi_provider="nvidia"'));
    login('openai-completions', true, false);
    await session(choice + '["Desk","Studio"]', host => turn(host, 'baseten disabled', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'));
    login('openai-completions', true, true);
    await session(choice + '["Desk","Studio"]', host => turn(host, 'baseten control', sol, 'medium', [0,3], 'Desk answer'));
    login('anthropic-messages');
    await session(choice + '["Desk","Studio"]', host => turn(host, 'messages clipped', sol, 'medium', [0,0], 'Desk: Pi cannot confirm'));
    delete studio.state.fail;
    const messages = definitions.replace('[providers.Studio]\napi="openai-responses"', '[providers.Studio]\napi="anthropic-messages"');
    await session(standard, host => turn(host, 'messages default', main, thinking, [3,0], 'Studio answer'), messages);
    await session('models.main.thinking="medium"\n' + standard, host => turn(host, 'messages override', main, 'medium', [3,0], 'Studio answer'), messages);
    const before = counts();
    writeFileSync(file, 'models.main.thinking="invalid"\n' + standard + '\n' + definitions);
    await assert.rejects(owner(f), /models.main.thinking/);
    assert.deepEqual(counts(), before);
    console.log('routing: invalid models.main.thinking blocked at startup');
  } finally {
    await Promise.all([studio.close(), desk.close(), f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  }
}
