import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

void test('models.main wins at startup and on repeated turns without overwriting an old BB choice', async t => {
  const home = mkdtempSync(join(tmpdir(), 'exo-route-'));
  const originalHome = process.env['HOME'];
  process.env['HOME'] = home;
  const previous = process.env['EXO_CONFIG'];
  t.after(() => {
    if (previous === undefined) delete process.env['EXO_CONFIG'];
    else process.env['EXO_CONFIG'] = previous;
    if (originalHome) process.env['HOME'] = originalHome; else delete process.env['HOME'];
    rmSync(home, { recursive: true, force: true });
  });
  const config = join(home, 'exosurface.json');
  const main = { provider: 'exo-main', model: 'gpt-6.3-astra', thinking: 'medium' };
  mkdirSync(join(home, '.config/exo'), { recursive: true });
  writeFileSync(join(home, '.config/exo/exosurface.toml'), '[models.main]\nmodel="gpt-6.3-astra"\nthinking="medium"\n[models.routes]\n"gpt-6.3-astra"=["Studio"]\n[providers.Studio]\npi_provider="fixture"');
  writeFileSync(config, JSON.stringify({ models: { main: { model: 'ignored' } }, primaryStateDir: home, primaryOptchatHome: home,
    primaryAgentDir: home, optchat: home, surfaceMain: 'off' }));
  process.env['EXO_CONFIG'] = config;
  const saved = join(home, 'main-model.json');
  const old = JSON.stringify({ id: 'exo-opus-5-5' });
  writeFileSync(saved, old);
  const { CANONICAL_PROFILE, pickerModels, main: configured } = await import('../legacy/primary/src/state.ts');
  const profile = join(home, 'profiles', CANONICAL_PROFILE);
  mkdirSync(profile, { recursive: true });
  for (const name of ['config.json', 'active-memory.json']) writeFileSync(join(profile, name), '{}');
  const { runtimeLaunch } = await import('../legacy/primary/src/runtime.ts');
  const { args } = runtimeLaunch(CANONICAL_PROFILE, 'home');
  assert.deepEqual(['--provider', '--model', '--thinking'].map(flag => args[args.indexOf(flag) + 1]),
    [main.provider, main.model, main.thinking]);
  assert.deepEqual(pickerModels.map(m => [m.displayName, m.defaultReasoningEffort]), [['Exo: gpt-6.3-astra', 'medium']]);
  const { promptWithPrimaryModel } = await import('../legacy/primary/src/model-selection.ts');
  const before = { model: { provider: 'anthropic', id: 'claude-opus-5-5' }, thinkingLevel: 'high' };
  const after = { model: { provider: main.provider, id: main.model, api: configured.api }, thinkingLevel: main.thinking };
  let state = before;
  const rpc = { send(type: string, fields?: Record<string, unknown>) {
    if (type === 'set_model') assert.deepEqual(fields, { provider: main.provider, modelId: main.model });
    if (type === 'set_thinking_level') { assert.deepEqual(fields, { level: main.thinking }); state = after; }
    return Promise.resolve(state);
  } };
  for (const pick of ['exo-opus-5-5', undefined, 'exo-gpt-6-2-sol']) {
    await promptWithPrimaryModel(rpc, pick, () => { assert.deepEqual(state, after); return Promise.resolve(); });
  }
  assert.equal(readFileSync(saved, 'utf8'), old);
  t.diagnostic('Stale BB start, resume and repeated selections ignored; saved preference unchanged');
  await assert.rejects(promptWithPrimaryModel({ send: () => Promise.resolve(before) }, undefined,
    () => assert.fail('never send to a fallback')), /did not confirm/);
  t.diagnostic('Pi mismatch blocked before prompt');
});

void test('defaults, field overrides, removal, route order and safe validation', async () => {
  const { resolveMain } = await import('../legacy/primary/src/main-settings.ts');
  const defaults = readFileSync(new URL('../../../config/defaults.toml', import.meta.url), 'utf8');
  const parse = (input: string) => resolveMain(defaults, input);
  assert.deepEqual(parse(''), { model: 'claude-opus-5-5', thinking: 'high', route: [], api: parse('').api });
  assert.equal(parse('models.main.thinking="medium"').model, 'claude-opus-5-5');
  assert.equal(parse('models.main.model="future-model"').thinking, 'high');
  const route = 'providers.One.pi_provider="one"\nproviders.Two.pi_provider="two"\nmodels.routes.claude-opus-5-5=';
  for (const names of [['One','Two'], ['Two','One']]) assert.deepEqual(parse(route + JSON.stringify(names)).route.map(v => v.name), names);
  for (const bad of ['models.main.thinking="typo"', 'key=SECRET', 'providers.A.api_key="SECRET"',
    'providers.A={pi_provider="one",api="openai-responses"}', route+'[]', route+'["One","One"]',route+'["Unknown"]']) {
    assert.throws(() => parse(bad), (error: Error) => !error.message.includes('SECRET'));
  }
});
