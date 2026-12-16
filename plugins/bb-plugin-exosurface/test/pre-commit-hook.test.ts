// The commit hook as git runs it (owner ruling 2026-12-16, #317): a real `git commit` in a disposable repository
// holding this repo's .githooks/pre-commit, scripts/pre-commit.ts and justfile, its standards recipes and `check`
// replaced by stubs that log their name, the worktree root and the staged view they see. Expected logs are literals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { cleanEnv, git } from './gate-fixture.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const stubbed = ['check', 'check-source-integrity', 'check-languages', 'check-scripts', 'check-ts', 'check-arch', 'check-dead-code', 'check-specs'];
// Each stub logs from a subdirectory: a hook's GIT_DIR left in place would make git take that subdirectory as the root.
const stub = (name: string) => `${name}:\n    @cd scripts && echo "${name} $(git rev-parse --show-toplevel) $(git diff --cached --name-only | paste -sd, -)" >> "$FAST_LOG"; [[ "\${FAIL_STEP:-}" != ${name} ]]\n`;

function hookRepo(t: { after: (f: () => void) => void }) {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'pre-commit-hook-'))); t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const root = join(home, 'main');
  mkdirSync(join(root, '.githooks'), { recursive: true }); mkdirSync(join(root, 'scripts'));
  git(home, 'init', '-q', 'main');
  for (const file of ['.githooks/pre-commit', 'scripts/pre-commit.ts']) copyFileSync(join(repoRoot, file), join(root, file));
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
