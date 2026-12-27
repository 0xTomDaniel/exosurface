// The commit hook as git runs it (owner ruling 2026-12-16, #317): a real `git commit` in a disposable repository
// holding this repo's .githooks/pre-commit, scripts/pre-commit.ts and justfile, its standards recipes and `check`
// replaced by stubs that log their name, the worktree root and the staged view they see. Expected logs are literals.
// The same repository runs `just fast` for the pinned Node rule (#398).
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cleanEnv, git } from './gate-fixture.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
delete process.env['EXO_FAST_RUNNER']; // the caller's own runner is not these tests'
const stubbed = ['check', 'check-source-integrity', 'check-languages', 'check-scripts', 'check-ts', 'check-arch', 'check-dead-code', 'check-specs'];
// Each stub logs from a subdirectory: a hook's GIT_DIR left in place would make git take that subdirectory as the root.
const stub = (name: string) => `${name}:\n    @cd scripts && echo "${name} $(git rev-parse --show-toplevel) $(git diff --cached --name-only | paste -sd, -)" >> "$FAST_LOG"; [[ "\${FAIL_STEP:-}" != ${name} ]]\n`;

function hookRepo(t: TestContext) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'pre-commit-hook-'))); t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const root = join(home, 'main');
  mkdirSync(join(root, '.githooks'), { recursive: true }); mkdirSync(join(root, 'scripts'));
  git(home, 'init', '-q', 'main');
  for (const file of ['.githooks/pre-commit', 'scripts/pre-commit.ts', 'mise.toml']) copyFileSync(join(repoRoot, file), join(root, file));
  writeFileSync(join(root, 'justfile'), `${readFileSync(join(repoRoot, 'justfile'), 'utf8')}\nset allow-duplicate-recipes\n\n${stubbed.map(stub).join('\n')}`);
  git(root, 'config', 'core.hooksPath', '.githooks');
  git(root, 'add', '-A'); git(root, 'commit', '-q', '--no-verify', '-m', 'fixture');
  const log = join(home, 'log');
  const commit = (cwd: string, extra: NodeJS.ProcessEnv, ...args: string[]) =>
    spawnSync('git', ['commit', '-q', '-m', 'change', ...args], { cwd, env: cleanEnv({ FAST_LOG: log, ...extra }), encoding: 'utf8', timeout: 60_000 });
  const logged = () => existsSync(log) ? readFileSync(log, 'utf8') : '';
  return { home, root, commit, logged };
}

void test('hook: a writer commit in a linked worktree runs the fast tier at the worktree root on the commit\'s staged view, never just check', t => {
  const { home, root, commit, logged } = hookRepo(t);
  const linked = join(home, 'linked');
  git(root, 'worktree', 'add', '-q', '-b', 'linked', linked, 'HEAD');
  writeFileSync(join(linked, 'a.ts'), 'export const a = 1;\n'); writeFileSync(join(linked, 'b.ts'), 'export const b = 1;\n');
  git(linked, 'add', 'a.ts', 'b.ts');
  // `git commit -- a.ts` commits a.ts alone from a temporary index: the hook's GIT_INDEX_FILE is the only view holding just it.
  const result = commit(linked, { OCTO_FEATHER_ROLE: 'implementer' }, '--', 'a.ts');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(logged(), ['check-source-integrity', 'check-languages', 'check-scripts', 'check-dead-code', 'check-specs']
    .map(name => `${name} ${linked} a.ts\n`).join(''));
  assert.match(result.stderr, /^fast: step check-source-integrity$/mu);
  assert.match(result.stderr, /^fast: ok$/mu);
  assert.equal(git(linked, 'log', '-1', '--format=%s'), 'change\n');
});

void test('hook: a failing fast step blocks a writer commit, naming the step', t => {
  const { root, commit, logged } = hookRepo(t);
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n'); git(root, 'add', 'a.ts');
  const result = commit(root, { OCTO_FEATHER_ROLE: '', FAIL_STEP: 'check-dead-code' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^fast: FAILED step check-dead-code \(exit 1\)$/mu);
  assert.equal(logged(), ['check-source-integrity', 'check-languages', 'check-scripts', 'check-dead-code'].map(name => `${name} ${root} a.ts\n`).join(''));
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'fixture\n');
});

void test('hook: a machine commit prints one skip line and runs no recipe', t => {
  const { root, commit, logged } = hookRepo(t);
  writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n'); git(root, 'add', 'a.ts');
  const result = commit(root, { OCTO_FEATHER_ROLE: 'supervisor' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "pre-commit: fast tier skipped: OCTO_FEATHER_ROLE=supervisor: a machine commit, not a writer's\n");
  assert.equal(logged(), '');
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'change\n');
});

// EXO_FAST_RUNNER (#502): a commit whose fast tier is handed to a stand-in runner, a sh script that logs the command it
// got and the checkout it was given, then does BODY. TMPDIR is the fixture's own: what a run leaves there is seen.
const staged = ['check-source-integrity', 'check-languages', 'check-scripts', 'check-dead-code', 'check-specs'];
function runnerRepo(t: TestContext, body: string) {
  const repo = hookRepo(t);
  const runner = join(repo.home, 'runner'); const got = join(repo.home, 'got'); const tmp = join(repo.home, 'tmp'); mkdirSync(tmp);
  writeFileSync(runner, `#!/bin/sh
opt=$1; dir=$2; shift 2
{ echo "$opt $*"; env | grep -E '^GIT_(DIR|INDEX_FILE|PREFIX)='; git -C "$dir" diff --name-status HEAD^ HEAD; git -C "$dir" status --porcelain; ls "$dir"; cat "$dir/a.ts"; } > '${got}'
${body}
`); chmodSync(runner, 0o755);
  writeFileSync(join(repo.root, 'a.ts'), 'export const a = 1;\n'); git(repo.root, 'add', 'a.ts');
  const env = { OCTO_FEATHER_ROLE: 'implementer', EXO_FAST_RUNNER: `${runner} --opt`, TMPDIR: tmp };
  return { ...repo, tmp, env, got: () => readFileSync(got, 'utf8'), change: (extra: NodeJS.ProcessEnv = {}, ...args: string[]) => repo.commit(repo.root, { ...env, ...extra }, ...args),
    subject: () => git(repo.root, 'log', '-1', '--format=%s').trim(),
    nothingLeft: () => { assert.deepEqual(readdirSync(tmp), []); assert.equal(git(repo.root, 'worktree', 'list').trim().split('\n').length, 1); } };
}
const green = 'echo "fast: ok"';

void test('runner: green there makes the commit, no step runs here, and it got the committed tree alone', t => {
  const { root, change, got, logged, subject, nothingLeft } = runnerRepo(t, green);
  writeFileSync(join(root, 'b.ts'), 'export const b = 1;\n'); git(root, 'add', 'b.ts'); writeFileSync(join(root, 'c.ts'), 'export const c = 1;\n');
  const result = change({}, '--', 'a.ts');
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /^fast: ok$/mu);
  assert.match(result.stderr, /^pre-commit: fast tier ran through EXO_FAST_RUNNER: green$/mu);
  assert.equal(got(), '--opt just fast\nA\ta.ts\na.ts\njustfile\nmise.toml\nscripts\nexport const a = 1;\n');
  assert.equal(git(root, 'show', '--format=%s', '--name-only').trim(), 'change\n\na.ts');
  assert.equal(logged(), ''); assert.equal(subject(), 'change'); nothingLeft();
});

void test('runner: it gets the staged content, not the edit made since', t => {
  const { root, change, got } = runnerRepo(t, green);
  writeFileSync(join(root, 'a.ts'), 'export const a = 2;\n');
  assert.equal(change().status, 0);
  assert.match(got(), /^export const a = 1;$/mu);
});

for (const [name, body, why] of [
  ['red', 'echo "fast: ok"; exit 3', 'it ended with 3'],
  ['killed by a signal', 'echo "fast: ok"; kill -KILL $$', 'it ended with SIGKILL'],
  ['exit 0 without the line fast: ok', 'echo "not fast: ok"', 'exit 0 without the line fast: ok, so no run is shown'],
] as const) void test(`runner: ${name} refuses the commit`, t => {
  const { change, logged, subject, nothingLeft } = runnerRepo(t, body);
  const result = change();
  assert.equal(result.status, 1);
  assert.ok(result.stderr.includes(`pre-commit: refused: EXO_FAST_RUNNER: ${why}\n`), result.stderr);
  assert.equal(logged(), ''); assert.equal(subject(), 'fixture'); nothingLeft();
});

void test('runner: one that is not found refuses the commit', t => {
  const { home, change, logged, subject, nothingLeft } = runnerRepo(t, green);
  const result = change({ EXO_FAST_RUNNER: join(home, 'missing') });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^pre-commit: refused: EXO_FAST_RUNNER: it ended with 127$/mu);
  assert.equal(logged(), ''); assert.equal(subject(), 'fixture'); nothingLeft();
});

void test('runner: 75 runs just fast here on the staged view, and that result counts, green and red', t => {
  const { root, change, logged, subject, nothingLeft } = runnerRepo(t, 'exit 75');
  const red = change({ FAIL_STEP: 'check-source-integrity' });
  assert.equal(red.status, 1); assert.equal(subject(), 'fixture'); nothingLeft();
  const result = change();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /^pre-commit: no result through EXO_FAST_RUNNER \(exit 75\): just fast runs here$/mu);
  assert.equal(logged(), ['check-source-integrity', ...staged].map(name => `${name} ${root} a.ts\n`).join(''));
  assert.equal(subject(), 'change'); nothingLeft();
});

void test('runner: an index changed during the run refuses the commit', t => {
  const { change, logged, subject, nothingLeft } = runnerRepo(t, `echo 1 > b.ts; git add b.ts; ${green}`);
  const result = change();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^pre-commit: refused: the index changed during the run: its tree is no longer the one checked$/mu);
  assert.equal(logged(), ''); assert.equal(subject(), 'fixture'); nothingLeft();
});

void test('runner: its output streams, and a signal to the hook refuses the commit, ends the runner and removes the checkout', async t => {
  // The hook is the runner's parent: its pid reaches the test only if the line streams while the runner still runs.
  const { root, env, subject, nothingLeft } = runnerRepo(t, 'echo "pids $PPID $$"; exec sleep 30');
  const commit = spawn('git', ['commit', '-q', '-m', 'change'], { cwd: root, env: cleanEnv(env), stdio: ['ignore', 'ignore', 'pipe'], timeout: 20_000 });
  const pids: number[] = []; let said = '';
  commit.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    said += chunk;
    const found = /^pids (\d+) (\d+)$/mu.exec(said);
    if (found && pids.length === 0) { pids.push(Number(found[1]), Number(found[2])); process.kill(Number(found[1]), 'SIGTERM'); }
  });
  const status = await new Promise(done => commit.once('close', done));
  assert.equal(status, 1, said); assert.equal(pids.length, 2, said);
  assert.throws(() => process.kill(Number(pids[1]), 0), { code: 'ESRCH' });
  assert.equal(subject(), 'fixture'); nothingLeft();
});

void test('runner: an empty EXO_FAST_RUNNER is none: just fast runs here, with no line on it', t => {
  const { root, change, logged } = runnerRepo(t, green);
  const result = change({ EXO_FAST_RUNNER: '' });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stderr, /^pre-commit:/mu);
  assert.equal(logged(), staged.map(name => `${name} ${root} a.ts\n`).join(''));
});

// A caller's PATH whose first dir holds another Node and a stand-in pnpm; check-specs logs which of each it gets.
function otherNodeFirst(t: TestContext) {
  const repo = hookRepo(t);
  const bin = join(repo.home, 'bin'); mkdirSync(bin);
  writeFileSync(join(bin, 'node'), '#!/bin/sh\necho v22.23.3\n'); chmodSync(join(bin, 'node'), 0o755);
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\necho stand-in pnpm\n'); chmodSync(join(bin, 'pnpm'), 0o755);
  writeFileSync(join(repo.root, 'justfile'), `${readFileSync(join(repo.root, 'justfile'), 'utf8')}\ncheck-specs:\n    @echo "node $(node --version), $(pnpm --version)" >> "$FAST_LOG"\n`);
  const fast = () => spawnSync('just', ['fast'], { cwd: repo.root, env: cleanEnv({ FAST_LOG: join(repo.home, 'log'), PATH: `${bin}:${process.env['PATH'] ?? ''}` }), encoding: 'utf8', timeout: 60_000 });
  return { ...repo, fast };
}

void test('pinned-node: just fast runs on the Node mise.toml pins and prints it, with another Node first on the caller\'s PATH; the caller\'s other tools still win', t => {
  const { fast, logged } = otherNodeFirst(t);
  const result = fast();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(logged().split('\n').at(-2), 'node v26.15.1, stand-in pnpm');
  assert.match(result.stdout, /^fast: node v26\.15\.1$/mu);
});

void test('pinned-node: just fast refuses with one line naming the fix when the pinned Node is not installed, and runs no step', t => {
  const { root, fast, logged } = otherNodeFirst(t);
  writeFileSync(join(root, 'mise.toml'), '[tools]\nnode = "26.0.99"\n');
  const result = fast();
  assert.equal(result.status, 1);
  assert.equal(result.stderr, 'just: the pinned Node 26.0.99 (mise.toml) is not installed; run: just setup\n');
  assert.equal(logged(), '');
});
