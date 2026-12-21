// #371, model-routing#compact-personal: an invalid personal point stops the owner's start through the BB plugin surface,
// as model-routing's other configuration errors do.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { liveFixture, owner } from './mock-bb.ts';

void test('model-routing#compact-personal: an invalid personal point is a configuration error naming the setting', async () => {
  const f = await liveFixture(), file = join(f.root, '.config/exo/exosurface.toml');
  try {
    for (const [entry, setting] of [['"anthropic/claude-opus-5-5" = 0', 'compaction.anthropic/claude-opus-5-5'],
      ['"anthropic/claude-opus-5-5" = -5', 'compaction.anthropic/claude-opus-5-5'],
      ['"anthropic/claude-opus-5-5" = 1500.5', 'compaction.anthropic/claude-opus-5-5'],
      ['"anthropic/claude-opus-5-5" = "200000"', 'compaction.anthropic/claude-opus-5-5'],
      ['"claude-opus-5-5" = 200000', 'compaction.claude-opus-5-5'],
      ['"openai/claude-opus-5-5" = 200000', 'compaction.openai/claude-opus-5-5'],
      // An unknown reference: a vendor Pi does not know, on a model no other key names. Model IDs stay unrestricted.
      ['"antropic/claude-opus-9" = 200000', 'compaction.antropic/claude-opus-9']] as const) {
      writeFileSync(file, '[compaction]\n' + entry + '\n');
      await assert.rejects(owner(f), (e: Error) => e.message.includes(setting) && e.message.includes('exosurface.toml'), entry);
    }
  } finally {
    await f.model.close();
    rmSync(f.root, { recursive: true, force: true });
  }
});
