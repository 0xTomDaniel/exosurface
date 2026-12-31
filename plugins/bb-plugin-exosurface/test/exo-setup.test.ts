// scripts/exo-setup, the command that sets an Exo up on Pi Roam: its output, exit code and files. What is played: exo-setup.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exoSetup, onlyLinux } from './exo-setup.ts';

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
