// #371, model-routing#compact-personal: an invalid personal point stops the owner's start through the BB plugin surface,
// as model-routing's other configuration errors do; any vendor may be named (#376).
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner } from './mock-bb.ts';

const f = await liveFixture(), file = join(f.root, '.config/exo/exosurface.toml');
after(async () => {
  await f.model.close();
  rmSync(f.root, { recursive: true, force: true });
});

void test('model-routing#compact-personal: an invalid personal point is a configuration error naming the setting', async () => {
  for (const [entry, setting] of [['"anthropic/claude-opus-5-5" = 0', 'compaction.anthropic/claude-opus-5-5'],
    ['anthropic = 0', 'compaction.anthropic'],
    ['anthropic = -5', 'compaction.anthropic'],
    ['openai = 1500.5', 'compaction.openai'],
    ['newvendor = "200000"', 'compaction.newvendor'],
    // Neither a vendor nor vendor/model.
    ['"anthropic/" = 200000', 'compaction.anthropic/'],
    ['"/claude-opus-5-5" = 200000', 'compaction./claude-opus-5-5']] as const) {
    writeFileSync(file, '[compaction]\n' + entry + '\n');
    await assert.rejects(owner(f), (e: Error) => e.message.includes(`Invalid ${setting} in exosurface.toml`), entry);
  }
});

void test('model-routing#compact-personal: any vendor may be named, one Pi does not know included', async () => {
  const refused: string[] = [];
  for (const entry of ['newvendor = 200000', '"newvendor/some-model" = 200000', '"openai/claude-opus-5-5" = 200000']) {
    writeFileSync(file, '[compaction]\n' + entry + '\n');
    try {
      const service = await owner(f), ended = once(service, 'exit');
      service.kill('SIGTERM');
      await ended;
    } catch (e) { refused.push(entry + ': ' + (/^Error: .*$/m.exec(String(e instanceof Error ? e.message : e))?.[0] ?? String(e))); }
  }
  assert.deepEqual(refused, []);
});
