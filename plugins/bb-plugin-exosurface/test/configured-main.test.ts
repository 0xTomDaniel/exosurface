import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

void test('models.main wins at startup and on repeated turns without overwriting an old BB choice', async t => {
  const home = mkdtempSync(join(tmpdir(), 'exo-route-'));
  const previous = process.env['EXO_CONFIG'];
  t.after(() => {
    if (previous === undefined) delete process.env['EXO_CONFIG'];
    else process.env['EXO_CONFIG'] = previous;
    rmSync(home, { recursive: true, force: true });
  });
  const config = join(home, 'exosurface.json');
  const main = { provider: 'exo-cliproxy', model: 'gpt-6.3-astra', thinking: 'medium' };
  writeFileSync(config, JSON.stringify({ models: { main }, primaryStateDir: home, primaryOptchatHome: home,
    primaryAgentDir: home, optchat: home, surfaceMain: 'off' }));
  process.env['EXO_CONFIG'] = config;
  const saved = join(home, 'main-model.json');
  const old = JSON.stringify({ id: 'exo-opus-5-5' });
  writeFileSync(saved, old);
  const { CANONICAL_PROFILE, pickerModels } = await import('../legacy/primary/src/state.ts');
  const profile = join(home, 'profiles', CANONICAL_PROFILE);
  mkdirSync(profile, { recursive: true });
  for (const name of ['config.json', 'active-memory.json']) writeFileSync(join(profile, name), '{}');
  const { runtimeLaunch } = await import('../legacy/primary/src/runtime.ts');
  const { args } = runtimeLaunch(CANONICAL_PROFILE, 'home');
  assert.deepEqual(['--provider', '--model', '--thinking'].map(flag => args[args.indexOf(flag) + 1]),
    [main.provider, main.model, main.thinking]);
  assert.deepEqual(pickerModels.map(m => [m.displayName, m.defaultReasoningEffort]), [['Exo — gpt-6.3-astra', 'medium']]);
  const { promptWithPrimaryModel } = await import('../legacy/primary/src/model-selection.ts');
  const before = { model: { provider: 'anthropic', id: 'claude-opus-5-5' }, thinkingLevel: 'high' };
  const after = { model: { provider: main.provider, id: main.model }, thinkingLevel: main.thinking };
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
  await assert.rejects(promptWithPrimaryModel({ send: () => Promise.resolve(before) }, undefined,
    () => assert.fail('never send to a fallback')), /did not confirm/);
  const { configuredMain } = await import('../legacy/primary/src/local-config.ts');
  const next = { ...main, model: 'unseen-future-id' };
  assert.deepEqual(configuredMain({ models: { main: next } }), next);
  assert.throws(() => configuredMain({ models: { main: { ...main, thinking: 'typo' } } }), /models.main/);
});
