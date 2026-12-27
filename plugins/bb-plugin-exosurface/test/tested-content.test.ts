// CI takes an earlier green result when the content is the same (#512): scripts/tested-content, run as ci.yml runs it,
// in real git repositories. Only GitHub's API is played: `gh` is a stand-in that prints the answer a test wrote for a
// path, shaped as the real one (run 52146318008), and fails where there is none.
import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { cleanEnv, git } from './gate-fixture.ts';

const repoRoot = resolve(import.meta.dirname, '../../..');
const script = 'scripts/tested-content';
const gate = 'plugins/bb-plugin-exosurface/scripts/check';
const status = 'docs/specs/page.status.json';
const repo = 'owner/exo';
const ci = '.github/workflows/ci.yml';

/** A repository with one commit, GitHub's side, and the ways to change it. */
function repository(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'tested-content-'));
  t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const root = join(home, 'github');
  const write = (file: string, text: string) => { mkdirSync(dirname(join(root, file)), { recursive: true }); writeFileSync(join(root, file), text); };
  const commit = () => { git(root, 'add', '-A'); git(root, 'commit', '-q', '--allow-empty', '-m', 'x'); return git(root, 'rev-parse', 'HEAD').trim(); };
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'main');
  for (const file of [script, gate]) { write(file, ''); copyFileSync(join(repoRoot, file), join(root, file)); }
  for (const file of [status, 'docs/specs/page.spec.html', 'src/product.ts', 'test/a.test.ts', ci]) write(file, `${file}\n`);
  const run = (cwd: string, args: string[], extra: NodeJS.ProcessEnv = {}) => {
    const { status: code, stdout, stderr } = spawnSync(join(cwd, script), args, { cwd, env: cleanEnv(extra), encoding: 'utf8', timeout: 30_000 });
    return { code, out: stdout.trim(), stderr };
  };
  const content = (rev: string) => { const r = run(root, [rev]); assert.equal(r.code, 0, r.stderr); assert.match(r.out, /^[0-9a-f]{40}$/u); return r.out; };
  return { home, root, write, commit, run, content, first: commit() };
}

void test('tested-content: the same for commits that differ only in status files, and for a merge with the same tree', (t) => {
  const { root, write, commit, content, first } = repository(t);
  const known = content(first);
  git(root, 'checkout', '-q', '-b', 'lane');
  write(status, 'judged\n');
  write('docs/specs/new.status.json', 'judged\n');
  assert.equal(content(commit()), known, 'one changed, one added');
  rmSync(join(root, status));
  assert.equal(content(commit()), known, 'one removed');
  write('src/product.ts', 'built\n');
  const head = commit();
  assert.notEqual(content(head), known);
  git(root, 'checkout', '-q', 'main');
  git(root, 'merge', '-q', '--no-ff', '-m', 'merge', 'lane');
  assert.equal(content('HEAD'), content(head), 'the merge');
});

void test('tested-content: another one when anything else differs', (t) => {
  const { root, write, commit, content, first } = repository(t);
  const seen = new Map([[content(first), 'the first commit']]);
  const at = (file: string) => join(root, file);
  const changes: Record<string, () => void> = {
    'a product file': () => { write('src/product.ts', 'src/product.tz\n'); },
    'a test file': () => { write('test/a.test.ts', 'test/a.test.tz\n'); },
    'the workflow': () => { write(ci, '# \n'); },
    'the gate script': () => { write(gate, '# \n'); },
    'a spec': () => { write('docs/specs/page.spec.html', '<p>\n'); },
    'a file mode': () => { chmodSync(at('src/product.ts'), 0o755); },
    'a rename': () => { renameSync(at('src/product.ts'), at('src/renamed.ts')); },
    'a file beside the status files': () => { write('docs/specs/page.calls.jsonl', '{}\n'); },
    'a status name in a folder below': () => { write('docs/specs/old/page.status.json', '{}\n'); },
    'a status name in another docs/specs': () => { write('plugins/docs/specs/page.status.json', '{}\n'); },
    'a longer name': () => { write('docs/specs/page.status.json.ts', '{}\n'); },
    'a status file that can be run': () => { chmodSync(at(status), 0o755); },
    'a status file that is a link': () => { rmSync(at(status)); symlinkSync('../../src/product.ts', at(status)); },
  };
  for (const [name, change] of Object.entries(changes)) {
    git(root, 'checkout', '-q', '--detach', first);
    change();
    const id = content(commit());
    assert.equal(seen.get(id), undefined, name);
    seen.set(id, name);
  }
});

void test('tested-content: --strip takes from the checkout exactly what the content leaves out', (t) => {
  const { root, write, commit, run } = repository(t);
  write('docs/specs/old/page.status.json', '{}\n');
  commit();
  assert.equal(run(root, ['--strip']).code, 0);
  assert.equal(git(root, 'status', '--porcelain').trim(), `D ${status}`);
});

void test('tested-content: an unknown commit or no argument is an error and prints no content', (t) => {
  const { root, run } = repository(t);
  for (const args of [['no-such-commit'], []]) {
    const r = run(root, args);
    assert.notEqual(r.code, 0);
    assert.equal(r.out, '');
  }
});

interface Answers {
  artifacts: { total_count: number; artifacts: { name: string; expired: boolean; workflow_run: { id: number; repository_id: number; head_repository_id: number } }[] };
  run: { id: number; path: string; event: string; status: string; conclusion: string | null; head_sha: string; repository: { full_name: string }; head_repository: { full_name: string } | null };
  jobs: { total_count: number; jobs: { name: string; conclusion: string | null }[] };
}

/** A green full run of a pull request, recorded; then a commit with only a status file changed, checked out as CI does. */
function recorded(t: TestContext) {
  const r = repository(t);
  git(r.root, 'checkout', '-q', '-b', 'lane');
  r.write('src/product.ts', 'built\n');
  const head = r.commit();
  git(r.root, 'checkout', '-q', '--detach', 'main');
  git(r.root, 'merge', '-q', '--no-ff', '-m', 'merge', 'lane');
  const merge = git(r.root, 'rev-parse', 'HEAD').trim();
  r.write(status, 'judged\n');
  r.commit();
  git(r.root, 'checkout', '-q', '-B', 'next');
  const work = join(r.home, 'work');
  git(r.home, 'clone', '-q', '--depth=1', '--branch=next', `file://${r.root}`, work);
  const bin = join(r.home, 'bin');
  const api = join(r.home, 'api');
  mkdirSync(bin);
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nf="$GH_ANSWERS/$(printf %s "$2" | tr '/?' '__')"\n[ "$1" = api ] && [ -e "$f" ] || { echo '{"message":"Server Error"}'; exit 1; }\nexec cat "$f"\n`);
  chmodSync(join(bin, 'gh'), 0o755);
  const parts = z.array(z.string()).min(1).parse(JSON.parse(spawnSync(join(repoRoot, gate), ['--parts'], { encoding: 'utf8' }).stdout));
  const jobs = ['parts', 'specs', ...parts.map((part) => `gate (${part})`), 'packaging', 'check'].map((name) => ({ name, conclusion: 'success' }));
  const id = r.content(merge);
  const answers = (): Answers => ({
    artifacts: { total_count: 1, artifacts: [{ name: `tested-content-${id}-${merge}`, expired: false, workflow_run: { id: 7, repository_id: 1, head_repository_id: 1 } }] },
    run: { id: 7, path: ci, event: 'pull_request', status: 'completed', conclusion: 'success', head_sha: head, repository: { full_name: repo }, head_repository: { full_name: repo } },
    jobs: { total_count: jobs.length, jobs: structuredClone(jobs) },
  });
  const env = { PATH: `${bin}:${process.env['PATH'] ?? ''}`, GH_ANSWERS: api, GITHUB_REPOSITORY: repo, GITHUB_SERVER_URL: 'https://github.com', GITHUB_WORKFLOW_REF: `${repo}/${ci}@refs/pull/1/merge` };
  /** What --taken says to these answers; a text is sent as it is, null is an API error. */
  const taken = (given: { [K in keyof Answers]: Answers[K] | string | null }, extra: NodeJS.ProcessEnv = {}) => {
    rmSync(api, { recursive: true, force: true });
    mkdirSync(api);
    const paths = { artifacts: 'artifacts_per_page=100', run: 'runs_7', jobs: 'runs_7_jobs_per_page=100' };
    for (const key of ['artifacts', 'run', 'jobs'] as const) {
      const body = given[key];
      if (body !== null) writeFileSync(join(api, `repos_owner_exo_actions_${paths[key]}`), typeof body === 'string' ? body : JSON.stringify(body));
    }
    return r.run(work, ['--taken'], { ...env, ...extra });
  };
  return { ...r, work, env, head, merge, answers, taken };
}
type Recorded = ReturnType<typeof recorded>;

/** Each case spoils one thing of a record that counts: nothing may be taken. */
function refuses(r: Recorded, cases: Record<string, (a: Answers) => { [K in keyof Answers]?: string | null } | undefined>) {
  assert.equal(r.taken(r.answers()).code, 0, 'the unspoiled record counts');
  for (const [name, spoil] of Object.entries(cases)) {
    const answers = r.answers();
    const raw = spoil(answers);
    const { code, out, stderr } = r.taken({ ...answers, ...raw });
    assert.deepEqual([code, out], [1, ''], `${name}: ${stderr}`);
  }
}

void test('tested-content: --taken names the run that tested this content, of a pull request or of a push', (t) => {
  const r = recorded(t);
  const ofPull = r.taken(r.answers());
  assert.deepEqual([ofPull.code, ofPull.out], [0, link], ofPull.stderr);
  const push = r.answers();
  Object.assign(push.run, { event: 'push', head_sha: r.merge });
  assert.equal(r.taken(push).out, link);
  const amongOthers = r.answers();
  const other = (id: number) => ({ name: `tested-content-${r.content(r.merge)}-${r.head}`, expired: false, workflow_run: { id, repository_id: 1, head_repository_id: 1 } });
  amongOthers.artifacts.artifacts = [other(8), ...amongOthers.artifacts.artifacts, other(9)];
  assert.equal(r.taken(amongOthers).out, link, 'a record that does not count hides none that does');
});

void test('tested-content: --taken refuses a record of a run that is not a green full run of this workflow here', (t) => {
  refuses(recorded(t), {
    red: (a) => { a.run.conclusion = 'failure'; return undefined; },
    cancelled: (a) => { a.run.conclusion = 'cancelled'; return undefined; },
    'not ended': (a) => { a.run.status = 'in_progress'; return undefined; },
    'another workflow': (a) => { a.run.path = '.github/workflows/branch.yml'; return undefined; },
    'a fork, by the run': (a) => { a.run.head_repository = { full_name: 'other/exo' }; return undefined; },
    'a fork that is gone': (a) => { a.run.head_repository = null; return undefined; },
    'a fork, by the record': (a) => { for (const x of a.artifacts.artifacts) x.workflow_run.head_repository_id = 2; return undefined; },
    'another event': (a) => { a.run.event = 'workflow_dispatch'; return undefined; },
    partial: (a) => { a.jobs.jobs = a.jobs.jobs.filter(({ name }) => name !== 'gate (static)'); a.jobs.total_count = a.jobs.jobs.length; return undefined; },
    short: (a) => {
      a.jobs.jobs = ['parts', 'specs', 'gate (taken from 6)', 'packaging (taken from 6)', 'check'].map((name) => ({ name, conclusion: 'success' }));
      a.jobs.total_count = a.jobs.jobs.length;
      return undefined;
    },
    'a job skipped': (a) => { for (const job of a.jobs.jobs) if (job.name === 'packaging') job.conclusion = 'skipped'; return undefined; },
    'jobs not all told': (a) => { a.jobs.total_count += 1; return undefined; },
  });
});

void test('tested-content: --taken refuses when there is no record, or a malformed or untrue one', (t) => {
  const r = recorded(t);
  const rename = (name: string) => (a: Answers) => { for (const x of a.artifacts.artifacts) x.name = name; return undefined; };
  const id = r.content(r.merge);
  refuses(r, {
    'no record': (a) => { a.artifacts = { total_count: 0, artifacts: [] }; return undefined; },
    'of other content': rename(`tested-content-${'0'.repeat(40)}-${r.merge}`),
    expired: (a) => { for (const x of a.artifacts.artifacts) x.expired = true; return undefined; },
    'no commit': rename(`tested-content-${id}`),
    'a commit that is a name': rename(`tested-content-${id}-main`),
    'a commit that is an option of git fetch': rename(`tested-content-${id}---upload-pack=touch '${join(r.home, 'ran')}';`),
    'a commit nobody has': rename(`tested-content-${id}-${'1'.repeat(40)}`),
    'a commit the run did not test': rename(`tested-content-${id}-${r.head}`),
    'a commit of other content': (a) => { rename(`tested-content-${id}-${r.first}`)(a); a.run.event = 'push'; a.run.head_sha = r.first; return undefined; },
  });
  assert.equal(existsSync(join(r.home, 'ran')), false, 'a name was run as a command');
});

void test('tested-content: --taken refuses when the API answers with an error, not at all or not readably', (t) => {
  refuses(recorded(t), {
    'records not JSON': () => ({ artifacts: '<html>' }),
    'records of another shape': () => ({ artifacts: '{"artifacts":[{"name":7}]}' }),
    'records unanswered': () => ({ artifacts: null }),
    'records empty': () => ({ artifacts: '' }),
    'run unanswered': () => ({ run: null }),
    'run empty': () => ({ run: '' }),
    'jobs unanswered': () => ({ jobs: null }),
    'jobs empty': () => ({ jobs: '' }),
  });
});

void test('tested-content: a run that is not ci.yml of its own, as one branch.yml started, takes nothing and records nothing', (t) => {
  const r = recorded(t);
  const called = { GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/branch.yml@refs/heads/next` };
  assert.equal(r.taken(r.answers(), called).code, 1);
  const head = git(r.work, 'rev-parse', 'HEAD').trim();
  assert.equal(r.run(r.work, ['--record'], r.env).out, `tested-content-${r.content(r.merge)}-${head}`);
  const none = r.run(r.work, ['--record'], { ...r.env, ...called });
  assert.deepEqual([none.code, none.out], [1, '']);
  assert.ok(existsSync(join(r.work, status)));
});

const workflow = () => z.object({ jobs: z.record(z.string(), z.object({
  name: z.string().optional(), if: z.string().optional(), outputs: z.record(z.string(), z.string()).optional(),
  steps: z.array(z.object({ id: z.string().optional(), if: z.string().optional(), uses: z.string().optional(), run: z.string().optional(), env: z.record(z.string(), z.string()).optional() })),
})) }).parse(parse(readFileSync(join(repoRoot, ci), 'utf8'))).jobs;
const link = 'https://github.com/owner/exo/actions/runs/7';

/** A workflow step's script as GitHub runs it: whether it passed, its outputs and the job summary. */
function step(cwd: string, home: string, script: string | undefined, env: NodeJS.ProcessEnv) {
  assert.ok(script !== undefined);
  const [output, summary] = [join(home, 'output'), join(home, 'summary')];
  for (const file of [output, summary]) writeFileSync(file, '');
  const { status: code, stdout } = spawnSync('bash', ['-e', '-c', script], { cwd, env: cleanEnv({ ...env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary }), encoding: 'utf8', timeout: 30_000 });
  return { green: code === 0, stdout, output: readFileSync(output, 'utf8').trim(), summary: readFileSync(summary, 'utf8') };
}

void test('tested-content: ci.yml hands on the run it took as the one part to show, else all parts and the record', (t) => {
  const jobs = workflow();
  assert.equal(jobs['parts']?.outputs?.['parts'], '${{ steps.content.outputs.parts || steps.parts.outputs.parts }}');
  assert.ok(jobs['specs']?.steps.some(({ run }) => run === 'just check-specs'));
  const r = recorded(t);
  const content = (extra: NodeJS.ProcessEnv = {}) => {
    const ran = step(r.work, r.home, jobs['parts']?.steps.find(({ id }) => id === 'content')?.run, { ...r.env, ...extra });
    assert.ok(ran.green);
    return ran;
  };
  assert.equal(r.taken(r.answers()).code, 0);
  const short = content();
  assert.equal(short.output, `parts=["taken from 7"]\ntaken=${link}`);
  assert.ok(short.summary.includes(link) && short.stdout.includes(link));
  r.taken({ ...r.answers(), run: null });
  const full = content();
  assert.match(full.output, /^record=tested-content-[0-9a-f]{40}-[0-9a-f]{40}$/u);
  assert.equal(full.summary, '');
  assert.equal(content({ GITHUB_WORKFLOW_REF: `${repo}/.github/workflows/branch.yml@refs/heads/next` }).output, '', 'called by branch.yml');
});

void test('tested-content: gate and packaging are never skipped: they do their work, or name and link the run taken', (t) => {
  const jobs = workflow();
  assert.deepEqual(Object.entries(jobs).flatMap(([name, job]) => job.if === undefined ? [] : [[name, job.if]]), [['check', 'always()']]);
  assert.equal(jobs['gate']?.name, undefined, 'GitHub names it gate (PART)');
  assert.equal(jobs['packaging']?.name, "${{ needs.parts.outputs.taken == '' && 'packaging' || format('packaging ({0})', fromJSON(needs.parts.outputs.parts)[0]) }}");
  const home = mkdtempSync(join(tmpdir(), 'tested-content-'));
  t.after(() => { rmSync(home, { recursive: true, force: true }); });
  const log = join(home, 'log');
  for (const tool of [gate, 'scripts/build', 'pnpm']) {
    mkdirSync(dirname(join(home, tool)), { recursive: true });
    writeFileSync(join(home, tool), `#!/bin/sh\necho "${tool} $*" >> '${log}'\nexit "$WORK_ENDS"\n`);
    chmodSync(join(home, tool), 0o755);
  }
  const work = { gate: [`${gate} --part static`], packaging: ['scripts/build ', 'pnpm exec bb plugin build'] };
  for (const [name, expected] of Object.entries(work)) {
    const job = jobs[name];
    assert.ok(job);
    assert.deepEqual(job.outputs, { taken: '${{ steps.work.outputs.taken }}' }, name);
    assert.equal(job.steps.find(({ run }) => run !== undefined)?.run, `${script} --strip`, name);
    // Only the setup may be left out: a work step left out would be green without a word.
    for (const one of job.steps) assert.equal(one.if, one.uses === './.github/actions/setup' ? "needs.parts.outputs.taken == ''" : undefined, name);
    const steps = job.steps.filter(({ env }) => env?.['TAKEN'] !== undefined);
    for (const one of steps) assert.equal(one.env?.['TAKEN'], '${{ needs.parts.outputs.taken }}');
    assert.equal(steps.at(-1)?.id, 'work');
    const run = (taken: string, ends = '0') => {
      writeFileSync(log, '');
      const ran = steps.map((one) => step(home, home, one.run, { PATH: `${home}:${process.env['PATH'] ?? ''}`, TAKEN: taken, PART: 'static', WORK_ENDS: ends }));
      return { ran, last: ran.at(-1), did: readFileSync(log, 'utf8').split('\n').slice(0, -1) };
    };
    const full = run('');
    assert.deepEqual([full.did, full.last?.output, full.last?.summary], [expected, '', ''], name);
    assert.ok(full.ran.every(({ green }) => green), name);
    assert.ok(run('', '1').ran.every(({ green }) => !green), `${name}: failing work`);
    const short = run(link);
    assert.deepEqual([short.did, short.last?.output], [[], `taken=${link}`], name);
    assert.ok(short.ran.every(({ green }) => green) && short.last?.summary.includes(link) && short.last.stdout.includes(link), name);
  }
});
