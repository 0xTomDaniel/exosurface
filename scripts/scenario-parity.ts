// Behaviour parity of the demo scenarios (plugins/bb-plugin-exosurface/demo/surfaces.ts SCENARIOS), old ref vs this
// checkout. Usage: node scripts/scenario-parity.ts <old-ref> [scenario ...]   (no scenario: every one in SCENARIOS)
// The old side is a complete tree of <old-ref> (git archive, frozen pnpm install on the shared store, ./scripts/build)
// under $TMPDIR/scenario-parity/<sha>, kept for reruns; this checkout is built too. Each scenario runs old then new, one
// at a time, as the leader of its own process group, bounded to 300 s (then SIGTERM to the group, SIGKILL 10 s later).
// Stdout and exit code are compared after volatile fields (the two roots, temp dirs, pids, element tag suffixes, elapsed
// times) are replaced in the positions they are printed (`volatile` below); exit 1 names each scenario that differs.
// The run folder it prints keeps each side's raw stdout (<scenario>.<side>.raw) beside the normalized text compared.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const demo = 'plugins/bb-plugin-exosurface/demo';
const [ref, ...picked] = process.argv.slice(2);
if (!ref) { console.error('usage: node scripts/scenario-parity.ts <old-ref> [scenario ...]'); process.exit(2); }
const sha = execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
const bounds = { ...process.env, GOMAXPROCS: '2', NODE_OPTIONS: '--max-old-space-size=1536' };

/** The old tree, installed and built once per commit. */
function oldTree(): string {
  const root = join(tmpdir(), 'scenario-parity', sha), ready = join(root, '.parity-ready');
  if (existsSync(ready)) return root;
  mkdirSync(root, { recursive: true });
  execFileSync('sh', ['-c', 'git -C "$1" archive "$2" | tar -x -C "$3"', 'sh', repo, sha, root], { stdio: 'inherit' });
  execFileSync('pnpm', ['install', '--frozen-lockfile', '--reporter=silent'], { cwd: root, stdio: 'inherit', env: bounds });
  execFileSync(join(root, 'scripts/build'), { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
  writeFileSync(ready, `${sha}\n`);
  return root;
}

/** The scenario names, as SCENARIOS lists them in the usage line (demo/surfaces with no scenario exits 2 printing it). */
function scenarios(root: string): string[] {
  try { execFileSync(join(root, demo, 'surfaces'), { encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] }); } catch (error) {
    const usage = /usage: demo\/surfaces <([^>]+)>/.exec(error instanceof Error && 'stderr' in error ? String(error.stderr) : '');
    if (usage?.[1]) return usage[1].split('|');
  }
  throw new Error(`no usage line from ${root}/${demo}/surfaces`);
}

/** One bounded run: its own process group, killed whole on timeout; stdout and exit code (124 on timeout). */
function run(root: string, scenario: string, cwd: string): Promise<{ stdout: string; code: number }> {
  return new Promise(done => {
    const child = spawn(join(root, demo, 'surfaces'), [scenario], { cwd, env: bounds, detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
    const group = -(child.pid ?? 0);
    let stdout = '', timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => { stdout += chunk; });
    const kill = (signal: NodeJS.Signals) => { try { process.kill(group, signal); } catch { /* group already gone */ } };
    const timer = setTimeout(() => { timedOut = true; kill('SIGTERM'); setTimeout(() => { kill('SIGKILL'); }, 10_000).unref(); }, 300_000);
    child.on('close', code => { clearTimeout(timer); kill('SIGKILL'); done({ stdout, code: timedOut ? 124 : code ?? 1 }); });
  });
}

// Text that differs run to run, each only in the position demo/surfaces.ts prints it; all other text, product durations
// (a CSS animation's 1.6s) and padding included, is compared as printed.
const volatile: [RegExp, string][] = [
  [/\b(a2ui-[a-z0-9-]+)-x[0-9a-z]+\b/g, '$1-x<id>'], // a bundle's custom element tag suffix, random per build
  [/^ *\d+ms(?= {2})/gm, '<elapsed>'], // a scenario clock stamp opening its line: at() is padStart(6) + 'ms'
  [/\bturn +\d+ms -> +\d+ms /g, 'turn <elapsed> -> <elapsed> '], // parallel-threads: a turn's bridge-clock span
  [/(Home's|New surface's) \d+->\d+ms\b/g, '$1 <elapsed>-><elapsed>'], // parallel: each turn's bridge-clock span
  [/\bset-up finished in \d+ ms:/g, 'set-up finished in <elapsed>:'], // first-run: set-up wall time
  [/\bpi \d+\b/g, 'pi <pid>'], // a Pi process id
];
/** stdout with each root and temp dir, then each volatile field in its position, replaced by a placeholder. */
function normalize(text: string, root: string): string {
  const paths = text.split(root).join('<root>').split(tmpdir()).join('<tmp>').replace(/<tmp>\/[\w.-]+/g, '<tmp>/<dir>');
  return volatile.reduce((t, [pattern, placeholder]) => t.replace(pattern, placeholder), paths);
}

const old = oldTree();
console.log(`old ${sha.slice(0, 7)}: ${old}`);
execFileSync(join(repo, 'scripts/build'), { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] });
const names = picked.length ? picked : scenarios(repo);
const out = mkdtempSync(join(tmpdir(), 'scenario-parity-run-'));
const differ: string[] = [];
for (const name of names) {
  const sides: string[] = [];
  for (const [side, root] of [['old', old], ['new', repo]] as const) {
    const cwd = mkdtempSync(join(out, `${name}-${side}-`)), started = Date.now();
    const { stdout, code } = await run(root, name, cwd);
    writeFileSync(join(out, `${name}.${side}.raw`), stdout);
    const text = `${normalize(stdout, root)}exit ${String(code)}\n`;
    writeFileSync(join(out, `${name}.${side}`), text);
    sides.push(text);
    console.log(`  ${name} ${side}: exit ${String(code)} in ${String(Math.round((Date.now() - started) / 1000))} s`);
  }
  const same = sides[0] === sides[1];
  if (!same) differ.push(name);
  console.log(`${same ? 'SAME' : 'DIFF'} ${name}`);
}
console.log(`outputs: ${out}`);
if (differ.length) {
  for (const name of differ) console.error(`differs: ${name} (diff ${join(out, `${name}.old`)} ${join(out, `${name}.new`)})`);
  process.exit(1);
}
console.log(`all ${String(names.length)} scenarios equal (${readFileSync(join(old, '.parity-ready'), 'utf8').trim().slice(0, 7)} vs this checkout)`);
