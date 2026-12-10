// Behaviour parity of the demo scenarios (plugins/bb-plugin-exosurface/demo/surfaces.ts SCENARIOS), old ref vs this
// checkout. Usage: node scripts/scenario-parity.ts <old-ref> [scenario ...]   (no scenario: every one in SCENARIOS)
// The old side is a complete tree of <old-ref> (git archive, frozen pnpm install on the shared store, ./scripts/build)
// under $TMPDIR/scenario-parity/<sha>, kept for reruns; this checkout is built too. Each scenario runs old then new, one
// at a time, as the leader of its own process group, bounded to 300 s (then SIGTERM to the group, SIGKILL 10 s later).
// Stdout and exit code are compared after volatile text (temp paths, the two roots, pids, ids, timings) is normalized;
// exit 1 names each scenario that differs, with both normalized outputs under the run folder it prints.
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

/** Text that differs run to run: each root and temp path, pids, uuids, a bundle's element tag suffix, times, padding. */
function normalize(text: string, root: string): string {
  return text.split(root).join('<root>').split(tmpdir()).join('<tmp>')
    .replace(/<tmp>\/[\w.-]+/g, '<tmp>/<dir>')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\b(pid|pi|PID) \d+/g, '$1 <n>')
    .replace(/\b(a2ui-[a-z0-9-]+)-x[0-9a-z]+\b/g, '$1-x<id>')
    .replace(/\d+(\.\d+)?\s*(ms|s)\b/g, '<n>$2')
    .replace(/\d+->/g, '<n>->')
    .replace(/\b1\d{12}\b/g, '<epoch>')
    .replace(/[ \t]+/g, ' ');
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
