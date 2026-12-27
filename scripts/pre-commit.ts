// The git hook's rule (.githooks/pre-commit), from the octo-feather TypeScript template: `just fast` only for a
// writer's commit, else one line saying why it skipped (which tier runs where: AGENTS.md Commands). It cannot stop
// an agent whose environment lost OCTO_FEATHER_ROLE (taken for a maintainer), nor --no-verify.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const writers = ['', 'implementer', 'corrector']; // OCTO_FEATHER_ROLE unset: a maintainer
const inProgress = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD'];

function skipped(): string | undefined {
  const role = process.env['OCTO_FEATHER_ROLE'] ?? '';
  if (!writers.includes(role)) return `OCTO_FEATHER_ROLE=${role}: a machine commit, not a writer's`;
  // One git call for the three paths; outside a repo it fails: no operation in progress.
  const p = spawnSync('git', ['rev-parse', ...inProgress.flatMap(h => ['--git-path', h])], { encoding: 'utf8' });
  const paths = p.status === 0 ? p.stdout.split('\n') : [];
  const head = inProgress.find((_, i) => paths[i] !== undefined && existsSync(paths[i]));
  return head === undefined ? undefined : `${head}: a merge, cherry-pick or revert in progress is a machine commit`;
}

function refuse(reason: string): never {
  process.stderr.write(`pre-commit: refused: ${reason}\n`);
  process.exit(1);
}

// `$EXO_FAST_RUNNER DIR just fast` (#502), where it is set: DIR is a throwaway clone, borrowing this repository's
// objects, whose HEAD holds the tree being committed. Returns when that run was green (true) or gave no result
// (exit 75, false); any other end refuses the commit.
async function ranElsewhere(): Promise<boolean> {
  const outside = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const git = (args: string[], env: NodeJS.ProcessEnv = process.env) => execFileSync('git', args, { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  const tree = git(['write-tree']); // the hook's own index view: GIT_INDEX_FILE
  const who = { GIT_AUTHOR_NAME: 'pre-commit', GIT_AUTHOR_EMAIL: 'pre-commit@localhost', GIT_COMMITTER_NAME: 'pre-commit', GIT_COMMITTER_EMAIL: 'pre-commit@localhost' };
  const commit = git(['commit-tree', tree, '-p', 'HEAD', '-m', 'the tree being committed'], { ...process.env, ...who });
  const dir = mkdtempSync(join(tmpdir(), 'exo-fast-'));
  const remove = () => { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); };
  process.on('exit', remove); // every way out, a throw included
  let end = () => { /* no runner yet */ };
  const stop = (signal: NodeJS.Signals) => { end(); refuse(`the hook got ${signal}`); };
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  for (const signal of signals) process.on(signal, stop);
  git(['clone', '-q', '--shared', '--no-checkout', '.', dir], outside);
  git(['-C', dir, '-c', 'core.hooksPath=/dev/null', 'checkout', '-q', '--detach', commit], outside);

  const run = spawn('sh', ['-c', 'exec $EXO_FAST_RUNNER "$@"', 'sh', dir, 'just', 'fast'], { env: outside, stdio: ['ignore', 'pipe', 'pipe'] });
  end = () => { run.kill(); };
  let [out, err] = ['', ''];
  run.stdout.setEncoding('utf8').on('data', (text: string) => { out += text; process.stdout.write(text); });
  run.stderr.setEncoding('utf8').on('data', (text: string) => { err += text; process.stderr.write(text); });
  const ended = await new Promise(done => run.once('close', (code, signal) => { done(code ?? signal); }));
  remove();
  for (const signal of signals) process.off(signal, stop); // a run here ends on them as ever
  if (ended === 75) return false;
  if (ended !== 0) refuse(`EXO_FAST_RUNNER: it ended with ${String(ended)}`);
  if (![out, err].some(text => /^fast: ok$/mu.test(text))) refuse('EXO_FAST_RUNNER: exit 0 without the line fast: ok, so no run is shown');
  if (git(['write-tree']) !== tree) refuse('the index changed during the run: its tree is no longer the one checked');
  return true;
}

const why = skipped();
if (why !== undefined) {
  process.stdout.write(`pre-commit: fast tier skipped: ${why}\n`);
  process.exit(0);
}
if ((process.env['EXO_FAST_RUNNER'] ?? '') !== '') {
  if (await ranElsewhere()) {
    process.stdout.write('pre-commit: fast tier ran through EXO_FAST_RUNNER: green\n');
    process.exit(0);
  }
  process.stdout.write('pre-commit: no result through EXO_FAST_RUNNER (exit 75): just fast runs here\n');
}
const run = spawnSync('just', ['fast'], { stdio: 'inherit' });
process.exit(run.status ?? 1);
