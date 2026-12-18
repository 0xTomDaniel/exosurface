import assert from 'node:assert/strict';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { liveFixture, owner } from './mock-bb.ts';

void test('owner rejects malformed and conflicting personal routes at startup without exposing values', async t => {
  const f = await liveFixture();
  t.after(async () => {
    await f.model.close();
    rmSync(f.root, { recursive: true, force: true });
  });
  const route = 'providers.One.pi_provider="one"\nmodels.routes.claude-opus-5-5=';
  for (const bad of ['key=SECRET', 'providers.A.api_key="SECRET"',
    'providers.A={pi_provider="one",api="openai-responses"}', route+'[]', route+'["One","One"]', route+'["Unknown"]']) {
    writeFileSync(join(f.root, '.config/exo/exosurface.toml'), bad);
    await assert.rejects(owner(f), (error: Error) => {
      assert.match(error.message, /Malformed TOML|Invalid providers.A|models.routes.claude-opus-5-5/);
      assert.doesNotMatch(error.message, /SECRET/);
      return true;
    });
  }
});
