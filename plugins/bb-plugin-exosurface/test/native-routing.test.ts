import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { bridge, liveFixture, owner } from './mock-bb.ts';
import { fakeModelHttp } from './fake-model-http.ts';
import { settled } from './wait.ts';

void test('native owner resumes the setup history, ignores stale BB, routes once at exact effort', async t => {
  const f = await liveFixture(), preferred = await fakeModelHttp(), backup = await fakeModelHttp();
  const saved = join(f.home,'main-model.json');
  writeFileSync(saved, '{"id":"exo-gpt-6-1-sol"}');
  writeFileSync(join(f.root,'.config/exo/exosurface.toml'),
    '[models.main]\nmodel="gpt-6.2-sol"\nthinking="medium"\n[models.routes]\n"gpt-6.2-sol"=["Studio","Desk"]\n' +
    '[providers.Studio]\napi="openai-responses"\napi_key_env="STUDIO"\nbase_url="' + preferred.url + '"\n' +
    '[providers.Desk]\napi="openai-responses"\napi_key_env="DESK"\nbase_url="' + backup.url + '"');
  preferred.state.fail = 429; preferred.state.failure = 'rate limited'; backup.state.reply = 'Served at Desk';
  const service = await owner(f, { STUDIO: 'fixture', DESK: 'fixture' }), host = bridge(f);
  t.after(async () => {
    for (const child of [host.child, service]) {
      child.kill('SIGTERM');
      assert.ok(await settled(() => child.exitCode !== null || child.signalCode !== null, 15000));
    }
    await Promise.all([preferred.close(),backup.close(),f.model.close()]);
    rmSync(f.root, { recursive: true, force: true });
  });
  assert.equal((await host.start('primary')).error, undefined);
  host.send('primary','fixture turn','exo-gpt-6-1-sol');
  await host.settled(['primary']);
  assert.ok(host.turn('primary').replies.includes('Served at Desk'));
  assert.equal(preferred.requests.length,1);
  assert.ok(backup.requests.length >= 1);
  const body = z.object({ model: z.literal('gpt-6.2-sol'), reasoning: z.object({ effort: z.literal('medium') }) });
  for (const request of [...preferred.requests,...backup.requests]) body.parse(request.body);
  assert.equal(readFileSync(saved,'utf8'), '{"id":"exo-gpt-6-1-sol"}');
  assert.match(readFileSync(join(f.home,'feedback/primary.json'),'utf8'), /Desk/);
});
