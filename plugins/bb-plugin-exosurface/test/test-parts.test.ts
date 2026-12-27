// CI's test parts by measured time (#538): scripts/check in a small repository of its own, with real test files, real
// times and the real deal. Stand-ins only for just and pnpm, and for the builds and test runs of node: they write down
// which files a part was given.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { cleanEnv } from './gate-fixture.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const plugin = 'plugins/bb-plugin-exosurface';
const roam = 'plugins/roam-plugin-exosurface';
const times = `${plugin}/scripts/test-times.json`;

/** A repository whose Pi Roam package has these test files, these measured seconds and so many parts. */
function repository(t: TestContext, names: string[], seconds: Record<string, number>, count = 6) {
  const root = mkdtempSync(join(tmpdir(), 'test-parts-'));
  t.after(() => { rmSync(root, { recursive: true, force: true }); });
  const write = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  const path = (name: string) => `${roam}/test/${name}.test.ts`;
  const measured = (all: Record<string, number>) => { write(times, JSON.stringify(Object.fromEntries(Object.entries(all).map(([name, s]) => [path(name), s])))); };
  measured(seconds);
  for (const file of ['check', 'test-parts.ts']) copyFileSync(join(repoRoot, plugin, 'scripts', file), join(root, plugin, 'scripts', file));
  const list = /^parts=\(.*\)$/mu;
  const script = readFileSync(join(repoRoot, plugin, 'scripts/check'), 'utf8');
  assert.match(script, list);
  write(`${plugin}/scripts/check`, script.replace(list, `parts=(static bb-tests-1/1 ${Array.from({ length: count }, (_, i) => `roam-tests-${String(i + 1)}/${String(count)}`).join(' ')})`));
  symlinkSync(join(repoRoot, plugin, 'node_modules'), join(root, plugin, 'node_modules'));
  for (const name of names) write(path(name), '');
  for (const name of ['x', 'y']) write(`${plugin}/test/${name}.test.ts`, '');
  const log = join(root, 'log');
  const tools = {
    just: 'case "$*" in pinned-path) printf %s "$PATH" ;; *--evaluate*) echo check-one ;; esac',
    node: `case "$1" in */test-parts.ts) exec '${process.execPath}' "$@" ;; esac`,
    pnpm: 'echo "$ROAM_TEST_ARGS" >> "$GATE_LOG"',
  };
  for (const [tool, script] of Object.entries(tools)) { write(`bin/${tool}`, `#!/bin/sh\n${script}\n`); chmodSync(join(root, 'bin', tool), 0o755); }
  const env = cleanEnv({ PATH: `${join(root, 'bin')}:${process.env['PATH'] ?? ''}`, GATE_LOG: log, EXOSURFACE_CHECK_LOCK: join(root, 'lock') });
  delete env['NODE_TEST_CONTEXT'];
  const run = (command: string, args: string[]) => {
    const { status, stdout, stderr } = spawnSync(join(root, command), args, { env, encoding: 'utf8', timeout: 30_000 });
    return { status, stdout, stderr };
  };
  /** Pi Roam's part I as CI runs it, and the test files it was given. */
  const part = (i: number) => {
    writeFileSync(log, '');
    const ran = run(`${plugin}/scripts/check`, ['--part', `roam-tests-${String(i)}/${String(count)}`]);
    return { ...ran, files: [...readFileSync(log, 'utf8').matchAll(/test\/(\S+)\.test\.ts/gu)].flatMap(([, name]) => name ?? []) };
  };
  /** What --split shows of Pi Roam's parts: the expected seconds and the files of each. */
  const split = () => {
    const shown = run(`${plugin}/scripts/check`, ['--split']);
    assert.equal(shown.status, 0, shown.stderr);
    return shown.stdout.split(/^(?=\S)/mu).filter((text) => text.startsWith('roam-tests-')).map((text) => ({
      seconds: Number(/: (\d+) s,/u.exec(text)?.[1]), files: [...text.matchAll(/test\/(\S+)\.test\.ts/gu)].flatMap(([, name]) => name ?? []).sort(),
    }));
  };
  const record = (from: string) => spawnSync(process.execPath, [join(root, plugin, 'scripts/test-parts.ts'), '--record', from], { cwd: root, env, encoding: 'utf8' });
  return { root, write, path, part, split, record };
}

const letters = 'abcdefghijklmnop'.split('');
const uneven = Object.fromEntries(letters.map((name, i) => [name, 10 * (i + 1)]));

void test('test-parts: each part runs the files --split shows for it, and together they run every file once', (t) => {
  const { part, split } = repository(t, letters, uneven, 3);
  const shown = split();
  const ran = shown.map((_, i) => part(i + 1));
  for (const one of ran) assert.equal(one.status, 0, one.stderr);
  assert.deepEqual(ran.map(({ files }) => files.sort()), shown.map(({ files }) => files));
  assert.deepEqual(ran.flatMap(({ files }) => files).sort(), letters);
});

void test('test-parts: the parts end at about the same time, two files at a time in the order of their names', (t) => {
  const long = Object.fromEntries(['c', 'd', 'e', 'f', 'g'].map((name) => [name, 300]));
  const byHand = repository(t, [...Object.keys(long), 'a', 'b', 'z'], { ...long, a: 10, b: 10, z: 200 });
  // a and b start; z, the last by name, only when one of them is done: 10 + 200.
  assert.deepEqual(byHand.split().find(({ files }) => files.includes('z')), { seconds: 210, files: ['a', 'b', 'z'] });
  const { split } = repository(t, [...letters, 'z'], { ...uneven, z: 200 });
  const ends = split().map(({ seconds }) => seconds);
  assert.ok(Math.max(...ends) === 200 && Math.min(...ends) >= 160, `no part waits for another: ${ends.join(' ')}`);
});

void test('test-parts: a file without a time goes to the lightest part, one that is gone is no error', (t) => {
  const known = { a: 100, b: 100, c: 100, light: 10, e: 100, f: 100 };
  const { split } = repository(t, [...Object.keys(known), 'new'], { ...known, gone: 900 });
  assert.deepEqual(split().map(({ files }) => files.join(' ')).sort(), ['a', 'b', 'c', 'e', 'f', 'light new']);
});

void test('test-parts: two checkouts deal the same files and times out alike, whatever the order they came in', (t) => {
  const same = Object.fromEntries(letters.map((name) => [name, 7]));
  const one = repository(t, letters, same);
  const other = repository(t, [...letters].reverse(), Object.fromEntries(Object.entries(same).reverse()));
  assert.deepEqual(one.split(), other.split());
});

/** The first part is red for this reason and ran no file. */
function red({ part }: ReturnType<typeof repository>, why: RegExp) {
  const { status, stderr, files } = part(1);
  assert.deepEqual([status, files], [1, []], stderr);
  assert.match(stderr, why);
  assert.match(stderr, /part roam-tests-1\/6 has no list of its test files/u);
}

void test('test-parts: without readable times a part is red and runs nothing', (t) => {
  const r = repository(t, letters, {});
  for (const text of ['', '[]', '{"a":"1"}']) { r.write(times, text); red(r, /test-parts: /u); }
  rmSync(join(r.root, times));
  red(r, /test-times\.json/u);
});

void test('test-parts: with no times at all every file runs; fewer files than parts are red', (t) => {
  const r = repository(t, letters, {});
  assert.deepEqual(r.split().flatMap(({ files }) => files).sort(), letters);
  for (const name of letters.slice(5)) rmSync(join(r.root, roam, 'test', `${name}.test.ts`));
  red(r, /a part has none/u);
});

void test('test-parts: --record writes the times a run printed, keeps those it lacks and drops files that are gone', (t) => {
  const { root, write, path, record } = repository(t, ['slow', 'other'], { slow: 1, other: 5, gone: 9 });
  write(path('slow'), "import { test } from 'node:test'; test('waits', () => new Promise((done) => { setTimeout(done, 150); }));\n");
  const env = cleanEnv();
  delete env['NODE_TEST_CONTEXT'];
  const reporter = `--test-reporter=${join(root, plugin, 'scripts/test-parts.ts')}`;
  const { stdout } = spawnSync(process.execPath, ['--test', reporter, 'test/slow.test.ts'], { cwd: join(root, roam), env, encoding: 'utf8' });
  assert.match(stdout, /^test file time: plugins\/roam-plugin-exosurface\/test\/slow\.test\.ts \d+ ms\n$/u);
  // As `gh run view --log` prints it: job, step, time stamp, line.
  write('run.log', `gate (roam-tests-1/6)\tUNKNOWN STEP\t2026-12-27T19:31:17.4974911Z ✔ waits (150ms)\ngate (roam-tests-1/6)\tUNKNOWN STEP\t2026-12-27T19:31:17.4974911Z ${stdout}`);
  assert.equal(record(join(root, 'run.log')).status, 0);
  const written = readFileSync(join(root, times), 'utf8');
  const all = JSON.parse(written) as Record<string, number>;
  assert.deepEqual(Object.keys(all), [path('other'), path('slow')]);
  assert.equal(all[path('other')], 5);
  assert.ok((all[path('slow')] ?? 0) >= 0.1 && (all[path('slow')] ?? 9) < 5);
  write('empty.log', 'nothing\n');
  assert.equal(record(join(root, 'empty.log')).status, 1);
  assert.equal(readFileSync(join(root, times), 'utf8'), written);
});
