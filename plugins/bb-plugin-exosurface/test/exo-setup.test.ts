// scripts/exo-setup, the command that sets an Exo up on Pi Roam: its output, exit code and files. What is played: exo-setup.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exoSetup, onlyLinux, privateRepository } from './exo-setup.ts';

void test('exo-setup: each step that uses the sign-in link up ends with one that works', onlyLinux, async (t) => {
  const { install, run, ok, goodLink, port } = await exoSetup(t);
  install();
  for (const step of ['start', 'check', 'model', 'backup']) {
    const { out, err } = run(step);
    const link = goodLink();
    assert.ok(link !== undefined, `${step} leaves no link that works: ${out}${err}`);
    assert.equal(out.trimEnd().split('\n').at(-1), link, step);
  }
  assert.match(ok('check'), new RegExp(`^ok +Exo runs at http://127\\.0\\.0\\.1:${String(port)}$`, 'mu'));
});

void test("exo-setup: a private Exocortex is cloned by the person's own git sign-in, and one that fails leaves nothing", onlyLinux, async (t) => {
  const { home, ok, runWith, read, has } = await exoSetup(t);
  const address = await privateRepository(t, 'me:right');
  // On a Mac the script's own PATH is the system's folders alone; the sign-in helper lies elsewhere, as Homebrew's do.
  const own = join(home, 'own');
  mkdirSync(own);
  const helper = (password: string) => { writeFileSync(join(own, 'git-credential-mine'), `#!/bin/sh\n[ "$1" != get ] || printf 'username=me\\npassword=${password}\\n'\n`, { mode: 0o700 }); };
  writeFileSync(join(own, 'uname'), '#!/bin/sh\necho Darwin\n', { mode: 0o700 });
  writeFileSync(join(home, '.gitconfig'), '[credential]\n\thelper = mine\n');
  const mac = { PATH: `${own}:/usr/bin:/bin`, GIT_CONFIG_GLOBAL: undefined };
  ok('set', `EXOCORTEX_FROM=${address}`);

  helper('wrong');
  const failed = runWith(mac, 'exocortex');
  assert.equal(failed.code, 1, failed.out);
  assert.match(failed.err, /gh auth login/u);
  assert.deepEqual(readdirSync(home).filter((name) => name.startsWith('Exocortex')), []);

  helper('right');
  const { code, err } = runWith(mac, 'exocortex');
  assert.equal(code, 0, err);
  assert.equal(read('Exocortex/AGENTS.md'), '# From afar\n');
  assert.ok(has('Exocortex/.git'));
  assert.deepEqual(readdirSync(home).filter((name) => name.startsWith('Exocortex')), ['Exocortex']);
});
