// Behaviour parity of the demo scenarios (plugins/bb-plugin-exosurface/demo/surfaces.ts SCENARIOS), old ref vs this
// checkout. Usage: node scripts/scenario-parity.ts <old-ref> [scenario ...]   (no scenario: every one in SCENARIOS)
// The old side is a complete tree of <old-ref> (git archive, frozen pnpm install on the shared store, ./scripts/build),
// kept on disk, never in RAM-backed /tmp, at ${XDG_CACHE_HOME:-$HOME/.cache}/exosurface/scenario-parity/<sha> and shared
// by every worktree: built once under a lock (flock on <sha>.lock) into a sibling <sha>.building dir, then renamed into
// place, so a caller sees the whole tree or none; afterwards only read. Remove one: rm -rf that <sha> dir. This checkout
// is built too. Each scenario runs old then new, one at a time, as the leader of its own process group, bounded to 300 s
// (then SIGTERM to the group, SIGKILL 10 s later). Stdout and exit code are compared after volatile fields (the two
// roots, temp and run dirs, pids, element tag suffixes, elapsed times) are replaced in the positions they are printed
// (`volatile` below); exit 1 names each scenario that differs. The run folder, beside the cache (runs/), holds each
// side's raw stdout (<scenario>.<side>.raw) and the normalized text compared: removed when every scenario is SAME,
// kept and printed on a DIFF or an error.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '..');
const demo = 'plugins/bb-plugin-exosurface/demo';
const [ref, ...picked] = process.argv.slice(2);
if (!ref) { console.error('usage: node scripts/scenario-parity.ts <old-ref> [scenario ...]'); process.exit(2); }
const sha = execFileSync('git', ['rev-parse', '--verify', `${ref}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();


const cache = join(process.env['XDG_CACHE_HOME'] ?? join(homedir(), '.cache'), 'exosurface', 'scenario-parity');
const bounds = { ...process.env, GOMAXPROCS: '2', NODE_OPTIONS: '--max-old-space-size=1536' };

/** The old tree, installed and built once per commit for every caller: under flock, into <sha>.building, then renamed. */
function oldTree(): string {
  const root = join(cache, sha);
  if (existsSync(root)) return root;
  mkdirSync(cache, { recursive: true });
  // Under the lock a <sha>.building left by a killed build is stale: removed first. A caller that waited finds the tree.
  const build = 'exec 9>"$2.lock" && flock 9 && { test -d "$2" && exit 0; rm -rf "$3"; mkdir "$3" && git -C "$1" archive "$4" | tar -x -C "$3" && cd "$3" ' +
    '&& pnpm install --frozen-lockfile --reporter=silent && ./scripts/build >/dev/null && cd / && mv "$3" "$2"; }';
  execFileSync('sh', ['-c', build, 'sh', repo, root, `${root}.building`, sha], { stdio: 'inherit', env: bounds });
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
/** stdout with each root, run and temp dir, then each volatile field in its position, replaced by a placeholder. */
function normalize(text: string, root: string): string {
  const paths = text.split(root).join('<root>').split(out).join('<run>').split(tmpdir()).join('<tmp>').replace(/<(tmp|run)>\/[\w.-]+/g, '<$1>/<dir>');
  return volatile.reduce((t, [pattern, placeholder]) => t.replace(pattern, placeholder), paths);
}

const old = oldTree();
console.log(`old ${sha.slice(0, 7)}: ${old}`);
mkdirSync(join(cache, 'runs'), { recursive: true });
const out = mkdtempSync(join(cache, 'runs', `${sha.slice(0, 7)}-`));
const differ: string[] = [];
try {
  // This checkout's build, under its own worktree's lock: two runs in one checkout never rebuild it at once.
  const lock = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'scenario-parity-build.lock'], { cwd: repo, encoding: 'utf8' }).trim();
  execFileSync('sh', ['-c', 'exec 9>"$1" && flock 9 && exec "$2"', 'sh', lock, join(repo, 'scripts/build')], { cwd: repo, stdio: ['ignore', 'ignore', 'inherit'] });
  const names = picked.length ? picked : scenarios(repo);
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
  if (differ.length === 0) {
    rmSync(out, { recursive: true, force: true });
    console.log(`all ${String(names.length)} scenarios equal (${sha.slice(0, 7)} vs this checkout)`);
  }
} catch (error) {
  console.error(`scenario-parity: ${error instanceof Error ? error.message : String(error)}; outputs kept: ${out}`);
  process.exit(2);
}
if (differ.length) {
  for (const name of differ) console.error(`differs: ${name} (diff ${join(out, `${name}.old`)} ${join(out, `${name}.new`)})`);
  console.error(`outputs kept: ${out}`);
  process.exit(1);
}
