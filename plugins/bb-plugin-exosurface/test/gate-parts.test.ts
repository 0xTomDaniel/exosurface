// The gate in parts (#499): scripts/check run whole and part by part does the same work, and the workflow's last job
// answers for every other one. The script runs as its callers run it, with stand-ins for the tools it starts
// (test/gate-parts-stub.ts), so no build, check or real test runs here.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { z } from 'zod';
import { cleanEnv } from './gate-fixture.ts';

const repo = resolve(import.meta.dirname, '../../..');
const stub = fileURLToPath(import.meta.resolve('./gate-parts-stub.ts'));
/** What Pi Roam's test script is made of: the script itself and what it starts node through. */
const roamScript = ['plugins/roam-plugin-exosurface/package.json', 'plugins/roam-plugin-exosurface/demo/in-own-root'];
const builds = ['node build.mjs', 'node build-runtime.mjs'];

/** scripts/check with stand-in tools; `work` is each command it ran and each test file that was run, in order. */
function stubbedGate(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'gate-parts-'));
  t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const mirror = join(home, 'mirror');
  for (const tests of ['plugins/bb-plugin-exosurface/test', 'plugins/roam-plugin-exosurface/test']) {
    for (const file of readdirSync(join(repo, tests), { recursive: true, encoding: 'utf8' }).filter((name) => /\.m?[jt]s$/u.test(name))) {
      const path = join(tests, file);
      mkdirSync(dirname(join(mirror, path)), { recursive: true });
      writeFileSync(join(mirror, path), `import { appendFileSync } from 'node:fs';\nappendFileSync(process.env['GATE_LOG'], ${JSON.stringify(`test ${path}\n`)});\n`);
    }
  }
  mkdirSync(join(mirror, 'plugins/roam-plugin-exosurface/demo'));
  for (const file of roamScript) copyFileSync(join(repo, file), join(mirror, file));
  const bin = join(home, 'bin');
  mkdirSync(bin);
  for (const tool of ['just', 'node', 'pnpm']) {
    // The deal of the test files is the gate's own work: it runs for real.
    const real = tool === 'node' ? `case $1 in */test-parts.ts) exec '${process.execPath}' "$@" ;; esac\n` : '';
    writeFileSync(join(bin, tool), `#!/bin/sh\n${real}exec '${process.execPath}' '${stub}' ${tool} "$@"\n`);
    chmodSync(join(bin, tool), 0o755);
  }
  const log = join(home, 'log');
  const lock = join(home, 'lock');
  const env = cleanEnv({ PATH: `${bin}:${process.env['PATH'] ?? ''}`, GATE_LOG: log, GATE_MIRROR: mirror, EXOSURFACE_CHECK_LOCK: lock });
  delete env['NODE_TEST_CONTEXT'];
  return (...args: string[]) => {
    writeFileSync(log, '');
    rmSync(lock, { force: true });
    const result = spawnSync(join(repo, 'plugins/bb-plugin-exosurface/scripts/check'), args, { env, encoding: 'utf8', timeout: 60_000 });
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, started: existsSync(lock), work: readFileSync(log, 'utf8').split('\n').slice(0, -1) };
  };
}

const partNames = (stdout: string) => z.array(z.string()).min(1).parse(JSON.parse(stdout));

void test('gate-parts: the parts together run the steps and test files of the whole run, each exactly once', t => {
  const gate = stubbedGate(t);
  const whole = gate();
  assert.equal(whole.status, 0, whole.stderr);
  assert.deepEqual(whole.work.slice(0, 2), builds);
  for (const one of ['just', 'test plugins/bb-plugin-exosurface/test/gate-parts.test.ts', 'test plugins/roam-plugin-exosurface/test/']) {
    assert.ok(whole.work.some((line) => line.startsWith(one)), `the whole run has no ${one}`);
  }
  const work = partNames(gate('--parts').stdout).flatMap((name) => {
    const part = gate('--part', name);
    assert.equal(part.status, 0, part.stderr);
    assert.deepEqual(part.work.slice(0, 2), builds, `${name} builds first`);
    assert.ok(part.work.length > 2, `${name} does nothing`);
    return part.work.slice(2);
  });
  assert.deepEqual(work.filter((line, i) => work.indexOf(line) !== i), [], 'in two parts');
  assert.deepEqual(work.sort(), whole.work.slice(2).sort());
});

void test('gate-parts: an unknown part is refused, the known ones named, and nothing runs', t => {
  const gate = stubbedGate(t);
  const known = partNames(gate('--parts').stdout);
  for (const args of [['--part', 'no-such-part'], ['--part', known.join(' ')], ['--part'], ['--part', ...known.slice(0, 1), 'test/gate-parts.test.ts']]) {
    const refused = gate(...args);
    assert.notEqual(refused.status, 0);
    for (const name of known) assert.ok(refused.stderr.includes(name), `${name} not named: ${refused.stderr}`);
    assert.deepEqual([refused.started, refused.work], [false, []]);
  }
});

/** A tree of its own with the gate, these test files and this list of allowed skips; runs one part of it. */
function treeWithTests(t: TestContext, files: Record<string, string>, allowed: object[]) {
  const tree = mkdtempSync(join(tmpdir(), 'gate-skips-'));
  t.after(() => { rmSync(tree, { recursive: true, force: true }); });
  const write = (file: string, text: string) => { mkdirSync(dirname(join(tree, file)), { recursive: true }); writeFileSync(join(tree, file), text); };
  const bb = 'plugins/bb-plugin-exosurface';
  for (const [file, body] of Object.entries(files)) write(`plugins/${file}`, `import { describe, test } from 'node:test';\n${body}\n`);
  write(`${bb}/scripts/test-times.json`, '{}');
  write(`${bb}/scripts/allowed-skips.json`, JSON.stringify(allowed));
  write(`${bb}/package.json`, '{"type":"module"}');
  mkdirSync(join(tree, 'plugins/roam-plugin-exosurface/demo'), { recursive: true });
  for (const file of [`${bb}/scripts/check`, `${bb}/scripts/test-parts.ts`, `${bb}/test/gate-parts-stub.ts`, ...roamScript]) copyFileSync(join(repo, file), join(tree, file));
  symlinkSync(join(repo, bb, 'node_modules'), join(tree, bb, 'node_modules'), 'dir');
  mkdirSync(join(tree, 'bin'));
  for (const tool of ['just', 'node', 'pnpm']) {
    const real = tool === 'node' ? `case $1 in */test-parts.ts) exec '${process.execPath}' "$@" ;; esac\n` : '';
    writeFileSync(join(tree, 'bin', tool), `#!/bin/sh\n${real}exec '${process.execPath}' '${join(tree, bb, 'test/gate-parts-stub.ts')}' ${tool} "$@"\n`, { mode: 0o755 });
  }
  const env = cleanEnv({ PATH: `${join(tree, 'bin')}:${process.env['PATH'] ?? ''}`, GATE_LOG: join(tree, 'log'), GATE_MIRROR: tree, EXOSURFACE_CHECK_LOCK: join(tree, 'lock') });
  delete env['NODE_TEST_CONTEXT'];
  return (...args: string[]) => spawnSync(join(tree, bb, 'scripts/check'), args, { env, encoding: 'utf8', timeout: 60_000 });
}

void test('gate-parts: a skipped test makes its part red and is named with its reason, unless it is on the list; a listed one that is not skipped is red too', t => {
  const bb = 'bb-plugin-exosurface/test', roam = 'roam-plugin-exosurface/test';
  const skipped = (name: string, why: string) => `test('${name}', { skip: '${why}' }, () => {});`;
  const runs = (name: string) => `test('${name}', () => {});`;
  const fails = `throw new Error('fails')`;
  const list = 'on the list plugins/bb-plugin-exosurface/scripts/allowed-skips.json, but';
  /** Each file is alone in its part, so as many of a plugin as it has parts. What its part says of it in red; nothing when it is green. */
  const cases: Record<string, [body: string, ...red: string[]]> = {
    [`${bb}/runs.test.ts`]: [runs('one')],
    [`${bb}/planted.test.ts`]: [skipped('planted in BB', 'no such tool'), 'planted in BB (no such tool)'],
    [`${bb}/listed.test.ts`]: [skipped('may skip', 'known')],
    [`${roam}/planted.test.ts`]: [skipped('planted in Pi Roam', 'only when asked'), 'planted in Pi Roam (only when asked)'],
    [`${roam}/as-it-runs.test.ts`]: [`test('gives up', (t) => { t.skip('not today'); });`, 'gives up (not today)'],
    [`${roam}/group.test.ts`]: [`describe('a group', { skip: 'all of it' }, () => { ${runs('inner')} });`, 'a group (all of it)'],
    // node takes a test marked todo for passed, also one that fails.
    [`${roam}/todo.test.ts`]: [`test('put off', { todo: 'next week' }, () => { ${fails}; }); test('puts itself off', (t) => { t.todo(); ${fails}; });`,
      'put off (todo: next week)', 'puts itself off (todo: no reason given)'],
    [`${roam}/listed.test.ts`]: [`${skipped('may skip', 'known')} ${runs('one')}`],
    [`${roam}/not-all.test.ts`]: [`${skipped('may skip', 'known')} ${skipped('another', 'new')}`, 'another (new)'],
    [`${roam}/listed-runs.test.ts`]: [runs('may skip'), `may skip: ${list} it ran`],
    [`${roam}/listed-gone.test.ts`]: [runs('one'), `may skip: ${list} there is no such test`],
    [`${roam}/runs.test.ts`]: [runs('one')],
    [`${roam}/two.test.ts`]: [`${skipped('first', 'no such tool')} ${skipped('second', 'only when asked')}`, 'first (no such tool)', 'second (only when asked)'],
  };
  const listed = Object.keys(cases).filter((file) => /listed|not-all/u.test(file)).map((file) => ({ file: `plugins/${file}`, reason: 'known', instead: 'a demo', tests: ['may skip'] }));
  const bodies = Object.fromEntries(Object.entries(cases).map(([file, [body]]) => [file, body]));
  const gate = treeWithTests(t, bodies, listed);
  const parts = [...gate('--split').stdout.matchAll(/^(\S+): .*, 1 files\n.* {2}(\S+)$/gmu)].map(([, part = '', file = '']) => ({ part, file: `${part.startsWith('bb') ? 'bb' : 'roam'}-plugin-exosurface/${file}` }));
  assert.deepEqual(parts.map(({ file }) => file).sort(), Object.keys(cases).sort());
  for (const { part, file } of parts) {
    const { status, stdout, stderr } = gate('--part', part);
    const [, ...red] = cases[file] ?? [''];
    assert.equal(status === 0, red.length === 0, `${file}: exit ${String(status)}\n${stdout}${stderr}`);
    assert.deepEqual(stdout.split('\n').filter((line) => line.startsWith('skipped tests: RED')), red.map((one) => `skipped tests: RED plugins/${file}: ${one}`));
  }
  const partOf = (file: string) => parts.find((one) => one.file === file)?.part ?? '';
  const emptyList = treeWithTests(t, bodies, []);
  const [runsAll, skips] = [`${bb}/runs.test.ts`, `${bb}/listed.test.ts`].map((file) => emptyList('--part', partOf(file)));
  assert.equal(runsAll?.status, 0, `nothing listed, nothing skipped: ${String(runsAll?.stdout)}`);
  assert.notEqual(skips?.status, 0, 'nothing listed, one skipped');
  assert.match(String(skips?.stdout), /skipped tests: RED .*listed\.test\.ts: may skip \(known\)/u);
  const gone = treeWithTests(t, bodies, [...listed, { file: 'plugins/removed.test.ts', reason: 'known', instead: 'a demo', tests: ['may skip'] }])('--part', 'bb-tests-1/3');
  assert.notEqual(gone.status, 0, 'a listed file that is not there');
  assert.match(gone.stdout, /removed\.test\.ts/u);
});

void test('gate-parts: the workflow job `check` waits for every other job and passes only when each succeeded and all name the same earlier run, or none', t => {
  const { jobs } = z.object({ jobs: z.record(z.string(), z.object({
    if: z.string().optional(), needs: z.union([z.string(), z.array(z.string())]).optional(), steps: z.array(z.object({ run: z.string().optional() })),
  })) }).parse(parse(readFileSync(join(repo, '.github/workflows/ci.yml'), 'utf8')));
  const { check, ...others } = jobs;
  assert.ok(check);
  assert.equal(check.if, 'always()');
  assert.deepEqual([check.needs ?? []].flat().sort(), Object.keys(others).sort());
  const home = mkdtempSync(join(tmpdir(), 'gate-verdict-'));
  t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const output = join(home, 'output');
  const all = '["static","bb-tests-1/2"]';
  type Needs = Record<string, { result: string; outputs: Record<string, string> }>;
  /** What each job hands over when all is well: a full run, and one that took run 7. */
  const needs = (outputs: Record<string, string>, taken: Record<string, string>): Needs => Object.fromEntries(Object.keys(others).map((name) =>
    [name, { result: 'success', outputs: name === 'parts' ? outputs : ['gate', 'packaging'].includes(name) ? taken : {} }]));
  const record = 'tested-content-x';
  const taken = 'https://github.com/owner/exo/actions/runs/7';
  const full = () => needs({ parts: all, taken: '', record }, {});
  const short = () => needs({ parts: '["taken from 7"]', taken, record: '' }, { taken });
  /** The verdict on them, and the record it leaves. */
  const verdict = (given: Needs) => {
    writeFileSync(output, '');
    const { status } = spawnSync('bash', ['-e', '-c', check.steps.map((step) => step.run ?? '').join('\n')], { env: { ...process.env, NEEDS: JSON.stringify(given), GITHUB_OUTPUT: output, RUNNER_TEMP: home } });
    return { green: status === 0, record: /^record=(.+)$/mu.exec(readFileSync(output, 'utf8'))?.[1] };
  };
  const red = { green: false, record: undefined };
  assert.deepEqual(verdict(full()), { green: true, record });
  assert.deepEqual(verdict(short()), { green: true, record: undefined }, 'a short run records nothing');
  assert.deepEqual(verdict({}), red, 'no results');
  for (const [kind, run] of Object.entries({ full, short })) for (const name of Object.keys(others)) for (const result of ['failure', 'cancelled', 'skipped']) {
    const given = run();
    given[name] = { result, outputs: given[name]?.outputs ?? {} };
    assert.deepEqual(verdict(given), red, `${kind}, ${name} ${result}`);
  }
  const other = `${taken}0`;
  const unfit: Record<string, Needs> = {
    'gate took a run, parts none': { ...full(), gate: { result: 'success', outputs: { taken } } },
    'packaging took a run, parts none': { ...full(), packaging: { result: 'success', outputs: { taken } } },
    'gate names another run': { ...short(), gate: { result: 'success', outputs: { taken: other } } },
    'packaging names another run': { ...short(), packaging: { result: 'success', outputs: { taken: other } } },
    'gate names none': { ...short(), gate: { result: 'success', outputs: {} } },
    'packaging names none': { ...short(), packaging: { result: 'success', outputs: {} } },
    'a run taken, the parts named': needs({ parts: all, taken }, { taken }),
    'a run taken, another in the name': needs({ parts: '["taken from 70"]', taken }, { taken }),
    'a run in the name, none taken': needs({ parts: '["taken from 7"]', record }, {}),
    'no parts': needs({ parts: '[]', record }, {}),
    'a run taken and a record': needs({ parts: '["taken from 7"]', taken, record }, { taken }),
  };
  for (const [name, given] of Object.entries(unfit)) assert.deepEqual(verdict(given), red, name);
});
