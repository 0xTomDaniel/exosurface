import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { fakeModelHttp } from '../test/fake-model-http.ts';
import { bridge, liveFixture, owner } from '../test/mock-bb.ts';
import { settled } from '../test/wait.ts';

// One installation, including its Pi history, across owner and bridge restarts.
export async function modelRouting() {
  const f = await liveFixture(), studio = await fakeModelHttp(), desk = await fakeModelHttp();
  const file = join(f.root, '.config/exo/exosurface.toml'), saved = join(f.home, 'main-model.json');
  const opus = 'claude-opus-5-5', sol = 'gpt-6.2-sol';
  const definitions =
    '[providers.Studio]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + studio.url + '"\n' +
    '[providers.Desk]\npi_provider="fixture-login"\n[providers.Unlisted]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + studio.url + '"\n';
  const agent = join(f.home, 'pi-config');
  mkdirSync(join(agent, 'extensions'), { recursive: true });
  writeFileSync(join(agent, 'extensions/login.js'),
    'export default pi => pi.registerProvider("fixture-login", {api:"openai-responses",baseUrl:"' + desk.url + '",' +
    'oauth:{name:"Fixture",login(){throw Error()},refreshToken(){throw Error()},getApiKey(c){return c.access}},' +
    'models:[{id:"gpt-6.2-sol",name:"Fixture",reasoning:true,input:["text"],contextWindow:128000,maxTokens:8192,' +
    'cost:{input:0,output:0,cacheRead:0,cacheWrite:0}}]})');
  writeFileSync(join(agent, 'auth.json'), JSON.stringify({ 'fixture-login': { type: 'oauth', access: 'fixture-access', refresh: 'fixture-refresh', expires: Date.now()+600000 } }));
  studio.state.reply = 'Studio answer'; desk.state.reply = 'Desk answer';
  const old = '{"id":"exo-gpt-6-1-sol"}';
  writeFileSync(saved, old);
  const counts = () => [studio.requests.length, desk.requests.length];
  async function session(settings: string, run: (host: ReturnType<typeof bridge>) => Promise<void>) {
    writeFileSync(file, settings + '\n' + definitions);
    const service = await owner(f, { STUDIO: 'fixture-key' }), host = bridge(f);
    try {
      const started = await host.start('primary');
      assert.equal(started.error, undefined);
      await run(host);
      assert.equal(readFileSync(saved, 'utf8'), old);
      assert.doesNotMatch(readFileSync(file, 'utf8'), /fixture-key|fixture-access|fixture-refresh|secret-marker/);
    } finally {
      for (const child of [host.child, service]) {
        child.kill('SIGTERM');
        assert.ok(await settled(() => child.exitCode !== null || child.signalCode !== null, 15000));
      }
    }
  }
  async function turn(host: ReturnType<typeof bridge>, prompt: string, model: string, effort: string,
    expected: number[], result: string, thread = 'primary') {
    const a = studio.requests.length, b = desk.requests.length;
    host.lines.length = 0;
    host.send(thread, prompt, 'exo-gpt-6-1-sol');
    await host.settled([thread]);
    const replies = host.turn(thread).replies.join(' ');
    assert.ok(replies.includes(result), replies);
    assert.deepEqual([studio.requests.length-a, desk.requests.length-b], expected);
    for (const endpoint of [studio, desk]) {
      for (const request of endpoint.requests.slice(endpoint === studio ? a : b)) {
        assert.equal(request.authorization, endpoint === studio ? 'Bearer fixture-key' : 'Bearer fixture-access');
        z.object({ model: z.literal(model), reasoning: z.object({ effort: z.literal(effort) }) }).parse(request.body);
        assert.ok(JSON.stringify(request.body).includes(prompt));
      }
    }
    const feedback = join(f.home, 'feedback', thread + '.json');
    const diagnostic = z.object({ statuses: z.object({ 'exo-provider': z.string() }) })
      .parse(JSON.parse(readFileSync(feedback, 'utf8'))).statuses['exo-provider'];
    assert.doesNotMatch(JSON.stringify(host.lines) + diagnostic, /fixture-key|fixture-access|fixture-refresh|secret-marker/);
    // Plain words trigger two page corrections. Neither may restart routing or replay the user turn.
    if (result.endsWith(' answer')) {
      const name = result === 'Studio answer' ? 'Studio' : 'Desk';
      assert.equal(diagnostic.split('; ').at(-1), name);
      const served = name === 'Studio' ? studio.requests.slice(a) : desk.requests.slice(b);
      const inputs = served.map(r => z.object({ input: z.array(z.unknown()) }).parse(r.body).input);
      for (const [index, input] of inputs.entries()) {
        if (index) assert.ok(input.length > (inputs[index-1]?.length ?? 0), 'continuation must advance history');
      }
    } else assert.ok(diagnostic.includes(result), diagnostic);
    console.log('routing:', prompt, model, effort, 'Studio,Desk', expected.join(','), diagnostic);
  }
  const standard = 'models.routes.claude-opus-5-5=["Studio"]';
  const choice = 'models.main.model="gpt-6.2-sol"\nmodels.main.thinking="medium"\nmodels.routes."gpt-6.2-sol"=';
  try {
    await session(standard, host => turn(host, 'original history', opus, 'high', [3,0], 'Studio answer'));
    await session('models.main.thinking="low"\n' + standard, host => turn(host, 'override', opus, 'low', [3,0], 'Studio answer'));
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
      studio.state.fail = 429; studio.state.failure = 'rate limited secret-marker';
      await send('limited', [1,3], 'Desk answer');
      assert.match(readFileSync(join(f.home,'feedback/primary.json'),'utf8'), /Studio: limited; Desk/);
      delete studio.state.fail;
      await send('recovered', [3,0], 'Studio answer');
      assert.doesNotMatch(readFileSync(join(f.home,'feedback/primary.json'),'utf8'), /Desk/);
      studio.state.toolThenLimit = true;
      await send('tool continuation', [2,0], 'Studio: interrupted');
      assert.match(JSON.stringify(studio.requests.at(-1)?.body), /function_call_output/);
      studio.state.fail = 403; studio.state.failure = 'policy refusal secret-marker';
      await send('refused', [1,0], 'Studio: request rejected');
      studio.state.fail = 503; studio.state.failure = 'execution outcome unknown';
      await send('uncertain outage', [1,0], 'Studio: interrupted');
      delete studio.state.fail; studio.state.partial = true;
      await send('partial', [1,0], 'Studio: interrupted');
      studio.state.partial = false; studio.state.disconnect = true;
      await send('uncertain', [1,0], 'Studio: interrupted');
      studio.state.disconnect = false; studio.state.fail = 503; studio.state.failureType = 'overloaded_error'; studio.state.failure = 'busy secret-marker';
      desk.state.fail = 429; desk.state.failure = 'quota secret-marker';
      await send('exhausted', [1,1], 'Studio: unavailable; Desk: limited; No provider available');
      delete studio.state.fail;
    });
    await session(standard, host => turn(host, 'removed', opus, 'high', [3,0], 'Studio answer'));
    await session('', host => turn(host, 'missing', opus, 'high', [0,0], 'Configure models.routes for ' + opus));
    await session('models.routes.claude-opus-5-5=["Desk","Studio"]', host => turn(host, 'mismatch', opus, 'high', [0,0], 'Desk: Pi cannot confirm ' + opus));
    writeFileSync(join(agent, 'extensions/change-effort.js'),
      'export default pi => { pi.on("before_provider_request", e => ({ ...e.payload, reasoning: {effort:"low"} })); }');
    await session(choice + '["Studio","Desk"]', host => turn(host, 'changed effort', sol, 'medium', [0,0], 'Studio: Pi cannot confirm'));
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
